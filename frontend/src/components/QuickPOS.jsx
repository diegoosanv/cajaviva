import React, { useCallback, useState } from 'react';
import {
  Delete,
  Smartphone,
  AlertCircle,
  ArrowRight,
  Clock,
  CheckCircle2,
  XCircle,
  RotateCcw
} from 'lucide-react';
import { api, newIdempotencyKey } from '../api/client';
import { useOrderSSE } from '../hooks/useOrderSSE';
import {
  estimateSavedCommissionCents,
  formatCentsMXN,
  parseInputToCents
} from '../utils/money';
import QRDisplay from './QRDisplay';
import PaymentSuccess from './PaymentSuccess';

const QUICK_AMOUNTS = [
  { label: '$20', valueStr: '20.00' },
  { label: '$50', valueStr: '50.00' },
  { label: '$100', valueStr: '100.00' },
  { label: '$200', valueStr: '200.00' },
  { label: '$500', valueStr: '500.00' }
];

const KEYPAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'DEL'];

function MiniStatusPill({ status }) {
  if (status === 'PAID') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-300">
        <CheckCircle2 className="w-3.5 h-3.5" />
        Pagado
      </span>
    );
  }
  if (status === 'EXPIRED') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-300">
        <XCircle className="w-3.5 h-3.5" />
        Expirado
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300">
      <Clock className="w-3.5 h-3.5" />
      Pendiente
    </span>
  );
}

export default function QuickPOS({
  activeOrderId,
  recentOrders = [],
  onSelectOrderId,
  onInspectOrder,
  onPaymentConfirmedVoice,
  onOpenVerify,
  onRefreshKpis
}) {
  const [amountInput, setAmountInput] = useState('');
  const [concept, setConcept] = useState('');
  const [optionalPhone, setOptionalPhone] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() => newIdempotencyKey());
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleOrderConfirmed = useCallback(
    (confirmedOrder, deltaCents) => {
      if (confirmedOrder.status === 'PAID') {
        onPaymentConfirmedVoice?.(confirmedOrder.total_cents);
      } else if (deltaCents > 0) {
        onPaymentConfirmedVoice?.(deltaCents);
      }
      onRefreshKpis?.();
    },
    [onPaymentConfirmedVoice, onRefreshKpis]
  );

  const { order, setOrder, applyOrderUpdate, connectionState, duplicateAlert } = useOrderSSE(
    activeOrderId,
    {
      onPaymentConfirmed: handleOrderConfirmed
    }
  );

  const amountCents = parseInputToCents(amountInput);
  const savedCents = estimateSavedCommissionCents(amountCents);

  const updateAmountSafely = (nextRaw) => {
    setErrorMsg('');
    setIdempotencyKey(newIdempotencyKey());
    setAmountInput(nextRaw);
  };

  const handleKeypadPress = (key) => {
    setErrorMsg('');
    setIdempotencyKey(newIdempotencyKey());

    if (key === 'DEL') {
      setAmountInput((prev) => (prev.length <= 1 ? '' : prev.slice(0, -1)));
      return;
    }

    setAmountInput((prev) => {
      if (key === '.') {
        if (prev.includes('.')) return prev;
        return prev === '' ? '0.' : `${prev}.`;
      }
      if (prev.includes('.')) {
        const [, decimals = ''] = prev.split('.');
        if (decimals.length >= 2) return prev;
      }
      const next = prev === '0' ? key : `${prev}${key}`;
      if (parseInputToCents(next) > 100_000_000) return prev;
      return next;
    });
  };

  const handleSubmitCharge = async (ev) => {
    ev.preventDefault();
    setErrorMsg('');

    if (amountCents < 1) {
      setErrorMsg('Ingresa un monto valido a partir de $0.01 MXN.');
      return;
    }

    const cleanedPhone = optionalPhone.replace(/\D/g, '');
    if (cleanedPhone.length > 0 && cleanedPhone.length !== 10) {
      setErrorMsg('El numero celular debe tener exactamente 10 digitos.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await api.createOrder(
        {
          concept: concept.trim() || 'Venta mostrador',
          total_cents: amountCents,
          split_count: 1,
          phone_number: cleanedPhone || null
        },
        idempotencyKey
      );
      applyOrderUpdate(created, 'created');
      onSelectOrderId(created.id);
      onRefreshKpis?.();
    } catch (err) {
      setErrorMsg(err.message || 'No se pudo generar el cobro.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetToNewCharge = () => {
    onSelectOrderId(null);
    setOrder(null);
    setAmountInput('');
    setConcept('');
    setOptionalPhone('');
    setErrorMsg('');
    setIdempotencyKey(newIdempotencyKey());
  };

  if (activeOrderId && order?.status === 'PAID') {
    return (
      <div className="max-w-2xl mx-auto">
        <PaymentSuccess
          order={order}
          duplicateAlert={duplicateAlert}
          onReplayVoice={(cents) => onPaymentConfirmedVoice?.(cents, true)}
          onOpenVerify={onOpenVerify}
          onNewCharge={handleResetToNewCharge}
        />
      </div>
    );
  }

  if (activeOrderId && order && order.split_count === 1 && order.payments?.[0]) {
    return (
      <div className="max-w-xl mx-auto">
        <QRDisplay
          key={order.payments[0].id}
          order={order}
          payment={order.payments[0]}
          connectionState={connectionState}
          onOrderUpdated={(updated) => {
            applyOrderUpdate(updated, 'reconcile');
          }}
          onCancelOrReset={handleResetToNewCharge}
        />
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Columna principal: importe y teclado numerico */}
      <form onSubmit={handleSubmitCharge} className="xl:col-span-7 superficie-glass p-5 sm:p-6 space-y-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-white">Nueva venta</h2>
            <p className="text-xs text-slate-400">
              Cobro inmediato directo a tu cuenta con CoDi sin comisiones
            </p>
          </div>
          {amountInput && (
            <button
              type="button"
              onClick={() => updateAmountSafely('')}
              className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white px-2.5 py-1.5 rounded-lg hover:bg-white/[0.06] transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Limpiar
            </button>
          )}
        </div>

        {/* Visor del monto */}
        <div className="rounded-2xl bg-noche-950/80 border border-white/15 px-4 py-4 flex items-baseline justify-between gap-3">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            MXN
          </span>
          <div className="flex items-baseline gap-2 min-w-0 flex-1">
            <span className="text-2xl font-bold text-sky-400">$</span>
            <input
              type="text"
              inputMode="decimal"
              aria-label="Monto a cobrar en pesos mexicanos"
              value={amountInput}
              onChange={(e) => {
                const raw = e.target.value.replace(/[^0-9.]/g, '');
                if (!/^\d*(\.\d{0,2})?$/.test(raw)) return;
                if (parseInputToCents(raw) > 100_000_000) return;
                updateAmountSafely(raw);
              }}
              placeholder="0.00"
              className="w-full text-right bg-transparent text-3xl sm:text-4xl font-extrabold text-white placeholder:text-slate-600 focus:outline-none font-mono"
            />
          </div>
        </div>

        {/* Atajos de importes frecuentes */}
        <div className="grid grid-cols-5 gap-2">
          {QUICK_AMOUNTS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => updateAmountSafely(preset.valueStr)}
              className="py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 text-slate-200 text-xs font-semibold font-mono transition-colors"
            >
              {preset.label}
            </button>
          ))}
        </div>

        {/* Teclado numerico tactil */}
        <div className="grid grid-cols-3 gap-2.5 select-none">
          {KEYPAD_KEYS.map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => handleKeypadPress(key)}
              className="h-14 rounded-2xl bg-white/[0.07] hover:bg-white/[0.14] active:bg-blue-600/40 border border-white/10 text-xl font-bold text-white flex items-center justify-center transition-colors"
            >
              {key === 'DEL' ? <Delete className="w-5 h-5 text-slate-300" /> : key}
            </button>
          ))}
        </div>

        {/* Concepto y envio opcional al celular */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="pos-concept" className="text-xs font-medium text-slate-300">
                Concepto (opcional)
              </label>
              <span className="text-[11px] font-mono text-slate-500">{concept.length}/40</span>
            </div>
            <input
              id="pos-concept"
              type="text"
              maxLength={40}
              value={concept}
              onChange={(e) => {
                setConcept(e.target.value.slice(0, 40));
                setIdempotencyKey(newIdempotencyKey());
              }}
              placeholder="Ej. Cafe latte y pan dulce"
              className="w-full rounded-xl bg-noche-950/70 border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="pos-phone" className="text-xs font-medium text-slate-300 flex items-center gap-1">
                <Smartphone className="w-3.5 h-3.5 text-sky-400" />
                Celular CoDi Push (opcional)
              </label>
            </div>
            <input
              id="pos-phone"
              type="tel"
              inputMode="numeric"
              maxLength={10}
              value={optionalPhone}
              onChange={(e) => {
                setOptionalPhone(e.target.value.replace(/\D/g, '').slice(0, 10));
                setIdempotencyKey(newIdempotencyKey());
              }}
              placeholder="10 digitos del cliente"
              className="w-full rounded-xl bg-noche-950/70 border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400 font-mono"
            />
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-xl bg-rose-500/15 border border-rose-400/35 p-3.5 flex items-start gap-2.5 text-xs text-rose-200">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={submitting || amountCents < 1}
          className="boton-primario w-full py-4 text-base shadow-lg"
        >
          <span>
            {submitting
              ? 'Generando cobro CoDi...'
              : amountCents >= 1
              ? `Cobrar ${formatCentsMXN(amountCents)} MXN`
              : 'Ingresa un monto para cobrar'}
          </span>
          <ArrowRight className="w-5 h-5" />
        </button>
      </form>

      {/* Columna lateral: Resumen del cobro y ultimas ventas del turno */}
      <div className="xl:col-span-5 space-y-4">
        <div className="superficie-glass p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">Resumen del cobro</h3>
            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">
              0% comision
            </span>
          </div>

          <div className="rounded-2xl bg-noche-950/70 border border-white/10 p-4 space-y-2.5 text-sm">
            <div className="flex items-center justify-between text-slate-300">
              <span>Importe</span>
              <span className="font-mono font-semibold text-white">{formatCentsMXN(amountCents)}</span>
            </div>
            <div className="flex items-center justify-between text-slate-300">
              <span>Comision CoDi</span>
              <span className="font-mono font-bold text-emerald-400">$0.00</span>
            </div>
            <div className="border-t border-white/10 pt-2.5 flex items-center justify-between">
              <span className="font-semibold text-white">Deposito a tu cuenta</span>
              <span className="font-mono text-lg font-extrabold text-emerald-400">
                {formatCentsMXN(amountCents)}
              </span>
            </div>
          </div>

          {savedCents > 0 && (
            <p className="text-xs text-sky-200 bg-sky-500/10 border border-sky-400/20 rounded-xl px-3.5 py-2.5">
              Ahorras <strong>{formatCentsMXN(savedCents)} MXN</strong> frente a una terminal tradicional con tarjeta.
            </p>
          )}
        </div>

        {/* Ultimas ventas del turno */}
        <div className="superficie-glass p-5 space-y-3.5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">Ultimas ventas</h3>
            <span className="text-[11px] text-slate-400">Turno actual</span>
          </div>

          {recentOrders.length === 0 ? (
            <p className="text-xs text-slate-400 py-4 text-center">
              Tus cobros recientes apareceran aqui al instante.
            </p>
          ) : (
            <div className="space-y-2">
              {recentOrders.slice(0, 5).map((ord) => (
                <button
                  key={ord.id}
                  type="button"
                  onClick={() => onInspectOrder?.(ord)}
                  className="w-full text-left rounded-xl bg-noche-950/60 hover:bg-noche-950/90 border border-white/10 px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">{ord.concept}</div>
                    <div className="flex items-center gap-2 mt-0.5">
                      <MiniStatusPill status={ord.status} />
                      <span className="text-[11px] font-mono text-slate-500">{ord.folio}</span>
                    </div>
                  </div>
                  <span className="font-mono text-sm font-bold text-white shrink-0">
                    {formatCentsMXN(ord.total_cents)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
