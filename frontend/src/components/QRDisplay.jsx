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
  MessageCircle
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
  onOrderUpdated,
  onCancelOrReset
}) {
  const [secondsLeft, setSecondsLeft] = useState(() => computeSecondsLeft(order?.expires_at));
  const [reconciling, setReconciling] = useState(false);
  const [reconcileFeedback, setReconcileFeedback] = useState('');
  const [pushPhone, setPushPhone] = useState('');
  const [sendingPush, setSendingPush] = useState(false);
  const [pushFeedback, setPushFeedback] = useState('');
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
    `Hola, aqui tienes tu enlace de cobro CoDi sin comision por ${formatCentsMXN(payment.amount_cents)} MXN (${order.concept}): ${publicPayUrl}`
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
        setReconcileFeedback('El cobro sigue pendiente de autorizacion en el banco del cliente.');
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
      setPushFeedback('Ingresa los 10 digitos del numero celular del cliente.');
      return;
    }
    setSendingPush(true);
    setPushFeedback('');
    try {
      const updated = await api.sendPaymentPush(payment.id, cleanPhone);
      onOrderUpdated?.(updated);
      setPushPhone('');
      setPushFeedback('Notificacion CoDi enviada al celular del cliente.');
    } catch (err) {
      setPushFeedback(err.message || 'No fue posible enviar la notificacion CoDi.');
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

  return (
    <div className="superficie-glass p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border ${
              isExpired
                ? 'bg-rose-500/20 text-rose-300 border-rose-400/35'
                : 'bg-amber-500/20 text-amber-300 border-amber-400/35'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            {isExpired ? 'Cobro expirado' : `Expira en ${formatCountdown(secondsLeft)}`}
          </span>

          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs bg-white/10 text-slate-300 border border-white/10">
            <Radio
              className={`w-3.5 h-3.5 ${
                connectionState === 'conectado' ? 'text-emerald-400' : 'text-amber-400'
              }`}
            />
            {connectionState === 'conectado' ? 'Confirmacion en vivo' : 'Verificacion automatica'}
          </span>
        </div>

        <span className="text-xs font-mono text-slate-400">Folio {order.folio}</span>
      </div>

      <div className="text-center space-y-1">
        {order.split_count > 1 && (
          <p className="text-xs uppercase tracking-wider text-sky-300 font-semibold">{payment.label}</p>
        )}
        <div className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight font-mono">
          {formatCentsMXN(payment.amount_cents)}{' '}
          <span className="text-base font-sans font-semibold text-slate-400">MXN</span>
        </div>
        <p className="text-sm text-slate-300">{order.concept}</p>
      </div>

      {/* QR sobre blanco puro #FFFFFF con logotipo oficial pey + CoDi */}
      <div className="flex flex-col items-center">
        {isExpired ? (
          <div className="w-64 h-64 rounded-2xl bg-rose-950/50 border border-rose-400/30 flex flex-col items-center justify-center p-6 text-center space-y-2">
            <AlertTriangle className="w-10 h-10 text-rose-400" />
            <p className="text-sm font-semibold text-rose-200">El codigo QR vencio</p>
            <p className="text-xs text-slate-300">
              Genera un nuevo cobro para que el cliente pueda autorizarlo sin error.
            </p>
          </div>
        ) : (
          <div
            className="rounded-2xl shadow-2xl px-6 py-5 flex flex-col items-center"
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
            />
            <span className="mt-3 text-[11px] font-semibold tracking-wide text-slate-700">
              Escanea desde la seccion CoDi de tu banco
            </span>
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-slate-400 font-mono">
          <span>Ref: {payment.num_ref}</span>
          {payment.pey_charge_id && <span>IDC: {payment.pey_charge_id}</span>}
        </div>
      </div>

      {/* Envio directo al celular por CoDi Push */}
      {!isExpired && (
        <form onSubmit={handleSendPush} className="superficie-glass-suave p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor={`push-${payment.id}`} className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
              <Smartphone className="w-4 h-4 text-sky-400" />
              Enviar cobro al celular (CoDi Push)
            </label>
            {payment.push_phone_masked && (
              <span className="text-[11px] text-emerald-300 font-mono">
                Enviado a {payment.push_phone_masked}
              </span>
            )}
          </div>
          <div className="flex gap-2">
            <input
              id={`push-${payment.id}`}
              type="tel"
              inputMode="numeric"
              maxLength={10}
              value={pushPhone}
              onChange={(e) => setPushPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
              placeholder="Celular a 10 digitos"
              className="flex-1 rounded-xl bg-slate-950/70 border border-white/15 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400 font-mono"
            />
            <button
              type="submit"
              disabled={sendingPush || pushPhone.length !== 10}
              className="boton-primario px-3.5 py-2 text-xs shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              {sendingPush ? 'Enviando...' : 'Enviar'}
            </button>
          </div>
          {pushFeedback && <p className="text-xs text-sky-300">{pushFeedback}</p>}
        </form>
      )}

      {/* Opciones de cobro a distancia y sin contacto */}
      {!isExpired && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="boton-secundario py-2.5 px-3 text-xs"
          >
            <MessageCircle className="w-4 h-4 text-emerald-400" />
            WhatsApp
          </a>

          <button
            type="button"
            onClick={handleCopyPayUrl}
            className="boton-secundario py-2.5 px-3 text-xs"
          >
            {copiedLink ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4 text-slate-300" />}
            {copiedLink ? 'Copiado' : 'Copiar enlace'}
          </button>

          <button
            type="button"
            onClick={() => writePaymentUrlToTag(publicPayUrl)}
            className="boton-secundario py-2.5 px-3 text-xs"
          >
            <Nfc className="w-4 h-4 text-sky-400" />
            {nfcSupported ? 'Grabar NFC' : 'Etiqueta NFC'}
          </button>
        </div>
      )}

      {nfcStatus !== 'inactivo' && nfcMessage && (
        <div
          className={`rounded-xl px-3.5 py-2.5 text-xs border ${
            nfcStatus === 'grabado'
              ? 'bg-emerald-500/15 text-emerald-200 border-emerald-400/30'
              : nfcStatus === 'esperando_tag'
              ? 'bg-sky-500/15 text-sky-200 border-sky-400/30'
              : 'bg-amber-500/15 text-amber-200 border-amber-400/30'
          }`}
        >
          {nfcMessage}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
        <button
          type="button"
          onClick={handleReconcile}
          disabled={reconciling}
          className="boton-secundario py-2 px-3.5 text-xs"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${reconciling ? 'animate-spin' : ''}`} />
          {reconciling ? 'Consultando...' : 'Consultar estado del pago'}
        </button>

        {onCancelOrReset && (
          <button
            type="button"
            onClick={onCancelOrReset}
            className="text-xs text-slate-400 hover:text-white px-3 py-2 transition-colors"
          >
            Nuevo cobro
          </button>
        )}
      </div>

      {reconcileFeedback && (
        <p className="text-xs text-slate-300 bg-white/[0.05] rounded-xl px-3 py-2 border border-white/10">
          {reconcileFeedback}
        </p>
      )}
    </div>
  );
}
