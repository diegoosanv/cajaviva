import React, { useEffect, useState } from 'react';
import {
  Activity,
  Lock,
  ShieldCheck,
  ShieldAlert,
  ChevronDown,
  RefreshCw,
  Radio,
  AlertTriangle
} from 'lucide-react';
import { api, buildApiUrl } from '../api/client';

function WebhookSkeleton() {
  return (
    <div className="space-y-3" aria-label="Cargando eventos de webhook">
      {[0, 1, 2].map((idx) => (
        <div
          key={idx}
          className="rounded-2xl bg-noche-950/65 border border-white/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5">
            <div className="esqueleto h-6 w-28 rounded-full" />
            <div className="esqueleto h-4 w-36" />
          </div>
          <div className="flex items-center gap-2">
            <div className="esqueleto h-5 w-16" />
            <div className="esqueleto h-5 w-14" />
            <div className="esqueleto h-4 w-24" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function WebhookMonitor({ authSession, onRequireAdmin }) {
  const [logs, setLogs] = useState([]);
  const [expandedIds, setExpandedIds] = useState({});
  const [streamStatus, setStreamStatus] = useState('conectando');
  const [loading, setLoading] = useState(true);

  const isAuthenticated = Boolean(authSession?.authenticated);

  const fetchInitialLogs = async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    try {
      const data = await api.getWebhookLogs(60);
      setLogs(data || []);
    } catch {
      // Mantiene vista limpia si aún no hay registros
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isAuthenticated) {
      setLoading(false);
      return undefined;
    }

    fetchInitialLogs();

    let cancelled = false;
    let es = null;
    let retryTimer = null;

    const connect = () => {
      if (cancelled) return;
      setStreamStatus('conectando');
      es = new EventSource(buildApiUrl('/api/webhooks/stream'), { withCredentials: true });

      es.onopen = () => {
        if (!cancelled) setStreamStatus('conectado');
      };

      es.addEventListener('monitor_connected', () => {
        if (!cancelled) setStreamStatus('conectado');
      });

      es.addEventListener('webhook_received', (ev) => {
        try {
          const entry = JSON.parse(ev.data);
          setLogs((prev) => {
            const filtered = prev.filter((item) => item.id !== entry.id);
            return [entry, ...filtered].slice(0, 80);
          });
        } catch {
          // Ignorar paquete aislado
        }
      });

      es.onerror = () => {
        if (cancelled) return;
        setStreamStatus('reconectando');
        es.close();
        clearTimeout(retryTimer);
        retryTimer = setTimeout(connect, 3500);
      };
    };

    connect();

    return () => {
      cancelled = true;
      clearTimeout(retryTimer);
      if (es) es.close();
    };
  }, [isAuthenticated]);

  const toggleExpand = (id) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  if (!isAuthenticated) {
    return (
      <section className="max-w-lg mx-auto superficie-glass p-7 text-center space-y-4">
        <div className="size-12 rounded-2xl bg-blue-500/20 border border-blue-400/35 flex items-center justify-center mx-auto">
          <Lock className="size-6 text-sky-400" aria-hidden="true" />
        </div>
        <h2 className="text-lg font-bold text-white">Monitor protegido para administración</h2>
        <p className="text-xs text-slate-300 leading-relaxed">
          Por seguridad, la bitácora técnica de webhooks recibidos en el servidor exige una sesión activa de administrador.
        </p>
        {onRequireAdmin && (
          <button
            type="button"
            onClick={onRequireAdmin}
            className="boton-primario min-h-[42px] px-5 py-2.5 text-xs"
          >
            Iniciar sesión de administrador
          </button>
        )}
      </section>
    );
  }

  return (
    <div className="space-y-5 max-w-5xl mx-auto">
      <section className="superficie-glass p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="size-11 rounded-2xl bg-sky-500/15 border border-sky-400/35 flex items-center justify-center shrink-0">
            <Activity className="size-6 text-sky-400" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-white">Eventos de pago en vivo</h2>
            <p className="text-xs text-slate-300 leading-relaxed max-w-2xl mt-0.5">
              Notificaciones recibidas en{' '}
              <code className="text-sky-300 font-mono">POST /webhooks/pey</code> validadas con{' '}
              <code className="text-sky-300 font-mono">Standard Webhooks</code>; las cuentas CLABE y celulares se enmascaran automáticamente.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-center shrink-0">
          <span
            role="status"
            aria-live="polite"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border ${
              streamStatus === 'conectado'
                ? 'bg-emerald-500/15 text-emerald-200 border-emerald-400/35'
                : 'bg-amber-500/15 text-amber-200 border-amber-400/35'
            }`}
          >
            <span
              aria-hidden="true"
              className={`size-2 rounded-full ${
                streamStatus === 'conectado'
                  ? 'bg-emerald-400 anim-pulso-vivo'
                  : 'bg-amber-400'
              }`}
            />
            <Radio className="size-3.5 hidden sm:inline" aria-hidden="true" />
            {streamStatus === 'conectado' ? 'Escuchando en vivo' : 'Reconectando'}
          </span>

          <button
            type="button"
            onClick={fetchInitialLogs}
            disabled={loading}
            aria-busy={loading}
            className="boton-secundario min-h-[38px] px-3 py-1.5 text-xs"
          >
            <RefreshCw
              className={`size-3.5 shrink-0 ${loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Recargar
          </button>
        </div>
      </section>

      <section
        aria-label="Lista de webhooks recibidos"
        aria-busy={loading}
        className="superficie-glass p-5 sm:p-6 space-y-3"
      >
        {loading && logs.length === 0 ? (
          <WebhookSkeleton />
        ) : !loading && logs.length === 0 ? (
          <div className="rounded-2xl bg-noche-950/55 border border-white/10 p-8 sm:p-10 text-center space-y-3">
            <p className="text-sm font-semibold text-white">
              Sin eventos de webhook recibidos todavía
            </p>
            <p className="text-xs text-slate-300 max-w-md mx-auto">
              En cuanto se pague un QR o notificación CoDi real generada con el API de pey, el evento firmado aparecerá aquí automáticamente sin recargar la página.
            </p>
            <div className="pt-1">
              <button
                type="button"
                onClick={fetchInitialLogs}
                className="boton-secundario min-h-[40px] px-4 py-2 text-xs"
              >
                <RefreshCw className="size-3.5" aria-hidden="true" />
                Comprobar eventos
              </button>
            </div>
          </div>
        ) : (
          <ul className="space-y-3">
            {logs.map((entry) => {
              const isExpanded = Boolean(expandedIds[entry.id]);
              const detailId = `webhook-detail-${entry.id}`;
              const timestamp = new Date(entry.received_at).toLocaleString('es-MX', {
                dateStyle: 'short',
                timeStyle: 'medium'
              });

              return (
                <li
                  key={entry.id}
                  className="rounded-2xl bg-noche-950/70 border border-white/10 overflow-hidden"
                >
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    aria-controls={detailId}
                    onClick={() => toggleExpand(entry.id)}
                    className="w-full p-4 text-left flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-white/[0.04] transition-colors duration-150"
                  >
                    <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                      {entry.signature_valid ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/20 text-emerald-200 border border-emerald-400/35">
                          <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
                          Firma verificada
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-500/20 text-rose-200 border border-rose-400/35">
                          <ShieldAlert className="size-3.5 shrink-0" aria-hidden="true" />
                          Firma rechazada
                        </span>
                      )}

                      {entry.is_duplicate_payment && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-500/20 text-amber-200 border border-amber-400/40">
                          <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                          Pago duplicado sobre QR
                        </span>
                      )}

                      <span className="text-xs font-mono font-bold text-sky-300">
                        {entry.event_type}
                      </span>

                      {entry.pey_charge_id && (
                        <span className="text-xs font-mono tabular-nums text-slate-300">
                          IDC: {entry.pey_charge_id}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-2.5 text-xs font-mono tabular-nums text-slate-300 shrink-0">
                      <span className="px-2 py-0.5 rounded bg-white/[0.08] text-slate-100">
                        HTTP {entry.http_status_returned}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-white/[0.08] text-emerald-300">
                        {entry.processing_ms} ms
                      </span>
                      <span className="text-slate-400">{timestamp}</span>
                      <ChevronDown
                        aria-hidden="true"
                        className={`size-4 text-slate-300 transition-transform duration-150 ease-out ${
                          isExpanded ? 'rotate-180' : ''
                        }`}
                      />
                    </div>
                  </button>

                  {isExpanded && (
                    <div
                      id={detailId}
                      className="border-t border-white/10 p-4 bg-black/35 space-y-2.5 anim-entrada"
                    >
                      <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs font-mono tabular-nums text-slate-300">
                        {entry.event_id && <span>webhook-id: {entry.event_id}</span>}
                        {entry.transaction_id && <span>transactionId: {entry.transaction_id}</span>}
                      </div>
                      <pre className="text-xs font-mono text-emerald-200 overflow-x-auto p-3.5 rounded-xl bg-noche-950/90 border border-white/10">
                        {entry.payload_json}
                      </pre>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
