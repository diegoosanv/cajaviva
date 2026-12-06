import React from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  ShieldCheck,
  Volume2,
  ExternalLink,
  PlusCircle,
  AlertTriangle,
  CheckCircle2,
  Printer,
  MessageCircle
} from 'lucide-react';
import { formatCentsMXN } from '../utils/money';

export default function PaymentSuccess({
  order,
  onReplayVoice,
  onNewCharge,
  onOpenVerify,
  duplicateAlert
}) {
  if (!order) return null;

  const verifyRelative = order.verify_path || `/verificar/${order.folio}`;
  const verifyUrl = `${window.location.origin}${verifyRelative}`;
  const totalDuplicates = (order.payments || []).reduce((acc, p) => acc + (p.duplicate_count || 0), 0);
  const primaryPayment = order.payments?.[0];

  const whatsappReceiptUrl = `https://wa.me/?text=${encodeURIComponent(
    `Tu recibo verificable de CajaViva (${order.folio}) por ${formatCentsMXN(order.total_cents)} MXN: ${verifyUrl}`
  )}`;

  return (
    <section
      aria-labelledby="payment-success-title"
      className="rounded-3xl bg-emerald-950/90 border-2 border-emerald-400/50 p-5 sm:p-7 shadow-2xl space-y-6 anim-exito"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div role="status" aria-live="polite" className="flex items-center gap-3.5">
          <div className="size-14 rounded-2xl bg-emerald-500 text-noche-950 flex items-center justify-center shadow-lg shrink-0">
            <ShieldCheck className="size-8" aria-hidden="true" />
          </div>
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase text-emerald-300">
              <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
              Transferencia confirmada
            </span>
            <h1
              id="payment-success-title"
              className="text-2xl sm:text-3xl font-extrabold text-white leading-tight"
            >
              Pago recibido
            </h1>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onReplayVoice && onReplayVoice(order.total_cents)}
          className="print:hidden inline-flex items-center justify-center gap-2 min-h-[42px] px-3.5 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 active:scale-[0.97] border border-emerald-300/40 text-xs font-semibold text-emerald-100 touch-manipulation transition-[transform,background-color] duration-150 ease-out self-start"
        >
          <Volume2 className="size-4 shrink-0" aria-hidden="true" />
          Repetir aviso
        </button>
      </div>

      {(totalDuplicates > 0 || duplicateAlert) && (
        <div
          role="alert"
          className="rounded-2xl bg-amber-500/20 border border-amber-400/50 p-4 flex items-start gap-3"
        >
          <AlertTriangle className="size-5 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="text-xs text-amber-100 space-y-1">
            <p className="font-bold text-sm text-amber-200">
              Aviso: se recibió más de un pago sobre este mismo QR
            </p>
            <p>
              Revisa los movimientos para conciliar y devolver el excedente al cliente si corresponde.
            </p>
          </div>
        </div>
      )}

      <div className="rounded-2xl bg-noche-950/65 border border-white/15 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs uppercase text-emerald-300 font-semibold">Importe liquidado</p>
          <div className="text-3xl sm:text-4xl font-extrabold text-white mt-0.5 font-mono tabular-nums">
            {formatCentsMXN(order.total_cents)}{' '}
            <span className="text-base font-sans font-semibold text-emerald-200">MXN</span>
          </div>
          <p className="text-sm text-emerald-100 mt-1">{order.concept}</p>
        </div>

        <dl className="text-xs space-y-1.5 font-mono tabular-nums text-emerald-100 bg-white/[0.06] rounded-xl p-3.5 border border-white/10">
          <div className="flex items-center justify-between gap-4">
            <dt className="text-emerald-200">Folio:</dt>
            <dd className="font-bold text-white">{order.folio}</dd>
          </div>
          {primaryPayment?.tracking_key && (
            <div className="flex items-center justify-between gap-4">
              <dt className="text-emerald-200">Clave SPEI:</dt>
              <dd className="font-bold text-white">{primaryPayment.tracking_key}</dd>
            </div>
          )}
          {primaryPayment?.masked_clabe && (
            <div className="flex items-center justify-between gap-4">
              <dt className="text-emerald-200">Cuenta origen:</dt>
              <dd className="text-white">{primaryPayment.masked_clabe}</dd>
            </div>
          )}
          <div className="flex items-center justify-between gap-4">
            <dt className="text-emerald-200">Comisión CoDi:</dt>
            <dd className="font-bold text-emerald-300">$0.00 MXN</dd>
          </div>
        </dl>
      </div>

      {order.split_count > 1 && (
        <div className="rounded-2xl bg-noche-950/55 border border-white/10 p-4 space-y-2.5">
          <h2 className="text-xs font-semibold text-emerald-200 uppercase">
            Desglose de cuenta dividida ({order.split_count} pagos)
          </h2>
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {order.payments.map((part) => (
              <li
                key={part.id}
                className="rounded-xl bg-white/[0.06] border border-white/10 px-3 py-2.5 text-xs flex items-center justify-between gap-2"
              >
                <span className="text-white font-medium truncate">{part.label}</span>
                <div className="text-right font-mono tabular-nums shrink-0">
                  <div className="text-emerald-300 font-bold">{formatCentsMXN(part.amount_cents)}</div>
                  {part.tracking_key && (
                    <div className="text-[11px] text-slate-300">SPEI: {part.tracking_key}</div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Comprobante digital verificable */}
      <div className="rounded-2xl bg-noche-950/70 border border-white/15 p-4 sm:p-5 flex flex-col sm:flex-row items-center gap-5">
        <div
          className="p-4 rounded-2xl shrink-0 shadow-lg"
          style={{ backgroundColor: '#FFFFFF' }}
        >
          <QRCodeSVG
            value={verifyUrl}
            size={116}
            bgColor="#FFFFFF"
            fgColor="#000000"
            level="M"
            includeMargin={false}
            role="img"
            aria-label={`Código QR para verificar el recibo ${order.folio}`}
          />
        </div>

        <div className="space-y-3 text-center sm:text-left flex-1">
          <div>
            <h2 className="text-sm font-bold text-white">Comprobante digital verificable</h2>
            <p className="text-xs text-slate-200 leading-relaxed mt-1">
              Escanea o comparte este código para comprobar en línea la autenticidad del pago y su clave de rastreo SPEI.
            </p>
          </div>
          <div className="print:hidden flex flex-wrap items-center justify-center sm:justify-start gap-2">
            <a
              href={whatsappReceiptUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="boton-secundario min-h-[40px] px-3.5 py-2 text-xs"
            >
              <MessageCircle className="size-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
              Enviar por WhatsApp
            </a>
            <button
              type="button"
              onClick={() => window.print()}
              className="boton-secundario min-h-[40px] px-3.5 py-2 text-xs"
            >
              <Printer className="size-3.5 text-sky-400 shrink-0" aria-hidden="true" />
              Imprimir
            </button>
            <button
              type="button"
              onClick={() => onOpenVerify && onOpenVerify(verifyRelative)}
              className="boton-secundario min-h-[40px] px-3.5 py-2 text-xs"
            >
              <ExternalLink className="size-3.5 text-slate-200 shrink-0" aria-hidden="true" />
              Ver recibo
            </button>
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={onNewCharge}
        className="print:hidden w-full min-h-[52px] py-3.5 px-5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 active:bg-emerald-600 active:scale-[0.98] text-noche-950 font-extrabold text-sm inline-flex items-center justify-center gap-2 touch-manipulation transition-[transform,background-color] duration-150 ease-out shadow-lg"
      >
        <PlusCircle className="size-5 shrink-0" aria-hidden="true" />
        Nueva venta
      </button>
    </section>
  );
}
