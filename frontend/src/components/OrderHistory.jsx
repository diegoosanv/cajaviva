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
  Receipt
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
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/35">
        <CheckCircle2 className="w-3 h-3" />
        Pagado
      </span>
    );
  }
  if (status === 'PARTIAL') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-sky-500/20 text-sky-300 border border-sky-400/35">
        <Clock className="w-3 h-3" />
        Parcial
      </span>
    );
  }
  if (status === 'EXPIRED') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-500/20 text-rose-300 border border-rose-400/35">
        <XCircle className="w-3 h-3" />
        Expirado
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/20 text-amber-300 border border-amber-400/35">
      <Clock className="w-3 h-3" />
      Pendiente
    </span>
  );
}

export default function OrderHistory({
  kpis,
  authSession,
  onRefreshKpis,
  onInspectOrder,
  onOpenVerify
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
      accent: 'text-emerald-400',
      icon: TrendingUp
    },
    {
      title: 'Comision ahorrada',
      value: formatCentsMXN(kpis?.commission_saved_cents || 0),
      note: '$0.00 de comision con CoDi',
      accent: 'text-sky-400',
      icon: ShieldCheck
    },
    {
      title: 'Ticket promedio',
      value: formatCentsMXN(avgTicketCents),
      note: paidCount > 0 ? 'Promedio del dia' : 'Sin ventas cerradas aun',
      accent: 'text-emerald-300',
      icon: Receipt
    },
    {
      title: 'Cobros en espera',
      value: String(kpis?.today_pending_count || 0),
      note: `${kpis?.today_expired_count || 0} expirados hoy`,
      accent: 'text-amber-400',
      icon: Clock
    }
  ];

  return (
    <div className="space-y-6">
      {/* Indicadores comerciales del dia */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.title} className="superficie-glass p-5 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-300">{card.title}</span>
                <div className="w-8 h-8 rounded-xl bg-white/[0.07] border border-white/10 flex items-center justify-center">
                  <Icon className={`w-4 h-4 ${card.accent}`} />
                </div>
              </div>
              <div>
                <div className="text-2xl font-extrabold text-white font-mono">{card.value}</div>
                <p className={`text-xs mt-1 font-medium ${card.accent}`}>{card.note}</p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Historial filtrable */}
      <div className="superficie-glass p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                  statusFilter === f.id
                    ? 'bg-blue-600 text-white shadow'
                    : 'bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 border border-white/10'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadOrders}
              className="boton-secundario px-3 py-2 text-xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Actualizar
            </button>

            {authSession?.authenticated && (
              <a
                href={api.getCsvExportUrl(statusFilter)}
                download="corte_cajaviva.csv"
                className="boton-primario px-3.5 py-2 text-xs"
              >
                <Download className="w-3.5 h-3.5" />
                Exportar corte CSV
              </a>
            )}
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-xl bg-rose-500/15 border border-rose-400/35 p-3 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}

        {!loading && orders.length === 0 ? (
          <div className="rounded-2xl bg-noche-950/50 border border-white/10 p-10 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-200">
              No hay movimientos en esta categoria
            </p>
            <p className="text-xs text-slate-400">
              Los cobros realizados desde Caja o Dividir cuenta apareceran aqui automaticamente.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {orders.map((ord) => {
              const createdDate = new Date(ord.created_at).toLocaleString('es-MX', {
                dateStyle: 'short',
                timeStyle: 'short'
              });
              const firstTracking = ord.payments?.find((p) => p.tracking_key)?.tracking_key;

              return (
                <div
                  key={ord.id}
                  className="rounded-2xl bg-noche-950/60 hover:bg-noche-950/85 border border-white/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={ord.status} />
                      <span className="text-xs font-mono font-bold text-white">{ord.folio}</span>
                      {ord.split_count > 1 && (
                        <span className="text-[11px] px-2 py-0.5 rounded-md bg-white/10 text-sky-300">
                          {ord.split_count} personas
                        </span>
                      )}
                      <span className="text-xs text-slate-400">{createdDate}</span>
                    </div>
                    <p className="text-sm font-medium text-slate-200 truncate">{ord.concept}</p>
                    {firstTracking && (
                      <p className="text-[11px] font-mono text-emerald-300/90">
                        Clave de rastreo SPEI: {firstTracking}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                    <div className="text-right font-mono">
                      <div className="text-base font-extrabold text-white">
                        {formatCentsMXN(ord.total_cents)}
                      </div>
                      {ord.split_count > 1 && ord.status !== 'PAID' && (
                        <div className="text-[11px] text-slate-400">
                          Abonado: {formatCentsMXN(ord.paid_cents || 0)}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onInspectOrder(ord)}
                        className="boton-secundario px-3 py-2 text-xs"
                      >
                        <QrCode className="w-3.5 h-3.5 text-sky-400" />
                        Ver
                      </button>

                      {ord.status === 'PAID' && (
                        <button
                          type="button"
                          onClick={() => onOpenVerify(ord.verify_path || `/verificar/${ord.folio}`)}
                          className="boton-secundario px-3 py-2 text-xs"
                        >
                          <ExternalLink className="w-3.5 h-3.5 text-emerald-400" />
                          Recibo
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
