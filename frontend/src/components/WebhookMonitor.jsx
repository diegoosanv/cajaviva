import React, { useEffect, useState } from 'react';
import {
  Activity,
  Lock,
  ShieldCheck,
  ShieldAlert,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Radio,
  AlertTriangle
} from 'lucide-react';
import { api, buildApiUrl } from '../api/client';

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
      // Mantiene vista limpia si aun no hay registros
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
      <div className="max-w-lg mx-auto superficie-glass p-7 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-blue-500/20 border border-blue-400/35 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6 text-sky-400" />
        </div>
        <h2 className="text-lg font-bold text-white">Monitor Protegido para Administracion</h2>
        <p className="text-xs text-slate-300 leading-relaxed">
          Por seguridad, la bitacora tecnica de webhooks recibidos en el servidor exige una sesion activa de administrador.
        </p>
        <button type="button" onClick={onRequireAdmin} className="boton-primario px-5 py-2.5 text-xs">
          Iniciar sesion de administrador
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="superficie-glass p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-sky-500/15 border border-sky-400/35 flex items-center justify-center shrink-0">
            <Activity className="w-6 h-6 text-sky-400" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-white">Monitor de Webhooks en Vivo</h2>
            <p className="text-xs text-slate-300 leading-relaxed max-w-2xl">
              Auditoria tecnica en tiempo real para jueces. Cada peticion recibida en{' '}
              <code className="text-sky-300 font-mono">POST /webhooks/pey</code> se valida con{' '}
              <code className="text-sky-300 font-mono">Standard Webhooks</code>; las cuentas CLABE y celulares se enmascaran antes de almacenarse.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-center shrink-0">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border ${
              streamStatus === 'conectado'
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35'
                : 'bg-amber-500/15 text-amber-300 border-amber-400/35'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            {streamStatus === 'conectado' ? 'Escuchando en vivo' : 'Reconectando'}
          </span>

          <button
            type="button"
            onClick={fetchInitialLogs}
            className="boton-secundario px-3 py-1.5 text-xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Recargar
          </button>
        </div>
      </div>

      <div className="superficie-glass p-5 sm:p-6 space-y-3">
        {!loading && logs.length === 0 ? (
          <div className="rounded-2xl bg-noche-950/55 border border-white/10 p-10 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-200">
              Sin eventos de webhook recibidos todavia
            </p>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              En cuanto se pague un QR o notificacion CoDi real generada con el API de pey, el evento firmado aparecera aqui automaticamente sin recargar la pagina.
            </p>
          </div>
        ) : (
          logs.map((entry) => {
            const isExpanded = Boolean(expandedIds[entry.id]);
            const timestamp = new Date(entry.received_at).toLocaleString('es-MX', {
              dateStyle: 'short',
              timeStyle: 'medium'
            });

            return (
              <div
                key={entry.id}
                className="rounded-2xl bg-noche-950/70 border border-white/10 overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => toggleExpand(entry.id)}
                  className="w-full p-4 text-left flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-white/[0.03] transition-colors"
                >
                  <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                    {entry.signature_valid ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/35">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Firma verificada
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-500/20 text-rose-300 border border-rose-400/35">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        Firma rechazada
                      </span>
                    )}

                    {entry.is_duplicate_payment && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/20 text-amber-200 border border-amber-400/40">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Pago duplicado sobre QR
                      </span>
                    )}

                    <span className="text-xs font-mono font-bold text-sky-300">
                      {entry.event_type}
                    </span>

                    {entry.pey_charge_id && (
                      <span className="text-xs font-mono text-slate-400">
                        IDC: {entry.pey_charge_id}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 text-xs font-mono text-slate-400 shrink-0">
                    <span className="px-2 py-0.5 rounded bg-white/[0.06] text-slate-200">
                      HTTP {entry.http_status_returned}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-white/[0.06] text-emerald-300">
                      {entry.processing_ms} ms
                    </span>
                    <span>{timestamp}</span>
                    {isExpanded ? (
                      <ChevronUp className="w-4 h-4 text-slate-300" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-300" />
                    )}
                  </div>
                </button>

                {isExpanded && (
                  <div className="border-t border-white/10 p-4 bg-black/35 space-y-2">
                    <div className="flex flex-wrap gap-x-6 gap-y-1 text-[11px] font-mono text-slate-400">
                      {entry.event_id && <span>webhook-id: {entry.event_id}</span>}
                      {entry.transaction_id && <span>transactionId: {entry.transaction_id}</span>}
                    </div>
                    <pre className="text-xs font-mono text-emerald-200/95 overflow-x-auto p-3 rounded-xl bg-noche-950/90 border border-white/10">
                      {entry.payload_json}
                    </pre>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
