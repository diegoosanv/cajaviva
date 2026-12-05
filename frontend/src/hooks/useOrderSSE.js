import { useCallback, useEffect, useRef, useState } from 'react';
import { api, buildApiUrl } from '../api/client';

export function useOrderSSE(orderId, { onPaymentConfirmed, onDuplicateAlert } = {}) {
  const [order, setOrder] = useState(null);
  const [connectionState, setConnectionState] = useState('inactivo');
  const [duplicateAlert, setDuplicateAlert] = useState(null);

  const confirmedCallbackRef = useRef(onPaymentConfirmed);
  const duplicateCallbackRef = useRef(onDuplicateAlert);
  const previousPaidCentsRef = useRef(null);

  useEffect(() => {
    confirmedCallbackRef.current = onPaymentConfirmed;
    duplicateCallbackRef.current = onDuplicateAlert;
  }, [onPaymentConfirmed, onDuplicateAlert]);

  const applyOrderUpdate = useCallback((incoming, triggerEvent = 'updated') => {
    if (!incoming) return;

    const prevPaid = previousPaidCentsRef.current;
    const nextPaid = incoming.paid_cents || 0;
    previousPaidCentsRef.current = nextPaid;

    setOrder(incoming);

    if (prevPaid !== null && nextPaid > prevPaid) {
      const deltaCents = nextPaid - prevPaid;
      confirmedCallbackRef.current?.(incoming, deltaCents);
    } else if (prevPaid === null && triggerEvent === 'payment_confirmed' && nextPaid > 0) {
      confirmedCallbackRef.current?.(incoming, nextPaid);
    }
  }, []);

  useEffect(() => {
    if (!orderId) {
      setOrder(null);
      setDuplicateAlert(null);
      setConnectionState('inactivo');
      previousPaidCentsRef.current = null;
      return undefined;
    }

    let cancelled = false;
    let eventSource = null;
    let reconnectTimer = null;

    const safeApply = (incoming, trigger) => {
      if (!cancelled) applyOrderUpdate(incoming, trigger);
    };

    const connectSSE = () => {
      if (cancelled) return;
      setConnectionState('conectando');

      const es = new EventSource(buildApiUrl(`/api/events/${orderId}`), { withCredentials: true });
      eventSource = es;

      es.onopen = () => {
        if (!cancelled) setConnectionState('conectado');
      };

      es.addEventListener('order_snapshot', (ev) => {
        try {
          safeApply(JSON.parse(ev.data), 'snapshot');
          if (!cancelled) setConnectionState('conectado');
        } catch {
          // Ignorar paquete aislado
        }
      });

      es.addEventListener('order_updated', (ev) => {
        try {
          safeApply(JSON.parse(ev.data), 'updated');
        } catch {
          // Ignorar paquete aislado
        }
      });

      es.addEventListener('payment_confirmed', (ev) => {
        try {
          safeApply(JSON.parse(ev.data), 'payment_confirmed');
        } catch {
          // Ignorar paquete aislado
        }
      });

      es.addEventListener('duplicate_payment_alert', (ev) => {
        try {
          const data = JSON.parse(ev.data);
          safeApply(data, 'duplicate');
          const alertInfo = {
            at: new Date().toISOString(),
            transactionId: data?.meta?.transaction_id || ''
          };
          setDuplicateAlert(alertInfo);
          duplicateCallbackRef.current?.(alertInfo, data);
        } catch {
          // Ignorar paquete aislado
        }
      });

      es.onerror = () => {
        if (cancelled) return;
        setConnectionState('reconectando');
        es.close();
        clearTimeout(reconnectTimer);
        reconnectTimer = setTimeout(connectSSE, 3000);
      };
    };

    connectSSE();

    const fallbackInterval = setInterval(async () => {
      if (cancelled) return;
      try {
        const latest = await api.getOrder(orderId);
        safeApply(latest, 'poll');
        if (latest.status === 'PAID' || latest.status === 'EXPIRED') {
          clearInterval(fallbackInterval);
        }
      } catch {
        // Reintenta en siguiente ciclo
      }
    }, 6000);

    return () => {
      cancelled = true;
      clearTimeout(reconnectTimer);
      clearInterval(fallbackInterval);
      if (eventSource) {
        eventSource.close();
      }
    };
  }, [orderId, applyOrderUpdate]);

  return {
    order,
    setOrder,
    applyOrderUpdate,
    connectionState,
    duplicateAlert
  };
}
