import React, { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Clock,
  RefreshCw,
  Smartphone,
  Nfc,
  Copy,
  Check,
  Radio,
  AlertTriangle,
  Send,
  MessageCircle,
  PlusCircle
} from 'lucide-react';
import { api } from '../api/client';
import { useWebNFC } from '../hooks/useWebNFC';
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

export default function QRDisplay({
  order,
  payment,
  connectionState,
  pushWarnings = [],
  onOrderUpdated,
  onCancelOrReset
}) {
  const [secondsLeft, setSecondsLeft] = useState(() => computeSecondsLeft(order?.expires_at));
  const [reconciling, setReconciling] = useState(false);
  const [reconcileFeedback, setReconcileFeedback] = useState('');
  const [pushPhone, setPushPhone] = useState('');
  const [sendingPush, setSendingPush] = useState(false);
  const [pushFeedback, setPushFeedback] = useState('');
  const [pushError, setPushError] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const { isSupported: nfcSupported, nfcStatus, nfcMessage, writePaymentUrlToTag } = useWebNFC();

  useEffect(() => {
    if (!order?.expires_at) {
      setSecondsLeft(null);
      return undefined;
    }

    const tick = () => setSecondsLeft(computeSecondsLeft(order.expires_at));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [order?.expires_at]);

  if (!order || !payment) return null;

  const isExpired =
    payment.status === 'EXPIRED' ||
    order.status === 'EXPIRED' ||
    (secondsLeft !== null && secondsLeft <= 0);

  const publicPayUrl = payment.payment_url || `${window.location.origin}/pay/${payment.id}`;
  const whatsappText = encodeURIComponent(
    `Hola, aquí tienes tu enlace de cobro CoDi sin comisión por ${formatCentsMXN(payment.amount_cents)} MXN (${order.concept}): ${publicPayUrl}`
  );
  const whatsappUrl = `https://wa.me/?text=${whatsappText}`;

  const handleReconcile = async () => {
    setReconciling(true);
    setReconcileFeedback('');
    try {
      const updated = await api.reconcileOrder(order.id);
      onOrderUpdated?.(updated);
      const updatedPart = updated.payments?.find((p) => p.id === payment.id);
      if (updatedPart?.status === 'PAID') {
        setReconcileFeedback('Pago confirmado correctamente.');
      } else {
        setReconcileFeedback('El cobro sigue pendiente de autorización en el banco del cliente.');
      }
    } catch (err) {
      setReconcileFeedback(err.message || 'No se pudo consultar el estado del pago.');
    } finally {
      setReconciling(false);
    }
  };

  const handleSendPush = async (ev) => {
    ev.preventDefault();
    const cleanPhone = pushPhone.replace(/\D/g, '');
    if (cleanPhone.length !== 10) {
      setPushError(true);
      setPushFeedback('Ingresa los 10 dígitos del número celular del cliente.');
      return;
    }
    setSendingPush(true);
    setPushError(false);
    setPushFeedback('');
    try {
      const updated = await api.sendPaymentPush(payment.id, cleanPhone);
      onOrderUpdated?.(updated);
      setPushPhone('');
      setPushFeedback('Notificación CoDi enviada al celular del cliente.');
    } catch (err) {
      setPushError(true);
      setPushFeedback(err.message || 'No fue posible enviar la notificación CoDi.');
    } finally {
      setSendingPush(false);
    }
  };

  const handleCopyPayUrl = async () => {
    try {
      await navigator.clipboard.writeText(publicPayUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      // Sin permiso de portapapeles
    }
  };

  const pushInputId = `push-${payment.id}`;
  const pushFeedbackId = `push-feedback-${payment.id}`;

  return (
    <div className="superficie-glass p-5 sm:p-6 space-y-5 anim-entrada">
      {/* Estado y tiempo de expiración */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold font-mono tabular-nums border ${
              isExpired
                ? 'bg-rose-500/20 text-rose-200 border-rose-400/40'
                : 'bg-amber-500/20 text-amber-200 border-amber-400/40'
            }`}
          >
            <Clock className="size-3.5 shrink-0" aria-hidden="true" />
            {isExpired ? 'Cobro expirado' : `Expira en ${formatCountdown(secondsLeft)}`}
          </span>

          <span
            role="status"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs bg-white/[0.08] text-slate-200 border border-white/10"
          >
            <span
              aria-hidden="true"
              className={`size-2 rounded-full ${
                connectionState === 'conectado'
                  ? 'bg-sky-400 anim-pulso-vivo'
                  : 'bg-amber-400'
              }`}
            />
            <Radio className="size-3.5 text-slate-300 hidden sm:inline" aria-hidden="true" />
            {connectionState === 'conectado' ? 'Confirmación en vivo' : 'Verificación automática'}
          </span>
        </div>

        <span className="text-xs font-mono tabular-nums text-slate-300">Folio {order.folio}</span>
      </div>

      {/* Importe y concepto */}
      <div className="text-center space-y-1">
        {order.split_count > 1 && (
          <p className="text-xs uppercase text-sky-300 font-semibold">{payment.label}</p>
        )}
        <h1 className="text-3xl sm:text-4xl font-extrabold text-white font-mono tabular-nums leading-tight">
          {formatCentsMXN(payment.amount_cents)}{' '}
          <span className="text-base font-sans font-semibold text-slate-300">MXN</span>
        </h1>
        <p className="text-sm text-slate-200">{order.concept}</p>
      </div>

      {/* REGLA DE ORO: QR sobre blanco puro #FFFFFF con logotipo oficial pey + CoDi */}
      <div className="flex flex-col items-center">
        {isExpired ? (
          <div className="size-64 rounded-2xl bg-rose-950/60 border border-rose-400/35 flex flex-col items-center justify-center p-6 text-center space-y-3">
            <AlertTriangle className="size-10 text-rose-300" aria-hidden="true" />
            <p className="text-sm font-semibold text-rose-100">El código QR venció</p>
            <p className="text-xs text-slate-200">
              Genera un nuevo cobro para que el cliente pueda autorizarlo sin error.
            </p>
            {onCancelOrReset && (
              <button
                type="button"
                onClick={onCancelOrReset}
                className="boton-primario px-4 py-2 text-xs min-h-[38px]"
              >
                <PlusCircle className="size-3.5" aria-hidden="true" />
                Generar nuevo cobro
              </button>
            )}
          </div>
        ) : (
          <div
            className="rounded-2xl shadow-xl px-6 py-5 flex flex-col items-center"
            style={{ backgroundColor: '#FFFFFF' }}
          >
            <img
              src="/brand/pey-codi-claro.svg"
              alt="pey y CoDi"
              className="h-7 w-auto mb-3"
            />
            <QRCodeSVG
              value={payment.qr_payload}
              size={224}
              bgColor="#FFFFFF"
              fgColor="#000000"
              level="M"
              includeMargin={false}
              role="img"
              aria-label={`Código QR CoDi para cobrar ${formatCentsMXN(payment.amount_cents)} MXN`}
            />
            <span className="mt-3 text-xs font-semibold text-slate-800 text-center">
              Escanea desde la sección CoDi de tu banco
            </span>
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-slate-300 font-mono tabular-nums">
          <span>Ref: {payment.num_ref}</span>
          {payment.pey_charge_id && <span>IDC: {payment.pey_charge_id}</span>}
        </div>
      </div>

      {/* Aviso no bloqueante si el QR se creó pero falló el envío CoDi Push inicial */}
      {!isExpired && pushWarnings.length > 0 && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl bg-amber-500/15 border border-amber-400/40 p-3.5 flex items-start gap-2.5 text-xs text-amber-100"
        >
          <AlertTriangle className="size-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            {pushWarnings.map((msg, idx) => (
              <p key={idx}>{msg}</p>
            ))}
          </div>
        </div>
      )}

      {/* Envío directo al celular por CoDi Push */}
      {!isExpired && (
        <form onSubmit={handleSendPush} noValidate className="superficie-glass-suave p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor={pushInputId}
              className="text-xs font-semibold text-slate-100 flex items-center gap-1.5"
            >
              <Smartphone className="size-4 text-sky-400 shrink-0" aria-hidden="true" />
              Enviar cobro al celular (CoDi Push)
            </label>
            {payment.push_phone_masked && (
              <span className="text-xs text-sky-300 font-mono tabular-nums">
                Enviado a {payment.push_phone_masked}
              </span>
            )}
          </div>
          <div className="flex gap-2">
            <input
              id={pushInputId}
              type="tel"
              inputMode="numeric"
              maxLength={10}
              aria-invalid={pushError ? 'true' : undefined}
              aria-describedby={pushFeedback ? pushFeedbackId : undefined}
              value={pushPhone}
              onChange={(e) => {
                setPushPhone(e.target.value.replace(/\D/g, '').slice(0, 10));
                if (pushError) setPushError(false);
              }}
              placeholder="Celular a 10 dígitos"
              className="campo-entrada flex-1 font-mono tabular-nums py-2"
            />
            <button
              type="submit"
              disabled={sendingPush || pushPhone.length !== 10}
              aria-busy={sendingPush}
              className="boton-primario px-4 min-h-[42px] text-xs shrink-0"
            >
              <Send className="size-3.5 shrink-0" aria-hidden="true" />
              {sendingPush ? 'Enviando...' : 'Enviar'}
            </button>
          </div>
          {pushFeedback && (
            <p
              id={pushFeedbackId}
              role={pushError ? 'alert' : 'status'}
              aria-live="polite"
              className={`text-xs ${pushError ? 'text-rose-200' : 'text-sky-200'}`}
            >
              {pushFeedback}
            </p>
          )}
        </form>
      )}

      {/* Opciones de cobro a distancia y sin contacto */}
      {!isExpired && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="boton-secundario min-h-[44px] py-2.5 px-3 text-xs"
          >
            <MessageCircle className="size-4 text-sky-400 shrink-0" aria-hidden="true" />
            WhatsApp
          </a>

          <button
            type="button"
            onClick={handleCopyPayUrl}
            className="boton-secundario min-h-[44px] py-2.5 px-3 text-xs"
          >
            {copiedLink ? (
              <Check className="size-4 text-sky-400 shrink-0" aria-hidden="true" />
            ) : (
              <Copy className="size-4 text-slate-300 shrink-0" aria-hidden="true" />
            )}
            {copiedLink ? 'Enlace copiado' : 'Copiar enlace'}
          </button>

          <button
            type="button"
            onClick={() => writePaymentUrlToTag(publicPayUrl)}
            className="boton-secundario min-h-[44px] py-2.5 px-3 text-xs"
          >
            <Nfc className="size-4 text-sky-400 shrink-0" aria-hidden="true" />
            {nfcSupported ? 'Grabar NFC' : 'Etiqueta NFC'}
          </button>
        </div>
      )}

      {nfcStatus !== 'inactivo' && nfcMessage && (
        <div
          role="status"
          aria-live="polite"
          className={`rounded-xl px-3.5 py-2.5 text-xs border ${
            nfcStatus === 'grabado'
              ? 'bg-sky-500/20 text-sky-100 border-sky-400/40'
              : nfcStatus === 'esperando_tag'
              ? 'bg-blue-500/15 text-blue-100 border-blue-400/35'
              : 'bg-amber-500/15 text-amber-100 border-amber-400/35'
          }`}
        >
          {nfcMessage}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/10">
        <button
          type="button"
          onClick={handleReconcile}
          disabled={reconciling}
          aria-busy={reconciling}
          className="boton-secundario min-h-[42px] py-2 px-3.5 text-xs"
        >
          <RefreshCw
            className={`size-3.5 shrink-0 ${reconciling ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          {reconciling ? 'Consultando...' : 'Consultar estado del pago'}
        </button>

        {onCancelOrReset && (
          <button
            type="button"
            onClick={onCancelOrReset}
            className="min-h-[42px] text-xs font-medium text-slate-300 hover:text-white px-3.5 py-2 rounded-xl hover:bg-white/[0.08] transition-colors duration-150"
          >
            Nuevo cobro
          </button>
        )}
      </div>

      {reconcileFeedback && (
        <p
          role="status"
          aria-live="polite"
          className="text-xs text-slate-200 bg-white/[0.06] rounded-xl px-3.5 py-2.5 border border-white/10"
        >
          {reconcileFeedback}
        </p>
      )}
    </div>
  );
}
