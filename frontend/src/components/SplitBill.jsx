import React, { useCallback, useEffect, useState } from 'react';
import {
  Users,
  CheckCircle2,
  Clock,
  AlertCircle,
  Plus,
  Minus,
  ArrowRight
} from 'lucide-react';
import { api, newIdempotencyKey } from '../api/client';
import { useOrderSSE } from '../hooks/useOrderSSE';
import {
  centsToInputString,
  formatCentsMXN,
  parseInputToCents
} from '../utils/money';
import QRDisplay from './QRDisplay';
import PaymentSuccess from './PaymentSuccess';

function computeEvenShares(totalCents, count) {
  if (count <= 0) return [];
  const safeTotal = Math.max(0, totalCents);
  const base = Math.trunc(safeTotal / count);
  const remainder = safeTotal % count;
  return Array.from({ length: count }, (_, idx) => {
    const share = base + (idx < remainder ? 1 : 0);
    return {
      label: `Persona ${idx + 1}`,
      amountStr: share > 0 ? centsToInputString(share) : '0.00',
      phone: ''
    };
  });
}

export default function SplitBill({
  activeSplitOrderId,
  onSelectSplitOrderId,
  onPaymentConfirmedSound,
  onOpenVerify,
  onRefreshKpis
}) {
  const [totalInput, setTotalInput] = useState('300.00');
  const [concept, setConcept] = useState('');
  const [splitCount, setSplitCount] = useState(3);
  const [customMode, setCustomMode] = useState(false);
  const [customParts, setCustomParts] = useState(() => computeEvenShares(30000, 3));
  const [selectedPartIndex, setSelectedPartIndex] = useState(0);
  const [idempotencyKey, setIdempotencyKey] = useState(() => newIdempotencyKey());
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [pushWarningState, setPushWarningState] = useState({ orderId: null, messages: [] });

  const totalCents = parseInputToCents(totalInput);

  useEffect(() => {
    if (!customMode) {
      setCustomParts(computeEvenShares(totalCents, splitCount));
    } else {
      setCustomParts((prev) => {
        if (prev.length === splitCount) return prev;
        return computeEvenShares(totalCents, splitCount);
      });
    }
  }, [totalCents, splitCount, customMode]);

  const handlePartConfirmed = useCallback(
    (updatedOrder, deltaCents) => {
      if (updatedOrder.status === 'PAID') {
        onPaymentConfirmedSound?.('full');
      } else if (deltaCents > 0) {
        onPaymentConfirmedSound?.('partial');
      }
      onRefreshKpis?.();
    },
    [onPaymentConfirmedSound, onRefreshKpis]
  );

  const { order, setOrder, applyOrderUpdate, connectionState, duplicateAlert } = useOrderSSE(
    activeSplitOrderId,
    {
      onPaymentConfirmed: handlePartConfirmed
    }
  );

  // Si la parte seleccionada acaba de pagarse, saltar automáticamente a la siguiente pendiente
  useEffect(() => {
    if (!order?.payments?.length) return;
    const current = order.payments[selectedPartIndex];
    if (current && current.status === 'PAID') {
      const nextPendingIdx = order.payments.findIndex((p) => p.status === 'PENDING');
      if (nextPendingIdx !== -1) {
        setSelectedPartIndex(nextPendingIdx);
      }
    }
  }, [order, selectedPartIndex]);

  const assignedCustomCents = customParts.reduce(
    (sum, part) => sum + parseInputToCents(part.amountStr),
    0
  );
  const diffCents = totalCents - assignedCustomCents;

  const handleCreateSplitOrder = async (ev) => {
    ev.preventDefault();
    setErrorMsg('');

    if (totalCents < splitCount) {
      setErrorMsg(
        `El total debe permitir al menos $0.01 MXN por cada una de las ${splitCount} partes.`
      );
      return;
    }

    let splitPartsPayload = null;
    if (customMode) {
      if (diffCents !== 0) {
        setErrorMsg('La suma de los montos individuales debe coincidir exactamente con el total.');
        return;
      }
      for (const part of customParts) {
        const partCents = parseInputToCents(part.amountStr);
        if (partCents < 1) {
          setErrorMsg('Cada persona debe pagar como mínimo $0.01 MXN.');
          return;
        }
        if (part.phone && part.phone.length !== 10) {
          setErrorMsg(`El celular en ${part.label} debe tener 10 dígitos o dejarse vacío.`);
          return;
        }
      }
      splitPartsPayload = customParts.map((part, idx) => ({
        label: part.label.trim() || `Persona ${idx + 1}`,
        amount_cents: parseInputToCents(part.amountStr),
        phone_number: part.phone || null
      }));
    }

    setSubmitting(true);
    try {
      const created = await api.createOrder(
        {
          concept: concept.trim() || 'Cuenta dividida',
          total_cents: totalCents,
          split_count: splitCount,
          split_parts: splitPartsPayload,
          expiration_seconds: 900
        },
        idempotencyKey
      );
      applyOrderUpdate(created, 'created');
      setPushWarningState({ orderId: created.id, messages: created.push_warnings || [] });
      setSelectedPartIndex(0);
      onSelectSplitOrderId(created.id);
      onRefreshKpis?.();
    } catch (err) {
      setErrorMsg(err.message || 'No fue posible crear la cuenta dividida.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetSplit = () => {
    onSelectSplitOrderId(null);
    setOrder(null);
    setSelectedPartIndex(0);
    setErrorMsg('');
    setPushWarningState({ orderId: null, messages: [] });
    setIdempotencyKey(newIdempotencyKey());
  };

  if (activeSplitOrderId && order?.status === 'PAID') {
    return (
      <div className="max-w-2xl mx-auto">
        <PaymentSuccess
          order={order}
          duplicateAlert={duplicateAlert}
          onReplaySound={() => onPaymentConfirmedSound?.('full', true)}
          onOpenVerify={onOpenVerify}
          onNewCharge={handleResetSplit}
        />
      </div>
    );
  }

  if (activeSplitOrderId && order?.payments?.length) {
    const paidPartsCount = order.payments.filter((p) => p.status === 'PAID').length;
    const progressPct = Math.min(
      100,
      Math.trunc(((order.paid_cents || 0) * 100) / Math.max(1, order.total_cents))
    );
    const activePayment = order.payments[selectedPartIndex] || order.payments[0];
    const activePushWarnings =
      pushWarningState.orderId === order.id ? pushWarningState.messages : [];

    return (
      <div className="space-y-5 max-w-4xl mx-auto anim-entrada">
        {activePushWarnings.length > 0 && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-2xl bg-amber-500/15 border border-amber-400/40 p-4 flex items-start gap-2.5 text-xs text-amber-100"
          >
            <AlertCircle className="size-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              {activePushWarnings.map((msg, idx) => (
                <p key={idx}>{msg}</p>
              ))}
            </div>
          </div>
        )}

        {/* Barra de progreso global en tiempo real (compositor GPU: transform scaleX) */}
        <section className="superficie-glass p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold text-white leading-tight">{order.concept}</h1>
              <p className="text-xs text-slate-300 font-mono tabular-nums mt-0.5">
                Folio {order.folio} · {paidPartsCount} de {order.split_count} pagos acreditados
              </p>
            </div>
            <div className="text-right">
              <div className="text-xl font-extrabold text-sky-300 font-mono tabular-nums">
                {formatCentsMXN(order.paid_cents || 0)}{' '}
                <span className="text-xs text-slate-300 font-normal">
                  de {formatCentsMXN(order.total_cents)}
                </span>
              </div>
              <span className="text-xs text-slate-300 tabular-nums">{progressPct}% completado</span>
            </div>
          </div>

          <div
            role="progressbar"
            aria-label="Progreso de cobros de la cuenta dividida"
            aria-valuenow={progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
            className="w-full h-3 rounded-full bg-noche-950/90 border border-white/10 overflow-hidden"
          >
            <div
              className="h-full w-full bg-sky-400 origin-left transition-transform duration-300 ease-out"
              style={{ transform: `scaleX(${progressPct / 100})` }}
            />
          </div>

          {/* Pestañas por persona */}
          <div
            role="tablist"
            aria-label="Integrantes de la cuenta dividida"
            className="flex flex-wrap gap-2 pt-1"
          >
            {order.payments.map((part, idx) => {
              const isSelected = idx === selectedPartIndex;
              const isPaid = part.status === 'PAID';
              return (
                <button
                  key={part.id}
                  id={`split-tab-${part.id}`}
                  role="tab"
                  aria-selected={isSelected}
                  aria-controls={`split-panel-${part.id}`}
                  type="button"
                  onClick={() => setSelectedPartIndex(idx)}
                  className={`inline-flex items-center gap-2 min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-semibold border touch-manipulation transition-[transform,background-color,border-color,color] duration-150 ease-out active:scale-[0.97] ${
                    isSelected
                      ? 'bg-white text-noche-900 border-white shadow-md'
                      : isPaid
                      ? 'bg-sky-500/15 text-sky-200 border-sky-400/35 hover:bg-sky-500/20'
                      : 'bg-white/[0.06] text-slate-200 border-white/10 hover:bg-white/[0.12]'
                  }`}
                >
                  {isPaid ? (
                    <CheckCircle2 className="size-4 text-sky-400 shrink-0" aria-hidden="true" />
                  ) : (
                    <Clock className="size-4 text-amber-400 shrink-0" aria-hidden="true" />
                  )}
                  <span>{part.label}</span>
                  <span className="font-mono tabular-nums">{formatCentsMXN(part.amount_cents)}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Detalle de la pestaña activa */}
        <div
          id={`split-panel-${activePayment.id}`}
          role="tabpanel"
          aria-labelledby={`split-tab-${activePayment.id}`}
        >
          {activePayment.status === 'PAID' ? (
            <div className="superficie-glass p-6 border-sky-400/45 bg-blue-950/75 space-y-3 max-w-xl mx-auto anim-exito">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="size-7 text-sky-400 shrink-0" aria-hidden="true" />
                <div>
                  <h2 className="text-base font-bold text-white">
                    {activePayment.label} ya liquidó su parte
                  </h2>
                  <p className="text-xs text-sky-200 font-mono tabular-nums">
                    Monto: {formatCentsMXN(activePayment.amount_cents)} MXN
                  </p>
                </div>
              </div>
              <div className="text-xs font-mono tabular-nums text-slate-200 space-y-1 pt-2.5 border-t border-white/10">
                {activePayment.tracking_key && (
                  <div>Clave de rastreo SPEI: {activePayment.tracking_key}</div>
                )}
                {activePayment.external_folio && (
                  <div>ID Transacción pey: {activePayment.external_folio}</div>
                )}
              </div>
            </div>
          ) : (
            <div className="max-w-xl mx-auto">
              <QRDisplay
                key={activePayment.id}
                order={order}
                payment={activePayment}
                connectionState={connectionState}
                onOrderUpdated={(updated) => {
                  applyOrderUpdate(updated, 'reconcile');
                }}
                onCancelOrReset={handleResetSplit}
              />
            </div>
          )}
        </div>
      </div>
    );
  }

  const isSubmitDisabled = submitting || (customMode && diffCents !== 0);

  return (
    <div className="max-w-3xl mx-auto superficie-glass p-5 sm:p-7 space-y-6">
      <div className="flex items-center gap-3">
        <div className="size-11 rounded-2xl bg-blue-500/20 border border-blue-400/35 flex items-center justify-center shrink-0">
          <Users className="size-5 text-sky-400" aria-hidden="true" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-white leading-tight">Dividir cuenta</h1>
          <p className="text-xs sm:text-sm text-slate-300 mt-0.5">
            Crea un cobro CoDi independiente por persona con progreso en vivo
          </p>
        </div>
      </div>

      <form onSubmit={handleCreateSplitOrder} noValidate className="space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="split-total" className="block text-xs font-medium text-slate-200 mb-1.5">
              Total de la cuenta (MXN)
            </label>
            <input
              id="split-total"
              type="text"
              inputMode="decimal"
              value={totalInput}
              onChange={(e) => {
                const raw = e.target.value.replace(/[^0-9.]/g, '');
                if (!/^\d*(\.\d{0,2})?$/.test(raw)) return;
                if (parseInputToCents(raw) > 100_000_000) return;
                setTotalInput(raw);
                setErrorMsg('');
                setIdempotencyKey(newIdempotencyKey());
              }}
              className="campo-entrada h-[52px] px-4 py-0 text-xl font-bold font-mono tabular-nums"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="split-concept" className="text-xs font-medium text-slate-200">
                Concepto de mesa o pedido
              </label>
              <span className="text-xs font-mono tabular-nums text-slate-400">
                {concept.length}/34
              </span>
            </div>
            <input
              id="split-concept"
              type="text"
              maxLength={34}
              value={concept}
              onChange={(e) => {
                setConcept(e.target.value.slice(0, 34));
                setIdempotencyKey(newIdempotencyKey());
              }}
              placeholder="Ej. Mesa 4"
              className="campo-entrada h-[52px] px-4 py-0"
            />
          </div>
        </div>

        {/* Selector de número de personas y modo */}
        <div className="rounded-2xl bg-noche-950/65 border border-white/10 p-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="block text-xs font-semibold text-slate-100">Número de personas</span>
            <span className="text-xs text-slate-400">De 2 hasta 12 cobros independientes</span>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Disminuir número de personas"
              disabled={splitCount <= 2}
              onClick={() => {
                setSplitCount((c) => Math.max(2, c - 1));
                setIdempotencyKey(newIdempotencyKey());
              }}
              className="size-10 rounded-xl bg-white/10 hover:bg-white/20 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center text-white touch-manipulation transition-[transform,background-color] duration-150 ease-out"
            >
              <Minus className="size-4" aria-hidden="true" />
            </button>
            <span
              aria-live="polite"
              className="w-8 text-center text-lg font-extrabold text-white font-mono tabular-nums"
            >
              {splitCount}
            </span>
            <button
              type="button"
              aria-label="Aumentar número de personas"
              disabled={splitCount >= 12}
              onClick={() => {
                setSplitCount((c) => Math.min(12, c + 1));
                setIdempotencyKey(newIdempotencyKey());
              }}
              className="size-10 rounded-xl bg-white/10 hover:bg-white/20 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center text-white touch-manipulation transition-[transform,background-color] duration-150 ease-out"
            >
              <Plus className="size-4" aria-hidden="true" />
            </button>
          </div>

          <div
            role="group"
            aria-label="Modo de división"
            className="flex rounded-xl bg-white/[0.06] p-1 border border-white/10"
          >
            <button
              type="button"
              aria-pressed={!customMode}
              onClick={() => {
                setCustomMode(false);
                setIdempotencyKey(newIdempotencyKey());
              }}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors duration-150 ${
                !customMode ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-300 hover:text-white'
              }`}
            >
              Partes iguales
            </button>
            <button
              type="button"
              aria-pressed={customMode}
              onClick={() => {
                setCustomMode(true);
                setIdempotencyKey(newIdempotencyKey());
              }}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors duration-150 ${
                customMode ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-300 hover:text-white'
              }`}
            >
              Personalizado
            </button>
          </div>
        </div>

        {/* Lista de partes */}
        <ul className="space-y-2.5" aria-label="Desglose por persona">
          {customParts.map((part, idx) => (
            <li
              key={idx}
              className="rounded-xl bg-white/[0.045] border border-white/10 p-3 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center"
            >
              <div className="sm:col-span-4">
                <input
                  type="text"
                  maxLength={30}
                  aria-label={`Nombre de la parte ${idx + 1}`}
                  value={part.label}
                  disabled={!customMode}
                  onChange={(e) => {
                    const next = [...customParts];
                    next[idx] = { ...next[idx], label: e.target.value };
                    setCustomParts(next);
                  }}
                  className="campo-entrada py-2 text-xs"
                />
              </div>

              <div className="sm:col-span-4">
                <input
                  type="text"
                  inputMode="decimal"
                  aria-label={`Monto para ${part.label} en pesos mexicanos`}
                  disabled={!customMode}
                  value={part.amountStr}
                  onChange={(e) => {
                    const raw = e.target.value.replace(/[^0-9.]/g, '');
                    if (!/^\d*(\.\d{0,2})?$/.test(raw)) return;
                    const next = [...customParts];
                    next[idx] = { ...next[idx], amountStr: raw };
                    setCustomParts(next);
                    setErrorMsg('');
                    setIdempotencyKey(newIdempotencyKey());
                  }}
                  className="campo-entrada py-2 text-xs font-mono tabular-nums font-bold text-sky-300"
                />
              </div>

              <div className="sm:col-span-4">
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  aria-label={`Celular CoDi Push opcional para ${part.label}`}
                  disabled={!customMode}
                  value={part.phone}
                  onChange={(e) => {
                    const next = [...customParts];
                    next[idx] = {
                      ...next[idx],
                      phone: e.target.value.replace(/\D/g, '').slice(0, 10)
                    };
                    setCustomParts(next);
                  }}
                  placeholder={customMode ? 'Celular Push (opc.)' : 'QR CoDi individual'}
                  className="campo-entrada py-2 text-xs font-mono tabular-nums text-slate-200"
                />
              </div>
            </li>
          ))}
        </ul>

        {customMode && (
          <div
            id="split-diff-status"
            role="status"
            aria-live="polite"
            className={`rounded-xl px-4 py-2.5 text-xs font-mono tabular-nums border ${
              diffCents === 0
                ? 'bg-sky-500/15 text-sky-200 border-sky-400/35'
                : 'bg-amber-500/15 text-amber-100 border-amber-400/35'
            }`}
          >
            {diffCents === 0
              ? `Suma exacta validada: ${formatCentsMXN(totalCents)} MXN`
              : diffCents > 0
              ? `Faltan por asignar: ${formatCentsMXN(diffCents)} MXN`
              : `Excedente asignado: ${formatCentsMXN(Math.abs(diffCents))} MXN`}
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl bg-rose-500/15 border border-rose-400/40 p-3.5 flex items-start gap-2.5 text-xs text-rose-100"
          >
            <AlertCircle className="size-4 text-rose-300 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={isSubmitDisabled}
          aria-busy={submitting}
          aria-describedby={customMode && diffCents !== 0 ? 'split-diff-status' : undefined}
          className="boton-primario w-full min-h-[54px] py-3.5 px-5 text-sm shadow-lg"
        >
          <span className="tabular-nums">
            {submitting
              ? `Creando ${splitCount} cobros CoDi en pey...`
              : `Generar ${splitCount} cobros por ${formatCentsMXN(totalCents)} MXN`}
          </span>
          <ArrowRight className="size-5 shrink-0" aria-hidden="true" />
        </button>
      </form>
    </div>
  );
}
