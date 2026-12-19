import React, { useCallback, useRef, useState } from 'react';
import {
  Delete,
  Smartphone,
  AlertCircle,
  ArrowRight,
  Clock,
  CheckCircle2,
  XCircle,
  RotateCcw,
  Plus
} from 'lucide-react';
import { api, newIdempotencyKey } from '../api/client';
import { useOrderSSE } from '../hooks/useOrderSSE';
import {
  estimateSavedCommissionCents,
  formatCentsMXN,
  formatCentsPlain,
  parseInputToCents
} from '../utils/money';
import QRDisplay from './QRDisplay';
import PaymentSuccess from './PaymentSuccess';

const MAX_AMOUNT_CENTS = 100_000_000;
const KEYPAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', 'DEL'];

function MiniStatusPill({ status }) {
  if (status === 'PAID') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-sky-300">
        <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
        Pagado
      </span>
    );
  }
  if (status === 'EXPIRED') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-300">
        <XCircle className="size-3.5 shrink-0" aria-hidden="true" />
        Expirado
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-300">
      <Clock className="size-3.5 shrink-0" aria-hidden="true" />
      Pendiente
    </span>
  );
}

export default function QuickPOS({
  activeOrderId,
  recentOrders = [],
  onSelectOrderId,
  onInspectOrder,
  onPaymentConfirmedSound,
  onOpenVerify,
  onRefreshKpis
}) {
  const [amountCents, setAmountCents] = useState(0);
  const [concept, setConcept] = useState('');
  const [optionalPhone, setOptionalPhone] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() => newIdempotencyKey());
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [errorField, setErrorField] = useState(null);
  const [pushWarningState, setPushWarningState] = useState({ orderId: null, messages: [] });

  const amountInputRef = useRef(null);

  const handleOrderConfirmed = useCallback(
    (confirmedOrder, deltaCents) => {
      if (confirmedOrder.status === 'PAID') {
        onPaymentConfirmedSound?.('full');
      } else if (deltaCents > 0) {
        onPaymentConfirmedSound?.('partial');
      }
      onRefreshKpis?.();
    },
    [onPaymentConfirmedSound, onRefreshKpis]
  );

  const { order, setOrder, applyOrderUpdate, connectionState, duplicateAlert } = useOrderSSE(
    activeOrderId,
    {
      onPaymentConfirmed: handleOrderConfirmed
    }
  );

  const savedCents = estimateSavedCommissionCents(amountCents);
  const formattedAmount = formatCentsPlain(amountCents);

  const resetAmountFeedback = () => {
    setErrorMsg('');
    setErrorField(null);
    setIdempotencyKey(newIdempotencyKey());
  };

  const updateAmountCents = (nextCents) => {
    const safe = Math.max(0, Math.trunc(nextCents || 0));
    if (safe > MAX_AMOUNT_CENTS) return;
    resetAmountFeedback();
    setAmountCents(safe);
  };

  const appendDigit = (digit) => {
    resetAmountFeedback();
    setAmountCents((prev) => {
      const next = prev * 10 + digit;
      return next <= MAX_AMOUNT_CENTS ? next : prev;
    });
  };

  const appendDoubleZero = () => {
    resetAmountFeedback();
    setAmountCents((prev) => {
      if (prev === 0) return 0;
      const next = prev * 100;
      return next <= MAX_AMOUNT_CENTS ? next : prev;
    });
  };

  const removeLastDigit = () => {
    resetAmountFeedback();
    setAmountCents((prev) => Math.trunc(prev / 10));
  };

  const handleKeypadPress = (key) => {
    if (key === 'DEL') {
      removeLastDigit();
      return;
    }
    if (key === '00') {
      appendDoubleZero();
      return;
    }
    appendDigit(Number(key));
  };

  const moveCaretToEnd = (inputEl) => {
    if (!inputEl) return;
    const end = inputEl.value.length;
    try {
      inputEl.setSelectionRange(end, end);
    } catch {
      // Algunos navegadores no permiten setSelectionRange en ciertos modos
    }
  };

  const handleAmountKeyDown = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key >= '0' && e.key <= '9') {
      e.preventDefault();
      appendDigit(Number(e.key));
      return;
    }
    if (e.key === 'Backspace') {
      e.preventDefault();
      removeLastDigit();
      return;
    }
    if (e.key === 'Delete' || e.key === 'Escape') {
      e.preventDefault();
      updateAmountCents(0);
      return;
    }
    if (e.key === 'Enter' || e.key === 'Tab' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      return;
    }
    // Permite eventos de teclados Android (Unidentified/Process) para que los procese onChange
    if (e.key === 'Unidentified' || e.key === 'Process') {
      return;
    }
    e.preventDefault();
  };

  const handleAmountChange = (e) => {
    const digits = e.target.value.replace(/\D/g, '');
    const parsed = digits ? parseInt(digits, 10) : 0;
    if (Number.isNaN(parsed) || parsed > MAX_AMOUNT_CENTS) return;
    updateAmountCents(parsed);
  };

  const handleAmountPaste = (e) => {
    e.preventDefault();
    const pasted = e.clipboardData?.getData('text') || '';
    const parsed = parseInputToCents(pasted);
    if (parsed <= MAX_AMOUNT_CENTS) {
      updateAmountCents(parsed);
    }
  };

  const handleSubmitCharge = async (ev) => {
    ev.preventDefault();
    setErrorMsg('');
    setErrorField(null);

    if (amountCents < 1) {
      setErrorField('amount');
      setErrorMsg('Ingresa un monto válido a partir de $0.01 MXN.');
      amountInputRef.current?.focus();
      return;
    }

    const cleanedPhone = optionalPhone.replace(/\D/g, '');
    if (cleanedPhone.length > 0 && cleanedPhone.length !== 10) {
      setErrorField('phone');
      setErrorMsg('El número celular debe tener exactamente 10 dígitos.');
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
      setPushWarningState({ orderId: created.id, messages: created.push_warnings || [] });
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
    setAmountCents(0);
    setConcept('');
    setOptionalPhone('');
    setErrorMsg('');
    setErrorField(null);
    setPushWarningState({ orderId: null, messages: [] });
    setIdempotencyKey(newIdempotencyKey());
  };

  if (activeOrderId && order?.status === 'PAID') {
    return (
      <div className="max-w-2xl mx-auto">
        <PaymentSuccess
          order={order}
          duplicateAlert={duplicateAlert}
          onReplaySound={() => onPaymentConfirmedSound?.('full', true)}
          onOpenVerify={onOpenVerify}
          onNewCharge={handleResetToNewCharge}
        />
      </div>
    );
  }

  if (activeOrderId && order && order.split_count === 1 && order.payments?.[0]) {
    const activePushWarnings =
      pushWarningState.orderId === order.id ? pushWarningState.messages : [];
    return (
      <div className="max-w-xl mx-auto">
        <QRDisplay
          key={order.payments[0].id}
          order={order}
          payment={order.payments[0]}
          connectionState={connectionState}
          pushWarnings={activePushWarnings}
          onOrderUpdated={(updated) => {
            applyOrderUpdate(updated, 'reconcile');
          }}
          onCancelOrReset={handleResetToNewCharge}
        />
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 lg:gap-6 items-start">
      {/* Columna principal: importe y teclado numérico */}
      <form
        onSubmit={handleSubmitCharge}
        noValidate
        className="xl:col-span-7 superficie-glass p-5 sm:p-6 space-y-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-white leading-tight">Nueva venta</h1>
            <p className="text-xs sm:text-sm text-slate-300 mt-0.5">
              Cobro inmediato directo a tu cuenta con CoDi sin comisiones
            </p>
          </div>
          {amountCents > 0 && (
            <button
              type="button"
              onClick={() => updateAmountCents(0)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white min-h-[36px] px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 transition-[transform,background-color,color] duration-150 ease-out active:scale-95 shrink-0"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              Limpiar
            </button>
          )}
        </div>

        {/* Visor del monto (entrada de derecha a izquierda con centavos automáticos) */}
        <div
          className={`rounded-2xl bg-noche-950/85 border px-4 py-4 flex items-baseline justify-between gap-3 transition-colors duration-150 focus-within:border-sky-400 focus-within:ring-2 focus-within:ring-sky-400/25 ${
            errorField === 'amount' ? 'border-rose-400/70' : 'border-white/15'
          }`}
        >
          <span className="text-xs font-semibold uppercase text-slate-300 shrink-0">MXN</span>
          <div className="flex items-baseline gap-2 min-w-0 flex-1">
            <span className="text-2xl sm:text-3xl font-bold text-sky-400 select-none" aria-hidden="true">
              $
            </span>
            <input
              ref={amountInputRef}
              id="pos-amount"
              type="text"
              inputMode="numeric"
              aria-label="Monto a cobrar en pesos mexicanos"
              aria-invalid={errorField === 'amount' ? 'true' : undefined}
              aria-describedby={errorMsg ? 'pos-error' : undefined}
              value={formattedAmount}
              onKeyDown={handleAmountKeyDown}
              onChange={handleAmountChange}
              onPaste={handleAmountPaste}
              onFocus={(e) => moveCaretToEnd(e.target)}
              onClick={(e) => moveCaretToEnd(e.target)}
              className={`w-full text-right bg-transparent text-3xl sm:text-4xl font-extrabold focus:outline-none font-mono tabular-nums transition-colors duration-150 ${
                amountCents === 0 ? 'text-slate-400/60' : 'text-white'
              }`}
            />
          </div>
        </div>

        {/* Teclado numérico táctil */}
        <div
          role="group"
          aria-label="Teclado numérico"
          className="grid grid-cols-3 gap-2.5 select-none"
        >
          {KEYPAD_KEYS.map((key) => {
            const isDelete = key === 'DEL';
            const isDoubleZero = key === '00';
            return (
              <button
                key={key}
                type="button"
                aria-label={
                  isDelete ? 'Borrar último dígito' : isDoubleZero ? 'Agregar doble cero' : key
                }
                onClick={() => handleKeypadPress(key)}
                className={`h-14 sm:h-[58px] rounded-2xl border text-xl font-bold font-mono tabular-nums flex items-center justify-center touch-manipulation transition-[transform,background-color,border-color] duration-150 ease-out active:scale-[0.95] ${
                  isDelete
                    ? 'bg-white/[0.05] hover:bg-white/[0.12] active:bg-rose-500/25 border-white/10 text-slate-200'
                    : 'bg-white/[0.07] hover:bg-white/[0.14] active:bg-blue-600/35 border-white/10 text-white'
                }`}
              >
                {isDelete ? <Delete className="size-5 text-slate-200" aria-hidden="true" /> : key}
              </button>
            );
          })}
        </div>

        {/* Concepto y envío opcional al celular */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="pos-concept" className="text-xs font-medium text-slate-200">
                Concepto (opcional)
              </label>
              <span className="text-xs font-mono tabular-nums text-slate-400">
                {concept.length}/40
              </span>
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
              placeholder="Ej. Café latte y pan dulce"
              className="campo-entrada"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="pos-phone"
                className="text-xs font-medium text-slate-200 flex items-center gap-1.5"
              >
                <Smartphone className="size-3.5 text-sky-400 shrink-0" aria-hidden="true" />
                Celular CoDi Push (opcional)
              </label>
            </div>
            <input
              id="pos-phone"
              type="tel"
              inputMode="numeric"
              maxLength={10}
              aria-invalid={errorField === 'phone' ? 'true' : undefined}
              aria-describedby={errorField === 'phone' ? 'pos-error' : undefined}
              value={optionalPhone}
              onChange={(e) => {
                setOptionalPhone(e.target.value.replace(/\D/g, '').slice(0, 10));
                setErrorMsg('');
                setErrorField(null);
                setIdempotencyKey(newIdempotencyKey());
              }}
              placeholder="10 dígitos del cliente"
              className="campo-entrada font-mono tabular-nums"
            />
          </div>
        </div>

        {errorMsg && (
          <div
            id="pos-error"
            role="alert"
            className="rounded-xl bg-rose-500/15 border border-rose-400/40 p-3.5 flex items-start gap-2.5 text-xs text-rose-100"
          >
            <AlertCircle className="size-4 text-rose-300 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="space-y-2">
          <button
            type="submit"
            disabled={submitting || amountCents < 1}
            aria-busy={submitting}
            aria-describedby={amountCents < 1 ? 'pos-submit-hint' : undefined}
            className="boton-primario w-full min-h-[54px] py-3.5 px-5 text-base shadow-lg"
          >
            <span className="tabular-nums">
              {submitting
                ? 'Generando cobro CoDi...'
                : amountCents >= 1
                ? `Cobrar ${formatCentsMXN(amountCents)} MXN`
                : 'Ingresa un monto para cobrar'}
            </span>
            <ArrowRight className="size-5 shrink-0" aria-hidden="true" />
          </button>
          {amountCents < 1 && (
            <p id="pos-submit-hint" className="text-xs text-slate-400 text-center">
              Ingresa los dígitos del importe para activar el cobro CoDi.
            </p>
          )}
        </div>
      </form>

      {/* Columna lateral: Resumen del cobro y últimas ventas del turno */}
      <div className="xl:col-span-5 space-y-5">
        <section aria-labelledby="pos-summary-title" className="superficie-glass p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 id="pos-summary-title" className="text-sm font-bold text-white">
              Resumen del cobro
            </h2>
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-sky-500/15 text-sky-200 border border-sky-400/35">
              0% comisión
            </span>
          </div>

          <dl className="rounded-2xl bg-noche-950/75 border border-white/10 p-4 space-y-3 text-sm">
            <div className="flex items-center justify-between text-slate-300">
              <dt>Importe</dt>
              <dd className="font-mono tabular-nums font-semibold text-white">
                {formatCentsMXN(amountCents)}
              </dd>
            </div>
            <div className="flex items-center justify-between text-slate-300">
              <dt>Comisión CoDi</dt>
              <dd className="font-mono tabular-nums font-bold text-sky-400">$0.00</dd>
            </div>
            <div className="border-t border-white/10 pt-3 flex items-center justify-between">
              <dt className="font-semibold text-white">Recibes al instante</dt>
              <dd className="font-mono tabular-nums text-lg font-extrabold text-sky-300">
                {formatCentsMXN(amountCents)}
              </dd>
            </div>
          </dl>

          {savedCents > 0 && (
            <p className="text-xs text-sky-100 bg-sky-500/15 border border-sky-400/25 rounded-xl px-3.5 py-2.5">
              Ahorras{' '}
              <strong className="font-mono tabular-nums text-white">
                {formatCentsMXN(savedCents)} MXN
              </strong>{' '}
              frente a una terminal tradicional con tarjeta.
            </p>
          )}
        </section>

        {/* Últimas ventas del turno */}
        <section aria-labelledby="pos-recent-title" className="superficie-glass p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2 id="pos-recent-title" className="text-sm font-bold text-white">
              Últimas ventas
            </h2>
            <span className="text-xs text-slate-400">Turno actual</span>
          </div>

          {recentOrders.length === 0 ? (
            <div className="rounded-2xl bg-noche-950/55 border border-white/10 px-4 py-6 text-center space-y-3">
              <p className="text-xs text-slate-300">
                Tus cobros recientes aparecerán aquí al instante.
              </p>
              <button
                type="button"
                onClick={() => amountInputRef.current?.focus()}
                className="boton-secundario px-3.5 py-2 text-xs min-h-[38px]"
              >
                <Plus className="size-3.5 text-sky-400" aria-hidden="true" />
                Ingresar primer monto
              </button>
            </div>
          ) : (
            <ul className="space-y-2">
              {recentOrders.slice(0, 5).map((ord) => (
                <li key={ord.id}>
                  <button
                    type="button"
                    onClick={() => onInspectOrder?.(ord)}
                    className="w-full text-left rounded-xl bg-noche-950/65 hover:bg-noche-950/90 border border-white/10 hover:border-white/20 px-3.5 py-3 flex items-center justify-between gap-3 transition-[transform,background-color,border-color] duration-150 ease-out active:scale-[0.99]"
                  >
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-semibold text-white truncate">
                        {ord.concept}
                      </div>
                      <div className="flex items-center gap-2 mt-1">
                        <MiniStatusPill status={ord.status} />
                        <span className="text-xs font-mono tabular-nums text-slate-400">
                          {ord.folio}
                        </span>
                      </div>
                    </div>
                    <span className="font-mono tabular-nums text-sm font-bold text-white shrink-0">
                      {formatCentsMXN(ord.total_cents)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
