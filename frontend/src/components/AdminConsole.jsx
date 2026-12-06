import React, { useCallback, useEffect, useState } from 'react';
import {
  Lock,
  LogOut,
  KeyRound,
  ShieldAlert,
  ShieldCheck,
  RefreshCw,
  AlertCircle,
  Eye,
  EyeOff,
  ArrowLeft,
  Download,
  Activity
} from 'lucide-react';
import { api } from '../api/client';
import WebhookMonitor from './WebhookMonitor';

const ADMIN_TABS = [
  { id: 'webhooks', label: 'Eventos de pago', icon: Activity },
  { id: 'corte', label: 'Corte CSV', icon: Download },
  { id: 'seguridad', label: 'Acceso y bitacora', icon: ShieldAlert }
];

export default function AdminConsole({ authSession, onAuthChanged, onBackToPOS }) {
  const [activeTab, setActiveTab] = useState('webhooks');
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [showLoginPw, setShowLoginPw] = useState(false);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState('');

  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [showChangePw, setShowChangePw] = useState(false);
  const [pwLoading, setPwLoading] = useState(false);
  const [pwFeedback, setPwFeedback] = useState('');
  const [pwError, setPwError] = useState('');

  const [events, setEvents] = useState([]);
  const [eventsLoading, setEventsLoading] = useState(false);

  const isAuthenticated = Boolean(authSession?.authenticated);

  const loadEvents = useCallback(async () => {
    if (!isAuthenticated) return;
    setEventsLoading(true);
    try {
      const list = await api.getSecurityEvents(80);
      setEvents(list || []);
    } catch {
      // Mantiene lista actual si expira sesion
    } finally {
      setEventsLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated && activeTab === 'seguridad') {
      loadEvents();
    }
  }, [isAuthenticated, activeTab, loadEvents]);

  const handleLogin = async (ev) => {
    ev.preventDefault();
    setLoginError('');
    setLoginLoading(true);
    try {
      const nextSession = await api.login(username.trim(), password);
      setPassword('');
      onAuthChanged?.(nextSession);
    } catch (err) {
      setLoginError(err.message || 'No fue posible iniciar sesion.');
    } finally {
      setLoginLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await api.logout();
      const refreshed = await api.getSession();
      onAuthChanged?.(refreshed);
      setEvents([]);
    } catch {
      // Sin accion adicional
    }
  };

  const handleChangePassword = async (ev) => {
    ev.preventDefault();
    setPwError('');
    setPwFeedback('');
    if (newPw.length < 10) {
      setPwError('La nueva contrasena debe tener al menos 10 caracteres.');
      return;
    }
    setPwLoading(true);
    try {
      await api.changePassword(currentPw, newPw);
      setCurrentPw('');
      setNewPw('');
      setPwFeedback('Contrasena actualizada correctamente y sesiones previas cerradas.');
      loadEvents();
    } catch (err) {
      setPwError(err.message || 'No se pudo actualizar la contrasena.');
    } finally {
      setPwLoading(false);
    }
  };

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen px-4 py-10 flex flex-col items-center justify-center">
        <div className="w-full max-w-md space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center">
                <ShieldCheck className="w-5 h-5 text-emerald-400" />
              </div>
              <span className="text-sm font-bold text-white">CajaViva | Administracion</span>
            </div>
            <button
              type="button"
              onClick={onBackToPOS}
              className="boton-secundario px-3 py-1.5 text-xs"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Volver a Caja
            </button>
          </div>

          <div className="superficie-glass p-6 sm:p-7 space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-blue-500/20 border border-blue-400/35 flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5 text-sky-400" />
              </div>
              <div>
                <h1 className="text-lg font-bold text-white">Panel privado del negocio</h1>
                <p className="text-xs text-slate-400">
                  Inicia sesion para consultar webhooks, cortes CSV y bitacora
                </p>
              </div>
            </div>

            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label htmlFor="admin-user" className="block text-xs font-medium text-slate-300 mb-1">
                  Usuario
                </label>
                <input
                  id="admin-user"
                  type="text"
                  autoComplete="username"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full rounded-xl bg-noche-950/80 border border-white/15 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-sky-400"
                />
              </div>

              <div>
                <label htmlFor="admin-pass" className="block text-xs font-medium text-slate-300 mb-1">
                  Contrasena
                </label>
                <div className="relative">
                  <input
                    id="admin-pass"
                    type={showLoginPw ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-xl bg-noche-950/80 border border-white/15 pl-3.5 pr-11 py-2.5 text-sm text-white focus:outline-none focus:border-sky-400"
                  />
                  <button
                    type="button"
                    onClick={() => setShowLoginPw((v) => !v)}
                    aria-label={showLoginPw ? 'Ocultar contrasena' : 'Mostrar contrasena'}
                    className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-400 hover:text-white"
                  >
                    {showLoginPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {loginError && (
                <div className="rounded-xl bg-rose-500/15 border border-rose-400/35 p-3 text-xs text-rose-200 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>{loginError}</span>
                </div>
              )}

              <button type="submit" disabled={loginLoading} className="boton-primario w-full py-3 text-sm">
                {loginLoading ? 'Verificando acceso...' : 'Entrar al panel'}
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen px-4 sm:px-6 lg:px-8 py-6">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Cabecera administrativa */}
        <div className="superficie-glass p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/35 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <h1 className="text-base font-bold text-white leading-tight">
                Panel de Administracion | CajaViva
              </h1>
              <p className="text-xs text-slate-400">Sesion activa: {authSession.username}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onBackToPOS}
              className="boton-secundario px-3.5 py-2 text-xs"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Ir a Caja
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="boton-secundario px-3.5 py-2 text-xs text-rose-200 border-rose-400/25 hover:bg-rose-500/15"
            >
              <LogOut className="w-3.5 h-3.5 text-rose-400" />
              Cerrar sesion
            </button>
          </div>
        </div>

        {/* Pestañas internas del administrador */}
        <div className="flex flex-wrap gap-2">
          {ADMIN_TABS.map((tab) => {
            const Icon = tab.icon;
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors ${
                  isSelected
                    ? 'bg-white text-noche-900 shadow'
                    : 'bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 border border-white/10'
                }`}
              >
                <Icon className={`w-4 h-4 ${isSelected ? 'text-blue-600' : 'text-sky-400'}`} />
                {tab.label}
              </button>
            );
          })}
        </div>

        {activeTab === 'webhooks' && <WebhookMonitor authSession={authSession} />}

        {activeTab === 'corte' && (
          <div className="superficie-glass p-6 space-y-4">
            <div>
              <h2 className="text-base font-bold text-white">Descarga de corte de caja (CSV)</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Exporta el detalle de folios, montos exactos, claves de rastreo SPEI y horas de acreditacion listo para Excel.
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              {[
                { id: 'TODOS', label: 'Descargar todos los movimientos' },
                { id: 'PAID', label: 'Solo pagos liquidados' },
                { id: 'PENDING', label: 'Solo pendientes' },
                { id: 'EXPIRED', label: 'Solo expirados' }
              ].map((opt) => (
                <a
                  key={opt.id}
                  href={api.getCsvExportUrl(opt.id)}
                  download={`corte_cajaviva_${opt.id.toLowerCase()}.csv`}
                  className={opt.id === 'PAID' ? 'boton-primario px-4 py-2.5 text-xs' : 'boton-secundario px-4 py-2.5 text-xs'}
                >
                  <Download className="w-3.5 h-3.5" />
                  {opt.label}
                </a>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'seguridad' && (
          <div className="space-y-6">
            <form onSubmit={handleChangePassword} className="superficie-glass p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <KeyRound className="w-5 h-5 text-sky-400" />
                  <h2 className="text-sm font-bold text-white">Cambiar contrasena de administrador</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowChangePw((v) => !v)}
                  className="text-xs text-slate-400 hover:text-white inline-flex items-center gap-1"
                >
                  {showChangePw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  {showChangePw ? 'Ocultar' : 'Mostrar'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="cur-pw" className="block text-xs text-slate-300 mb-1">
                    Contrasena actual
                  </label>
                  <input
                    id="cur-pw"
                    type={showChangePw ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={currentPw}
                    onChange={(e) => setCurrentPw(e.target.value)}
                    className="w-full rounded-xl bg-noche-950/80 border border-white/15 px-3 py-2 text-sm text-white focus:outline-none focus:border-sky-400"
                  />
                </div>

                <div>
                  <label htmlFor="new-pw" className="block text-xs text-slate-300 mb-1">
                    Nueva contrasena (minimo 10 caracteres)
                  </label>
                  <input
                    id="new-pw"
                    type={showChangePw ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    minLength={10}
                    value={newPw}
                    onChange={(e) => setNewPw(e.target.value)}
                    className="w-full rounded-xl bg-noche-950/80 border border-white/15 px-3 py-2 text-sm text-white focus:outline-none focus:border-sky-400"
                  />
                </div>
              </div>

              {pwError && <p className="text-xs text-rose-300">{pwError}</p>}
              {pwFeedback && <p className="text-xs text-emerald-300">{pwFeedback}</p>}

              <button type="submit" disabled={pwLoading} className="boton-primario px-4 py-2.5 text-xs">
                {pwLoading ? 'Guardando...' : 'Guardar nueva contrasena'}
              </button>
            </form>

            <div className="superficie-glass p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-white">Bitacora de seguridad</h2>
                  <p className="text-xs text-slate-400">
                    Registro de accesos, rechazos de firmas y eventos protegidos
                  </p>
                </div>

                <button
                  type="button"
                  onClick={loadEvents}
                  className="boton-secundario px-3 py-1.5 text-xs"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${eventsLoading ? 'animate-spin' : ''}`} />
                  Actualizar
                </button>
              </div>

              {events.length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center">
                  No hay eventos registrados todavia.
                </p>
              ) : (
                <div className="space-y-2">
                  {events.map((ev) => {
                    const badgeStyle =
                      ev.severity === 'HIGH'
                        ? 'bg-rose-500/20 text-rose-300 border-rose-400/35'
                        : ev.severity === 'WARN'
                        ? 'bg-amber-500/20 text-amber-200 border-amber-400/35'
                        : 'bg-emerald-500/20 text-emerald-300 border-emerald-400/35';

                    return (
                      <div
                        key={ev.id}
                        className="rounded-xl bg-noche-950/70 border border-white/10 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] border ${badgeStyle}`}>
                              {ev.severity}
                            </span>
                            <span className="font-mono font-bold text-sky-300">{ev.event_category}</span>
                            {ev.path && <span className="font-mono text-slate-400">{ev.path}</span>}
                          </div>
                          <p className="text-slate-200">{ev.detail}</p>
                        </div>

                        <div className="font-mono text-[11px] text-slate-400 shrink-0 text-right">
                          <div>IP: {ev.client_ip}</div>
                          <div>
                            {new Date(ev.created_at).toLocaleString('es-MX', {
                              dateStyle: 'short',
                              timeStyle: 'medium'
                            })}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
