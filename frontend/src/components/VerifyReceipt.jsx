import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  Clock,
  ArrowLeft,
  CheckCircle2
} from 'lucide-react';
import { api } from '../api/client';
import { formatCentsMXN } from '../utils/money';

export default function VerifyReceipt({ initialFolio, querySearch, onBackToPOS }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(Boolean(initialFolio));
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    const cleanFolio = (initialFolio || '').trim().toUpperCase();
    if (!cleanFolio) {
      setLoading(false);
      setErrorMsg(
        'Escanea el código QR de un recibo oficial de CajaViva para validar su firma y vigencia.'
      );
      return;
    }

    const params = new URLSearchParams(querySearch || window.location.search || '');
    const exp = params.get('exp');
    const sig = params.get('sig');

    let cancelled = false;
    const runVerify = async () => {
      setLoading(true);
      setErrorMsg('');
      setData(null);
      try {
        const result = await api.verifyFolio(cleanFolio, exp, sig);
        if (!cancelled) setData(result);
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err.message ||
              'El enlace de verificación caducó, su firma no es válida o el folio no existe.'
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    runVerify();
    return () => {
      cancelled = true;
    };
  }, [initialFolio, querySearch]);

  return (
    <main className="min-h-dvh px-4 py-8 flex flex-col items-center justify-center">
      <div className="w-full max-w-xl space-y-5 anim-entrada">
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="size-10 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center shrink-0">
              <ShieldCheck className="size-6 text-emerald-400" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-bold text-white leading-tight">
                Verificador oficial CajaViva
              </h1>
              <p className="text-xs text-slate-300">
                Enlaces con firma criptográfica y caducidad contra capturas alteradas
              </p>
            </div>
          </div>

          {onBackToPOS && (
            <button
              type="button"
              onClick={onBackToPOS}
              className="boton-secundario min-h-[40px] px-3.5 py-2 text-xs shrink-0"
            >
              <ArrowLeft className="size-3.5 shrink-0" aria-hidden="true" />
              Ir a Caja
            </button>
          )}
        </header>

        {loading && (
          <div
            role="status"
            aria-busy="true"
            className="superficie-glass p-6 space-y-4"
          >
            <div className="flex items-center gap-3">
              <div className="esqueleto size-12 rounded-2xl" />
              <div className="space-y-2 flex-1">
                <div className="esqueleto h-4 w-40" />
                <div className="esqueleto h-7 w-32" />
              </div>
            </div>
            <div className="rounded-2xl bg-noche-950/60 border border-white/10 p-4 space-y-2.5">
              <div className="esqueleto h-4 w-full" />
              <div className="esqueleto h-4 w-5/6" />
              <div className="esqueleto h-4 w-2/3" />
            </div>
            <p className="text-xs text-slate-300 text-center">
              Validando firma criptográfica y estado del pago en el servidor...
            </p>
          </div>
        )}

        {/* Estado de enlace caducado, firma inválida o folio inexistente */}
        {!loading && errorMsg && (
          <section
            role="alert"
            className="rounded-3xl bg-rose-950/85 border-2 border-rose-500/55 p-6 space-y-4 shadow-2xl anim-entrada"
          >
            <div className="flex items-center gap-3">
              <ShieldAlert className="size-9 text-rose-300 shrink-0" aria-hidden="true" />
              <div>
                <span className="text-xs font-bold uppercase text-rose-300">
                  Validación rechazada
                </span>
                <h2 className="text-xl font-extrabold text-white">
                  No fue posible validar el recibo
                </h2>
              </div>
            </div>
            <p className="text-sm text-rose-100 leading-relaxed">{errorMsg}</p>
            <p className="text-xs text-rose-200 font-semibold">
              No entregues mercancía basándote únicamente en una captura de pantalla.
            </p>
          </section>
        )}

        {/* Resultado auténtico LIQUIDADO */}
        {!loading && data && data.verified && (
          <section
            role="status"
            aria-live="polite"
            className="rounded-3xl bg-emerald-950/90 border-2 border-emerald-400/55 p-6 space-y-5 shadow-2xl anim-exito"
          >
            <div className="flex items-center gap-3.5">
              <div className="size-12 rounded-2xl bg-emerald-500 text-noche-950 flex items-center justify-center shrink-0">
                <ShieldCheck className="size-7" aria-hidden="true" />
              </div>
              <div>
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase text-emerald-300">
                  <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
                  Comprobante auténtico liquidado
                </span>
                <h2 className="text-2xl sm:text-3xl font-extrabold text-white font-mono tabular-nums">
                  {formatCentsMXN(data.total_cents)} MXN
                </h2>
              </div>
            </div>

            <dl className="rounded-2xl bg-noche-950/65 border border-white/15 p-4 space-y-2.5 text-xs font-mono tabular-nums text-slate-200">
              <div className="flex justify-between gap-2">
                <dt className="text-emerald-200">Folio oficial:</dt>
                <dd className="font-bold text-white">{data.folio}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-emerald-200">Concepto:</dt>
                <dd className="text-white font-sans font-medium text-right">{data.concept}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-emerald-200">Estado servidor:</dt>
                <dd className="font-bold text-emerald-300">LIQUIDADO EN FIRME</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-emerald-200">Sello de webhook pey:</dt>
                <dd className="font-bold text-emerald-300 text-right">
                  {data.webhook_verified
                    ? 'Firma criptográfica validada'
                    : 'Conciliado directamente en API pey'}
                </dd>
              </div>
              {data.paid_at && (
                <div className="flex justify-between gap-2">
                  <dt className="text-emerald-200">Liquidado el:</dt>
                  <dd className="text-white text-right">
                    {new Date(data.paid_at).toLocaleString('es-MX', {
                      dateStyle: 'medium',
                      timeStyle: 'medium'
                    })}
                  </dd>
                </div>
              )}
              {data.link_expires_at && (
                <div className="flex justify-between gap-2">
                  <dt className="text-emerald-200">Vigencia de este enlace:</dt>
                  <dd className="text-slate-300 text-right">
                    {new Date(data.link_expires_at).toLocaleString('es-MX', {
                      dateStyle: 'short',
                      timeStyle: 'short'
                    })}
                  </dd>
                </div>
              )}
            </dl>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-emerald-200 uppercase">
                Referencias bancarias registradas
              </h3>
              <ul className="space-y-2">
                {data.payments.map((part) => (
                  <li
                    key={part.part_number}
                    className="rounded-xl bg-white/[0.06] border border-white/10 p-3 text-xs font-mono tabular-nums space-y-1"
                  >
                    <div className="flex justify-between gap-2 text-white font-bold">
                      <span className="font-sans">{part.label}</span>
                      <span className="text-emerald-300">{formatCentsMXN(part.amount_cents)}</span>
                    </div>
                    {part.tracking_key && (
                      <div className="text-slate-200">Clave de rastreo SPEI: {part.tracking_key}</div>
                    )}
                    {part.external_folio && (
                      <div className="text-slate-300 truncate">
                        ID Transacción pey: {part.external_folio}
                      </div>
                    )}
                    {part.masked_clabe && (
                      <div className="text-slate-300">Cuenta ordenante: {part.masked_clabe}</div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}

        {/* Resultado existente pero NO liquidado */}
        {!loading && data && !data.verified && (
          <section
            role="status"
            aria-live="polite"
            className="rounded-3xl bg-amber-950/85 border-2 border-amber-400/55 p-6 space-y-4 shadow-2xl anim-entrada"
          >
            <div className="flex items-center gap-3">
              <Clock className="size-9 text-amber-300 shrink-0" aria-hidden="true" />
              <div>
                <span className="text-xs font-bold uppercase text-amber-300">
                  Pago aún no liquidado ({data.status})
                </span>
                <h2 className="text-xl font-extrabold text-white">
                  No entregues el pedido todavía
                </h2>
              </div>
            </div>

            <p className="text-sm text-amber-100 leading-relaxed">
              El folio <strong className="font-mono tabular-nums">{data.folio}</strong> por{' '}
              <strong className="font-mono tabular-nums">
                {formatCentsMXN(data.total_cents)} MXN
              </strong>{' '}
              existe en CajaViva, pero hasta este instante solo registra{' '}
              <strong className="font-mono tabular-nums">
                {formatCentsMXN(data.paid_cents)} MXN
              </strong>{' '}
              acreditados.
            </p>
          </section>
        )}

        <footer className="flex flex-col items-center gap-2 pt-2">
          <img
            src="/brand/pey-codi-oscuro.svg"
            alt="pey y CoDi"
            className="h-5 w-auto opacity-90"
          />
          <p className="text-center text-xs text-slate-400">
            CajaViva · Impulsado por CoDi vía el API de pey
          </p>
        </footer>
      </div>
    </main>
  );
}
