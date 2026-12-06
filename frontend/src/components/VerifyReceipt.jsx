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
      setErrorMsg('Escanea el codigo QR de un recibo oficial de CajaViva para validar su firma y vigencia.');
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
            err.message || 'El enlace de verificacion caduco, su firma no es valida o el folio no existe.'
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
    <div className="min-h-screen px-4 py-8 flex flex-col items-center justify-center">
      <div className="w-full max-w-xl space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center">
              <ShieldCheck className="w-6 h-6 text-emerald-400" />
            </div>
            <div>
              <h1 className="text-base font-bold text-white leading-tight">
                Verificador Oficial CajaViva
              </h1>
              <p className="text-xs text-slate-400">
                Enlaces con firma criptografica y caducidad contra capturas alteradas
              </p>
            </div>
          </div>

          {onBackToPOS && (
            <button
              type="button"
              onClick={onBackToPOS}
              className="boton-secundario px-3 py-2 text-xs"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Ir a Caja
            </button>
          )}
        </div>

        {loading && (
          <div className="superficie-glass p-6 text-center text-sm text-slate-300">
            Validando firma criptografica y estado del pago en el servidor...
          </div>
        )}

        {/* Estado de enlace caducado, firma invalida o folio inexistente */}
        {!loading && errorMsg && (
          <div className="rounded-3xl bg-rose-950/80 border-2 border-rose-500/60 p-6 space-y-3 shadow-2xl">
            <div className="flex items-center gap-3">
              <ShieldAlert className="w-9 h-9 text-rose-400 shrink-0" />
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-rose-300">
                  Validacion rechazada
                </span>
                <h2 className="text-xl font-extrabold text-white">No fue posible validar el recibo</h2>
              </div>
            </div>
            <p className="text-sm text-rose-100 leading-relaxed">{errorMsg}</p>
            <p className="text-xs text-rose-200/90 font-semibold">
              No entregues mercancia basandote unicamente en una captura de pantalla.
            </p>
          </div>
        )}

        {/* Resultado autentico LIQUIDADO */}
        {!loading && data && data.verified && (
          <div className="rounded-3xl bg-gradient-to-br from-emerald-950/95 via-emerald-900/80 to-noche-900 border-2 border-emerald-400/60 p-6 space-y-5 shadow-2xl">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500 text-noche-950 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-7 h-7" />
              </div>
              <div>
                <span className="inline-flex items-center gap-1 text-xs font-bold uppercase tracking-wider text-emerald-300">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Comprobante autentico liquidado
                </span>
                <h2 className="text-2xl font-extrabold text-white">
                  {formatCentsMXN(data.total_cents)} MXN
                </h2>
              </div>
            </div>

            <div className="rounded-2xl bg-black/30 border border-white/15 p-4 space-y-2.5 text-xs font-mono text-slate-200">
              <div className="flex justify-between gap-2">
                <span className="text-emerald-300/85">Folio oficial:</span>
                <strong className="text-white">{data.folio}</strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-emerald-300/85">Concepto:</span>
                <span className="text-white font-sans font-medium text-right">{data.concept}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-emerald-300/85">Estado servidor:</span>
                <strong className="text-emerald-300">LIQUIDADO EN FIRME</strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-emerald-300/85">Sello de webhook pey:</span>
                <strong className="text-emerald-300">
                  {data.webhook_verified
                    ? 'Firma criptografica validada'
                    : 'Conciliado directamente en API pey'}
                </strong>
              </div>
              {data.paid_at && (
                <div className="flex justify-between gap-2">
                  <span className="text-emerald-300/85">Liquidado el:</span>
                  <span className="text-white">
                    {new Date(data.paid_at).toLocaleString('es-MX', {
                      dateStyle: 'medium',
                      timeStyle: 'medium'
                    })}
                  </span>
                </div>
              )}
              {data.link_expires_at && (
                <div className="flex justify-between gap-2">
                  <span className="text-emerald-300/85">Vigencia de este enlace:</span>
                  <span className="text-slate-300">
                    {new Date(data.link_expires_at).toLocaleString('es-MX', {
                      dateStyle: 'short',
                      timeStyle: 'short'
                    })}
                  </span>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-emerald-200 uppercase tracking-wider">
                Referencias bancarias registradas
              </p>
              {data.payments.map((part) => (
                <div
                  key={part.part_number}
                  className="rounded-xl bg-white/[0.06] border border-white/10 p-3 text-xs font-mono space-y-1"
                >
                  <div className="flex justify-between text-white font-bold">
                    <span>{part.label}</span>
                    <span className="text-emerald-300">{formatCentsMXN(part.amount_cents)}</span>
                  </div>
                  {part.tracking_key && (
                    <div className="text-slate-300">Clave Rastreo SPEI: {part.tracking_key}</div>
                  )}
                  {part.external_folio && (
                    <div className="text-slate-400 truncate">
                      ID Transaccion pey: {part.external_folio}
                    </div>
                  )}
                  {part.masked_clabe && (
                    <div className="text-slate-400">Cuenta ordenante: {part.masked_clabe}</div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Resultado existente pero NO liquidado */}
        {!loading && data && !data.verified && (
          <div className="rounded-3xl bg-amber-950/80 border-2 border-amber-400/55 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3">
              <Clock className="w-9 h-9 text-amber-300 shrink-0" />
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-amber-300">
                  Pago aun no liquidado ({data.status})
                </span>
                <h2 className="text-xl font-extrabold text-white">
                  No entregues el pedido todavia
                </h2>
              </div>
            </div>

            <p className="text-xs text-amber-100 leading-relaxed">
              El folio <strong className="font-mono">{data.folio}</strong> por{' '}
              <strong>{formatCentsMXN(data.total_cents)} MXN</strong> existe en CajaViva, pero hasta este instante solo registra{' '}
              <strong>{formatCentsMXN(data.paid_cents)} MXN</strong> acreditados.
            </p>
          </div>
        )}

        <div className="flex flex-col items-center gap-2 pt-2">
          <img
            src="/brand/pey-codi-oscuro.svg"
            alt="pey y CoDi"
            className="h-5 w-auto opacity-85"
          />
          <p className="text-center text-[11px] text-slate-400">
            CajaViva | Impulsado por CoDi via el API de pey
          </p>
        </div>
      </div>
    </div>
  );
}
