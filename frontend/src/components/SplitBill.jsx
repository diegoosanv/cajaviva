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
  onPaymentConfirmedVoice,
  onOpenVerify,
  onRefreshKpis
}) {
  const [totalInput, setTotalInput] = useState('3.00');
  const [concept, setConcept] = useState('Cuenta dividida');
  const [splitCount, setSplitCount] = useState(3);
  const [customMode, setCustomMode] = useState(false);
  const [customParts, setCustomParts] = useState(() => computeEvenShares(300, 3));
  const [selectedPartIndex, setSelectedPartIndex] = useState(0);
  const [idempotencyKey, setIdempotencyKey] = useState(() => newIdempotencyKey());
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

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
      if (deltaCents > 0) {
        onPaymentConfirmedVoice?.(deltaCents);
      } else if (updatedOrder.status === 'PAID') {
        onPaymentConfirmedVoice?.(updatedOrder.total_cents);
      }
      onRefreshKpis?.();
    },
    [onPaymentConfirmedVoice, onRefreshKpis]
  );

  const { order, setOrder, applyOrderUpdate, connectionState, duplicateAlert } = useOrderSSE(
    activeSplitOrderId,
    {
      onPaymentConfirmed: handlePartConfirmed
    }
  );

  // Si la parte seleccionada acaba de pagarse, saltar automaticamente a la siguiente pendiente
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
          setErrorMsg('Cada persona debe pagar como minimo $0.01 MXN.');
          return;
        }
        if (part.phone && part.phone.length !== 10) {
          setErrorMsg(`El celular en ${part.label} debe tener 10 digitos o dejarse vacio.`);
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
    setIdempotencyKey(newIdempotencyKey());
  };

  if (activeSplitOrderId && order?.status === 'PAID') {
    return (
      <div className="max-w-2xl mx-auto">
        <PaymentSuccess
          order={order}
          duplicateAlert={duplicateAlert}
          onReplayVoice={(cents) => onPaymentConfirmedVoice?.(cents, true)}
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

    return (
      <div className="space-y-6 max-w-4xl mx-auto">
        {/* Barra de progreso global en tiempo real */}
        <div className="superficie-glass p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-white">{order.concept}</h2>
              <p className="text-xs text-slate-400 font-mono">
                Folio {order.folio} | {paidPartsCount} de {order.split_count} pagos acreditados
              </p>
            </div>
            <div className="text-right">
              <div className="text-xl font-extrabold text-emerald-400 font-mono">
                {formatCentsMXN(order.paid_cents || 0)}{' '}
                <span className="text-xs text-slate-400 font-normal">
                  de {formatCentsMXN(order.total_cents)}
                </span>
              </div>
              <span className="text-xs text-slate-300">{progressPct}% completado</span>
            </div>
          </div>

          <div className="w-full h-3.5 rounded-full bg-noche-950/90 border border-white/10 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-blue-500 to-emerald-400 transition-all duration-500"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          {/* Pestañas por persona */}
          <div className="flex flex-wrap gap-2 pt-1">
            {order.payments.map((part, idx) => {
              const isSelected = idx === selectedPartIndex;
              const isPaid = part.status === 'PAID';
              return (
                <button
                  key={part.id}
                  type="button"
                  onClick={() => setSelectedPartIndex(idx)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold border transition-all ${
                    isSelected
                      ? 'bg-white text-noche-900 border-white shadow-md'
                      : isPaid
                      ? 'bg-emerald-500/15 text-emerald-200 border-emerald-400/35'
                      : 'bg-white/[0.06] text-slate-200 border-white/10 hover:bg-white/[0.12]'
                  }`}
                >
                  {isPaid ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  ) : (
                    <Clock className="w-4 h-4 text-amber-400 shrink-0" />
                  )}
                  <span>{part.label}</span>
                  <span className="font-mono">{formatCentsMXN(part.amount_cents)}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Detalle de la pestaña activa */}
        {activePayment.status === 'PAID' ? (
          <div className="superficie-glass p-6 border-emerald-400/40 bg-emerald-950/35 space-y-3 max-w-xl mx-auto">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="w-7 h-7 text-emerald-400 shrink-0" />
              <div>
                <h3 className="text-base font-bold text-white">
                  {activePayment.label} ya liquido su parte
                </h3>
                <p className="text-xs text-emerald-200 font-mono">
                  Monto: {formatCentsMXN(activePayment.amount_cents)} MXN
                </p>
              </div>
            </div>
            <div className="text-xs font-mono text-slate-300 space-y-1 pt-2 border-t border-white/10">
              {activePayment.tracking_key && (
                <div>Clave Rastreo SPEI: {activePayment.tracking_key}</div>
              )}
              {activePayment.external_folio && (
                <div>ID Transaccion pey: {activePayment.external_folio}</div>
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
    );
  }

  return (
    <div className="max-w-3xl mx-auto superficie-glass p-5 sm:p-7 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-blue-500/20 border border-blue-400/35 flex items-center justify-center">
            <Users className="w-5 h-5 text-sky-400" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-white">Cobro Dividido (Split-Bill)</h2>
            <p className="text-xs text-slate-400">
              Genera multiples cobros CoDi reales en pey con seguimiento grupal en vivo
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setTotalInput('0.03');
              setSplitCount(3);
              setCustomMode(false);
              setIdempotencyKey(newIdempotencyKey());
            }}
            className="px-3 py-1.5 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-xs font-semibold hover:bg-emerald-500/30 transition-colors"
          >
            Prueba: $0.03 entre 3
          </button>
          <button
            type="button"
            onClick={() => {
              setTotalInput('3.00');
              setSplitCount(3);
              setCustomMode(false);
              setIdempotencyKey(newIdempotencyKey());
            }}
            className="px-3 py-1.5 rounded-xl bg-white/[0.07] border border-white/15 text-slate-200 text-xs font-semibold hover:bg-white/[0.14] transition-colors"
          >
            $3.00 entre 3
          </button>
        </div>
      </div>

      <form onSubmit={handleCreateSplitOrder} className="space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="split-total" className="block text-xs font-medium text-slate-300 mb-1.5">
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
                setIdempotencyKey(newIdempotencyKey());
              }}
              className="w-full rounded-xl bg-noche-950/80 border border-white/15 px-4 py-3 text-xl font-bold text-white font-mono focus:outline-none focus:border-sky-400"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="split-concept" className="text-xs font-medium text-slate-300">
                Concepto de mesa o pedido
              </label>
              <span className="text-[11px] font-mono text-slate-400">{concept.length}/34</span>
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
              className="w-full rounded-xl bg-noche-950/80 border border-white/15 px-4 py-3 text-sm text-white focus:outline-none focus:border-sky-400"
            />
          </div>
        </div>

        {/* Selector de numero de personas y modo */}
        <div className="rounded-2xl bg-noche-950/60 border border-white/10 p-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="block text-xs font-semibold text-slate-200">Numero de personas</span>
            <span className="text-[11px] text-slate-400">De 2 hasta 12 cobros independientes</span>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setSplitCount((c) => Math.max(2, c - 1));
                setIdempotencyKey(newIdempotencyKey());
              }}
              className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-white"
            >
              <Minus className="w-4 h-4" />
            </button>
            <span className="w-8 text-center text-lg font-extrabold text-white font-mono">
              {splitCount}
            </span>
            <button
              type="button"
              onClick={() => {
                setSplitCount((c) => Math.min(12, c + 1));
                setIdempotencyKey(newIdempotencyKey());
              }}
              className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-white"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <div className="flex rounded-xl bg-white/[0.06] p-1 border border-white/10">
            <button
              type="button"
              onClick={() => {
                setCustomMode(false);
                setIdempotencyKey(newIdempotencyKey());
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                !customMode ? 'bg-blue-600 text-white' : 'text-slate-300'
              }`}
            >
              Partes iguales
            </button>
            <button
              type="button"
              onClick={() => {
                setCustomMode(true);
                setIdempotencyKey(newIdempotencyKey());
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                customMode ? 'bg-blue-600 text-white' : 'text-slate-300'
              }`}
            >
              Personalizado
            </button>
          </div>
        </div>

        {/* Lista de partes */}
        <div className="space-y-2.5">
          {customParts.map((part, idx) => (
            <div
              key={idx}
              className="rounded-xl bg-white/[0.05] border border-white/10 p-3 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center"
            >
              <div className="sm:col-span-4">
                <input
                  type="text"
                  maxLength={30}
                  value={part.label}
                  disabled={!customMode}
                  onChange={(e) => {
                    const next = [...customParts];
                    next[idx] = { ...next[idx], label: e.target.value };
                    setCustomParts(next);
                  }}
                  className="w-full rounded-lg bg-noche-950/60 border border-white/10 px-3 py-2 text-xs text-white disabled:opacity-75"
                />
              </div>

              <div className="sm:col-span-4">
                <input
                  type="text"
                  inputMode="decimal"
                  disabled={!customMode}
                  value={part.amountStr}
                  onChange={(e) => {
                    const raw = e.target.value.replace(/[^0-9.]/g, '');
                    if (!/^\d*(\.\d{0,2})?$/.test(raw)) return;
                    const next = [...customParts];
                    next[idx] = { ...next[idx], amountStr: raw };
                    setCustomParts(next);
                    setIdempotencyKey(newIdempotencyKey());
                  }}
                  className="w-full rounded-lg bg-noche-950/60 border border-white/10 px-3 py-2 text-xs font-mono font-bold text-emerald-300 disabled:opacity-85"
                />
              </div>

              <div className="sm:col-span-4">
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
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
                  className="w-full rounded-lg bg-noche-950/60 border border-white/10 px-3 py-2 text-xs font-mono text-slate-200 placeholder:text-slate-500 disabled:opacity-60"
                />
              </div>
            </div>
          ))}
        </div>

        {customMode && (
          <div
            className={`rounded-xl px-4 py-2.5 text-xs font-mono border ${
              diffCents === 0
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
                : 'bg-amber-500/15 text-amber-200 border-amber-400/30'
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
          <div className="rounded-xl bg-rose-500/15 border border-rose-400/35 p-3.5 flex items-start gap-2.5 text-xs text-rose-200">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={submitting || (customMode && diffCents !== 0)}
          className="boton-primario w-full py-4 text-sm shadow-lg"
        >
          <span>
            {submitting
              ? `Creando ${splitCount} cobros CoDi en pey...`
              : `Generar ${splitCount} cobros por ${formatCentsMXN(totalCents)} MXN`}
          </span>
          <ArrowRight className="w-5 h-5" />
        </button>
      </form>
    </div>
  );
}
