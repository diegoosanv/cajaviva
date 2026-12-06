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

  // Suscripción SSE acotada exclusivamente a este pago individual + respaldo de consulta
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
      <main className="min-h-dvh flex items-center justify-center p-6">
        <div
          role="status"
          aria-busy="true"
          className="superficie-glass p-6 max-w-md w-full space-y-5"
        >
          <div className="flex items-center justify-between">
            <div className="esqueleto h-4 w-24" />
            <div className="esqueleto h-6 w-20 rounded-full" />
          </div>
          <div className="space-y-2 flex flex-col items-center">
            <div className="esqueleto h-9 w-40" />
            <div className="esqueleto h-4 w-48" />
          </div>
          <div className="esqueleto size-56 mx-auto rounded-2xl" />
          <p className="text-center text-xs text-slate-300">Cargando cobro CoDi...</p>
        </div>
      </main>
    );
  }

  if (errorMsg || !payData) {
    return (
      <main className="min-h-dvh flex items-center justify-center p-6">
        <section
          role="alert"
          className="superficie-glass p-6 max-w-md w-full text-center space-y-3 anim-entrada"
        >
          <AlertTriangle className="size-9 text-rose-400 mx-auto" aria-hidden="true" />
          <h1 className="text-lg font-bold text-white">Enlace de cobro no disponible</h1>
          <p className="text-xs text-slate-300">{errorMsg}</p>
        </section>
      </main>
    );
  }

  const isPaid = payData.status === 'PAID';
  const isExpired =
    !isPaid &&
    (payData.status === 'EXPIRED' || (secondsLeft !== null && secondsLeft <= 0));

  return (
    <main className="min-h-dvh px-4 py-8 flex flex-col items-center justify-center">
      <div className="w-full max-w-md space-y-5 anim-entrada">
        <header className="flex items-center justify-center gap-2.5">
          <div className="size-9 rounded-xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center shrink-0">
            <ShieldCheck className="size-5 text-emerald-400" aria-hidden="true" />
          </div>
          <div>
            <div className="text-sm font-bold text-white leading-tight">CajaViva Tap-to-CoDi</div>
            <div className="text-xs font-mono tabular-nums text-slate-400">
              Folio {payData.folio}
            </div>
          </div>
        </header>

        {isPaid ? (
          <section
            role="status"
            aria-live="polite"
            className="rounded-3xl bg-emerald-950/90 border-2 border-emerald-400/55 p-6 text-center space-y-4 shadow-2xl anim-exito"
          >
            <CheckCircle2 className="size-12 text-emerald-400 mx-auto" aria-hidden="true" />
            <div>
              <span className="text-xs font-bold uppercase text-emerald-300">
                Transferencia confirmada
              </span>
              <h1 className="text-3xl font-extrabold text-white mt-1 font-mono tabular-nums">
                {formatCentsMXN(payData.amount_cents)} MXN
              </h1>
              <p className="text-sm text-emerald-100 mt-1">{payData.concept}</p>
            </div>
            {payData.tracking_key && (
              <p className="text-xs font-mono tabular-nums text-emerald-100 bg-noche-950/65 border border-white/10 rounded-xl py-2.5 px-3">
                Clave de rastreo SPEI: {payData.tracking_key}
              </p>
            )}
            {payData.verify_path && (
              <a
                href={payData.verify_path}
                className="boton-secundario w-full min-h-[44px] py-2.5 text-xs"
              >
                Ver comprobante verificable con vigencia
              </a>
            )}
          </section>
        ) : (
          <section className="superficie-glass p-6 space-y-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-sky-300">{payData.label}</span>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold font-mono tabular-nums border ${
                  isExpired
                    ? 'bg-rose-500/20 text-rose-200 border-rose-400/40'
                    : 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                }`}
              >
                <Clock className="size-3.5 shrink-0" aria-hidden="true" />
                {isExpired ? 'Expirado' : formatCountdown(secondsLeft)}
              </span>
            </div>

            <div className="text-center space-y-1">
              <h1 className="text-3xl font-extrabold text-white font-mono tabular-nums">
                {formatCentsMXN(payData.amount_cents)}{' '}
                <span className="text-sm font-sans font-semibold text-slate-300">MXN</span>
              </h1>
              <p className="text-sm text-slate-200">{payData.concept}</p>
              <p className="text-xs text-emerald-300 font-medium">$0.00 comisión con CoDi</p>
            </div>

            <div className="flex flex-col items-center">
              {isExpired ? (
                <div
                  role="alert"
                  className="rounded-2xl bg-rose-950/60 border border-rose-400/35 p-6 text-center text-xs text-rose-100"
                >
                  Este código QR expiró. Solicita en mostrador que generen un nuevo cobro.
                </div>
              ) : (
                <div
                  className="px-6 py-5 rounded-2xl shadow-xl flex flex-col items-center"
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
                    role="img"
                    aria-label={`Código QR CoDi por ${formatCentsMXN(payData.amount_cents)} MXN`}
                  />
                  <span className="mt-3 text-xs font-semibold text-slate-800 text-center">
                    Escanea desde la sección CoDi de tu app bancaria
                  </span>
                </div>
              )}
            </div>
          </section>
        )}

        <footer className="flex flex-col items-center gap-1.5 pt-1">
          <img
            src="/brand/pey-codi-oscuro.svg"
            alt="pey y CoDi"
            className="h-5 w-auto opacity-85"
          />
          <p className="text-center text-xs text-slate-400">
            Impulsado por CoDi vía el API de pey
          </p>
        </footer>
      </div>
    </main>
  );
}
