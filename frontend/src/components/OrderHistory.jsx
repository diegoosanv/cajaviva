import React, { useCallback, useEffect, useState } from 'react';
import {
  TrendingUp,
  ShieldCheck,
  Clock,
  Download,
  RefreshCw,
  ExternalLink,
  QrCode,
  CheckCircle2,
  XCircle,
  Receipt,
  Calculator
} from 'lucide-react';
import { api } from '../api/client';
import { formatCentsMXN } from '../utils/money';

const FILTERS = [
  { id: 'TODOS', label: 'Todos' },
  { id: 'PENDING', label: 'Pendientes' },
  { id: 'PAID', label: 'Pagados' },
  { id: 'EXPIRED', label: 'Expirados' }
];

function StatusBadge({ status }) {
  if (status === 'PAID') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/20 text-emerald-200 border border-emerald-400/35">
        <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
        Pagado
      </span>
    );
  }
  if (status === 'PARTIAL') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-sky-500/20 text-sky-200 border border-sky-400/35">
        <Clock className="size-3.5 shrink-0" aria-hidden="true" />
        Parcial
      </span>
    );
  }
  if (status === 'EXPIRED') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-500/20 text-rose-200 border border-rose-400/35">
        <XCircle className="size-3.5 shrink-0" aria-hidden="true" />
        Expirado
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-500/20 text-amber-200 border border-amber-400/35">
      <Clock className="size-3.5 shrink-0" aria-hidden="true" />
      Pendiente
    </span>
  );
}

function OrdersSkeleton() {
  return (
    <div className="space-y-2.5" aria-label="Cargando movimientos">
      {[0, 1, 2, 3].map((idx) => (
        <div
          key={idx}
          className="rounded-2xl bg-noche-950/60 border border-white/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="space-y-2 flex-1">
            <div className="flex items-center gap-2">
              <div className="esqueleto h-5 w-20 rounded-full" />
              <div className="esqueleto h-4 w-24" />
              <div className="esqueleto h-4 w-28" />
            </div>
            <div className="esqueleto h-4 w-48 max-w-full" />
          </div>
          <div className="flex items-center gap-2">
            <div className="esqueleto h-6 w-24" />
            <div className="esqueleto h-9 w-16" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function OrderHistory({
  kpis,
  authSession,
  onRefreshKpis,
  onInspectOrder,
  onOpenVerify,
  onGoToPOS
}) {
  const [statusFilter, setStatusFilter] = useState('TODOS');
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const list = await api.listOrders(statusFilter, 60);
      setOrders(list || []);
      onRefreshKpis?.();
    } catch (err) {
      setErrorMsg(err.message || 'No se pudo cargar el historial.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, onRefreshKpis]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  const paidCount = kpis?.today_paid_count || 0;
  const paidCents = kpis?.today_paid_cents || 0;
  const avgTicketCents = paidCount > 0 ? Math.trunc(paidCents / paidCount) : 0;

  const kpiCards = [
    {
      title: 'Cobrado hoy',
      value: formatCentsMXN(paidCents),
      note: `${paidCount} ${paidCount === 1 ? 'venta liquidada' : 'ventas liquidadas'}`,
      badge: 'Liquidado',
      badgeClass: 'bg-emerald-500/15 text-emerald-200 border-emerald-400/30',
      accent: 'text-emerald-400',
      icon: TrendingUp
    },
    {
      title: 'Comisión ahorrada',
      value: formatCentsMXN(kpis?.commission_saved_cents || 0),
      note: '$0.00 de comisión con CoDi',
      badge: '0% tarifa',
      badgeClass: 'bg-sky-500/15 text-sky-200 border-sky-400/30',
      accent: 'text-sky-400',
      icon: ShieldCheck
    },
    {
      title: 'Ticket promedio',
      value: formatCentsMXN(avgTicketCents),
      note: paidCount > 0 ? 'Promedio del día' : 'Sin ventas cerradas aún',
      badge: 'Turno',
      badgeClass: 'bg-white/10 text-slate-200 border-white/15',
      accent: 'text-emerald-300',
      icon: Receipt
    },
    {
      title: 'Cobros en espera',
      value: String(kpis?.today_pending_count || 0),
      note: `${kpis?.today_expired_count || 0} expirados hoy`,
      badge: 'Activos',
      badgeClass: 'bg-amber-500/15 text-amber-200 border-amber-400/30',
      accent: 'text-amber-400',
      icon: Clock
    }
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white leading-tight">Movimientos</h1>
          <p className="text-xs sm:text-sm text-slate-300 mt-0.5">
            Resumen operativo del turno y verificación de cobros CoDi
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadOrders}
            disabled={loading}
            aria-busy={loading}
            className="boton-secundario min-h-[40px] px-3.5 py-2 text-xs"
          >
            <RefreshCw
              className={`size-3.5 shrink-0 ${loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Actualizar
          </button>

          {authSession?.authenticated && (
            <a
              href={api.getCsvExportUrl(statusFilter)}
              download="corte_cajaviva.csv"
              className="boton-primario min-h-[40px] px-3.5 py-2 text-xs"
            >
              <Download className="size-3.5 shrink-0" aria-hidden="true" />
              Exportar corte CSV
            </a>
          )}
        </div>
      </div>

      {/* Tarjetas KPI inspiradas en Glassy Dashboard V24 */}
      <section aria-label="Indicadores comerciales del día">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {kpiCards.map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.title}
                className="superficie-glass p-5 flex flex-col justify-between gap-4 sm:hover:-translate-y-0.5 transition-transform duration-150 ease-out"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="size-9 rounded-xl bg-white/[0.08] border border-white/10 flex items-center justify-center shrink-0">
                    <Icon className={`size-4 ${card.accent}`} aria-hidden="true" />
                  </div>
                  <span
                    className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${card.badgeClass}`}
                  >
                    {card.badge}
                  </span>
                </div>
                <div>
                  <p className="text-xs font-medium text-slate-300">{card.title}</p>
                  <div className="text-2xl font-extrabold text-white font-mono tabular-nums mt-1">
                    {card.value}
                  </div>
                  <p className="text-xs mt-1.5 text-slate-300 tabular-nums">{card.note}</p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Historial filtrable */}
      <section
        aria-labelledby="history-list-title"
        aria-busy={loading}
        className="superficie-glass p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="history-list-title" className="text-sm font-bold text-white">
            Historial de cobros
          </h2>

          <div
            role="group"
            aria-label="Filtrar movimientos por estado"
            className="flex flex-wrap gap-2"
          >
            {FILTERS.map((f) => {
              const isSelected = statusFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setStatusFilter(f.id)}
                  className={`min-h-[38px] px-3.5 py-2 rounded-xl text-xs font-semibold touch-manipulation transition-[transform,background-color,border-color,color] duration-150 ease-out active:scale-[0.97] ${
                    isSelected
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 border border-white/10'
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl bg-rose-500/15 border border-rose-400/40 p-3.5 text-xs text-rose-100"
          >
            {errorMsg}
          </div>
        )}

        {loading && orders.length === 0 ? (
          <OrdersSkeleton />
        ) : !loading && orders.length === 0 ? (
          <div className="rounded-2xl bg-noche-950/55 border border-white/10 p-8 sm:p-10 text-center space-y-3">
            <p className="text-sm font-semibold text-white">
              No hay movimientos en esta categoría
            </p>
            <p className="text-xs text-slate-300 max-w-md mx-auto">
              {statusFilter !== 'TODOS'
                ? 'Prueba cambiando el filtro para consultar el resto de las ventas del día.'
                : 'Los cobros realizados desde Caja o Dividir cuenta aparecerán aquí automáticamente.'}
            </p>
            <div className="pt-1">
              {statusFilter !== 'TODOS' ? (
                <button
                  type="button"
                  onClick={() => setStatusFilter('TODOS')}
                  className="boton-secundario min-h-[40px] px-4 py-2 text-xs"
                >
                  Ver todos los movimientos
                </button>
              ) : (
                onGoToPOS && (
                  <button
                    type="button"
                    onClick={onGoToPOS}
                    className="boton-primario min-h-[40px] px-4 py-2 text-xs"
                  >
                    <Calculator className="size-3.5" aria-hidden="true" />
                    Ir a cobrar
                  </button>
                )
              )}
            </div>
          </div>
        ) : (
          <ul className="space-y-2.5">
            {orders.map((ord) => {
              const createdDate = new Date(ord.created_at).toLocaleString('es-MX', {
                dateStyle: 'short',
                timeStyle: 'short'
              });
              const firstTracking = ord.payments?.find((p) => p.tracking_key)?.tracking_key;

              return (
                <li
                  key={ord.id}
                  className="rounded-2xl bg-noche-950/65 hover:bg-noche-950/90 border border-white/10 hover:border-white/20 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-[background-color,border-color] duration-150"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={ord.status} />
                      <span className="text-xs font-mono tabular-nums font-bold text-white">
                        {ord.folio}
                      </span>
                      {ord.split_count > 1 && (
                        <span className="text-xs px-2 py-0.5 rounded-md bg-white/10 text-sky-200 tabular-nums">
                          {ord.split_count} personas
                        </span>
                      )}
                      <span className="text-xs text-slate-400 tabular-nums">{createdDate}</span>
                    </div>
                    <p className="text-sm font-medium text-slate-100 truncate">{ord.concept}</p>
                    {firstTracking && (
                      <p className="text-xs font-mono tabular-nums text-emerald-300 truncate">
                        Clave de rastreo SPEI: {firstTracking}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                    <div className="text-right font-mono tabular-nums">
                      <div className="text-base font-extrabold text-white">
                        {formatCentsMXN(ord.total_cents)}
                      </div>
                      {ord.split_count > 1 && ord.status !== 'PAID' && (
                        <div className="text-xs text-slate-300">
                          Abonado: {formatCentsMXN(ord.paid_cents || 0)}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onInspectOrder(ord)}
                        className="boton-secundario min-h-[40px] px-3.5 py-2 text-xs"
                      >
                        <QrCode className="size-3.5 text-sky-400 shrink-0" aria-hidden="true" />
                        Ver
                      </button>

                      {ord.status === 'PAID' && (
                        <button
                          type="button"
                          onClick={() => onOpenVerify(ord.verify_path || `/verificar/${ord.folio}`)}
                          className="boton-secundario min-h-[40px] px-3.5 py-2 text-xs"
                        >
                          <ExternalLink
                            className="size-3.5 text-emerald-400 shrink-0"
                            aria-hidden="true"
                          />
                          Recibo
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
