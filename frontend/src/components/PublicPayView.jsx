import React, { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  ShieldCheck,
  Clock,
  CheckCircle2,
  AlertTriangle
} from 'lucide-react';
import { api, buildApiUrl } from '../api/client';
import { formatCentsMXN } from '../utils/money';

function computeSecondsLeft(expiresAtIso) {
  if (!expiresAtIso) return null;
  const target = new Date(expiresAtIso).getTime();
  if (Number.isNaN(target)) return null;
  return Math.max(0, Math.trunc((target - Date.now()) / 1000));
}

function formatCountdown(secondsLeft) {
  if (secondsLeft === null || secondsLeft <= 0) return '00:00';
  const mins = Math.trunc(secondsLeft / 60);
  const secs = secondsLeft % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function PublicPayView({ paymentId }) {
  const [payData, setPayData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      try {
        const res = await api.getPublicPayment(paymentId);
        if (!cancelled) {
          setPayData(res);
          setSecondsLeft(computeSecondsLeft(res?.expires_at));
        }
      } catch (err) {
        if (!cancelled) setErrorMsg(err.message || 'Cobro no encontrado.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [paymentId]);

  useEffect(() => {
    if (!payData?.expires_at) return undefined;
    const tick = () => setSecondsLeft(computeSecondsLeft(payData.expires_at));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [payData?.expires_at]);

  // Suscripcion SSE acotada exclusivamente a este pago individual + respaldo de consulta
  useEffect(() => {
    if (!paymentId || !payData || payData.status === 'PAID' || payData.status === 'EXPIRED') {
      return undefined;
    }

    let cancelled = false;
    let es = null;
    let retryTimer = null;

    const handleScopedEvent = (ev) => {
      try {
        const nextView = JSON.parse(ev.data);
        if (!cancelled && nextView) {
          setPayData(nextView);
        }
      } catch {
        // Ignorar paquete aislado
      }
    };

    const connect = () => {
      if (cancelled) return;
      es = new EventSource(buildApiUrl(`/api/pay/${encodeURIComponent(paymentId)}/events`));
      es.addEventListener('payment_snapshot', handleScopedEvent);
      es.addEventListener('payment_updated', handleScopedEvent);
      es.onerror = () => {
        if (cancelled) return;
        es.close();
        clearTimeout(retryTimer);
        retryTimer = setTimeout(connect, 3500);
      };
    };

    connect();

    const pollInterval = setInterval(async () => {
      if (cancelled) return;
      try {
        const fresh = await api.getPublicPayment(paymentId);
        if (!cancelled && fresh) {
          setPayData(fresh);
          if (fresh.status === 'PAID' || fresh.status === 'EXPIRED') {
            clearInterval(pollInterval);
          }
        }
      } catch {
        // Reintenta en siguiente ciclo
      }
    }, 6000);

    return () => {
      cancelled = true;
      clearTimeout(retryTimer);
      clearInterval(pollInterval);
      if (es) es.close();
    };
  }, [paymentId, payData?.status]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 text-sm text-slate-300">
        Cargando cobro CoDi...
      </div>
    );
  }

  if (errorMsg || !payData) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="superficie-glass p-6 max-w-md w-full text-center space-y-2">
          <AlertTriangle className="w-8 h-8 text-rose-400 mx-auto" />
          <h1 className="text-lg font-bold text-white">Enlace de cobro no disponible</h1>
          <p className="text-xs text-slate-300">{errorMsg}</p>
        </div>
      </div>
    );
  }

  const isPaid = payData.status === 'PAID';
  const isExpired =
    !isPaid &&
    (payData.status === 'EXPIRED' || (secondsLeft !== null && secondsLeft <= 0));

  return (
    <div className="min-h-screen px-4 py-8 flex flex-col items-center justify-center">
      <div className="w-full max-w-md space-y-5">
        <div className="flex items-center justify-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
          </div>
          <div>
            <div className="text-sm font-bold text-white leading-tight">CajaViva Tap-to-CoDi</div>
            <div className="text-[11px] text-slate-400">Folio {payData.folio}</div>
          </div>
        </div>

        {isPaid ? (
          <div className="rounded-3xl bg-gradient-to-br from-emerald-950 via-emerald-900/80 to-noche-900 border-2 border-emerald-400/60 p-6 text-center space-y-4 shadow-2xl">
            <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto" />
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                Transferencia confirmada
              </span>
              <h1 className="text-3xl font-extrabold text-white mt-1">
                {formatCentsMXN(payData.amount_cents)} MXN
              </h1>
              <p className="text-sm text-emerald-100 mt-1">{payData.concept}</p>
            </div>
            {payData.tracking_key && (
              <p className="text-xs font-mono text-emerald-200 bg-black/25 rounded-xl py-2 px-3">
                Clave Rastreo SPEI: {payData.tracking_key}
              </p>
            )}
            {payData.verify_path && (
              <a
                href={payData.verify_path}
                className="boton-secundario w-full py-2.5 text-xs"
              >
                Ver comprobante verificable con vigencia
              </a>
            )}
          </div>
        ) : (
          <div className="superficie-glass p-6 space-y-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-sky-300">{payData.label}</span>
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold border ${
                  isExpired
                    ? 'bg-rose-500/20 text-rose-300 border-rose-400/35'
                    : 'bg-amber-500/20 text-amber-300 border-amber-400/35'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                {isExpired ? 'Expirado' : formatCountdown(secondsLeft)}
              </span>
            </div>

            <div className="text-center space-y-1">
              <div className="text-3xl font-extrabold text-white font-mono">
                {formatCentsMXN(payData.amount_cents)}{' '}
                <span className="text-sm font-sans text-slate-400">MXN</span>
              </div>
              <p className="text-sm text-slate-300">{payData.concept}</p>
              <p className="text-[11px] text-emerald-300 font-medium">$0.00 comision con CoDi</p>
            </div>

            <div className="flex flex-col items-center">
              {isExpired ? (
                <div className="rounded-2xl bg-rose-950/50 border border-rose-400/30 p-6 text-center text-xs text-rose-200">
                  Este codigo QR expiro. Solicita en mostrador que generen un nuevo cobro.
                </div>
              ) : (
                <div
                  className="px-6 py-5 rounded-2xl shadow-2xl flex flex-col items-center"
                  style={{ backgroundColor: '#FFFFFF' }}
                >
                  <img
                    src="/brand/pey-codi-claro.svg"
                    alt="pey y CoDi"
                    className="h-7 w-auto mb-3"
                  />
                  <QRCodeSVG
                    value={payData.qr_payload}
                    size={216}
                    bgColor="#FFFFFF"
                    fgColor="#000000"
                    level="M"
                    includeMargin={false}
                  />
                  <span className="mt-2.5 text-[11px] font-semibold text-slate-700">
                    Escanea desde la seccion CoDi de tu app bancaria
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        <p className="text-center text-[11px] text-slate-400">
          Impulsado por CoDi via el API de pey
        </p>
      </div>
    </div>
  );
}
