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
    <div className="rounded-3xl bg-gradient-to-br from-emerald-950/95 via-emerald-900/75 to-noche-900 border-2 border-emerald-400/50 p-6 sm:p-7 shadow-2xl space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-14 h-14 rounded-2xl bg-emerald-500 text-noche-950 flex items-center justify-center shadow-lg shrink-0">
            <ShieldCheck className="w-8 h-8" />
          </div>
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-300">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Transferencia confirmada
            </span>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-white leading-tight">
              Pago recibido
            </h2>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onReplayVoice && onReplayVoice(order.total_cents)}
          className="print:hidden inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-300/35 text-xs font-semibold text-emerald-100 transition-colors self-start"
        >
          <Volume2 className="w-4 h-4" />
          Repetir aviso
        </button>
      </div>

      {(totalDuplicates > 0 || duplicateAlert) && (
        <div className="rounded-2xl bg-amber-500/20 border border-amber-400/50 p-4 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
          <div className="text-xs text-amber-100 space-y-1">
            <p className="font-bold text-sm text-amber-200">
              Aviso: se recibio mas de un pago sobre este mismo QR
            </p>
            <p>
              Revisa los movimientos para conciliar y devolver el excedente al cliente si corresponde.
            </p>
          </div>
        </div>
      )}

      <div className="rounded-2xl bg-black/25 border border-white/15 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-wider text-emerald-300 font-semibold">
            Importe liquidado
          </p>
          <div className="text-4xl font-extrabold text-white mt-0.5 font-mono">
            {formatCentsMXN(order.total_cents)}{' '}
            <span className="text-base font-sans font-semibold text-emerald-200">MXN</span>
          </div>
          <p className="text-sm text-emerald-100/90 mt-1">{order.concept}</p>
        </div>

        <div className="text-xs space-y-1.5 font-mono text-emerald-100/90 bg-white/[0.06] rounded-xl p-3.5 border border-white/10">
          <div>
            <span className="text-emerald-300/80">Folio:</span>{' '}
            <strong className="text-white">{order.folio}</strong>
          </div>
          {primaryPayment?.tracking_key && (
            <div>
              <span className="text-emerald-300/80">Clave SPEI:</span>{' '}
              <strong className="text-white">{primaryPayment.tracking_key}</strong>
            </div>
          )}
          {primaryPayment?.masked_clabe && (
            <div>
              <span className="text-emerald-300/80">Cuenta origen:</span>{' '}
              <span className="text-white">{primaryPayment.masked_clabe}</span>
            </div>
          )}
          <div>
            <span className="text-emerald-300/80">Comision CoDi:</span>{' '}
            <strong className="text-emerald-300">$0.00 MXN</strong>
          </div>
        </div>
      </div>

      {order.split_count > 1 && (
        <div className="rounded-2xl bg-black/20 border border-white/10 p-4 space-y-2">
          <p className="text-xs font-semibold text-emerald-200 uppercase tracking-wider">
            Desglose de cuenta dividida ({order.split_count} pagos)
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {order.payments.map((part) => (
              <div
                key={part.id}
                className="rounded-xl bg-white/[0.06] px-3 py-2 text-xs flex items-center justify-between gap-2"
              >
                <span className="text-white font-medium">{part.label}</span>
                <div className="text-right font-mono">
                  <div className="text-emerald-300 font-bold">{formatCentsMXN(part.amount_cents)}</div>
                  {part.tracking_key && (
                    <div className="text-[10px] text-slate-300">SPEI: {part.tracking_key}</div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Comprobante digital verificable */}
      <div className="rounded-2xl bg-noche-950/65 border border-white/15 p-4 sm:p-5 flex flex-col sm:flex-row items-center gap-5">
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
          />
        </div>

        <div className="space-y-3 text-center sm:text-left flex-1">
          <div>
            <h3 className="text-sm font-bold text-white">Comprobante digital verificable</h3>
            <p className="text-xs text-slate-300 leading-relaxed mt-1">
              Escanea o comparte este codigo para comprobar en linea la autenticidad del pago y su clave de rastreo SPEI.
            </p>
          </div>
          <div className="print:hidden flex flex-wrap items-center justify-center sm:justify-start gap-2">
            <a
              href={whatsappReceiptUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="boton-secundario px-3 py-2 text-xs"
            >
              <MessageCircle className="w-3.5 h-3.5 text-emerald-400" />
              Enviar por WhatsApp
            </a>
            <button
              type="button"
              onClick={() => window.print()}
              className="boton-secundario px-3 py-2 text-xs"
            >
              <Printer className="w-3.5 h-3.5 text-sky-400" />
              Imprimir
            </button>
            <button
              type="button"
              onClick={() => onOpenVerify && onOpenVerify(verifyRelative)}
              className="boton-secundario px-3 py-2 text-xs"
            >
              <ExternalLink className="w-3.5 h-3.5 text-slate-300" />
              Ver recibo
            </button>
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={onNewCharge}
        className="print:hidden w-full py-3.5 px-5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-noche-950 font-extrabold text-sm inline-flex items-center justify-center gap-2 transition-colors shadow-lg"
      >
        <PlusCircle className="w-5 h-5" />
        Nueva venta
      </button>
    </div>
  );
}
