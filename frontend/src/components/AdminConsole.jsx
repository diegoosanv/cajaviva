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
  { id: 'seguridad', label: 'Acceso y bitácora', icon: ShieldAlert }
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
      // Mantiene lista actual si expira sesión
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
      setLoginError(err.message || 'No fue posible iniciar sesión.');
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
      // Sin acción adicional
    }
  };

  const handleChangePassword = async (ev) => {
    ev.preventDefault();
    setPwError('');
    setPwFeedback('');
    if (newPw.length < 10) {
      setPwError('La nueva contraseña debe tener al menos 10 caracteres.');
      return;
    }
    setPwLoading(true);
    try {
      await api.changePassword(currentPw, newPw);
      setCurrentPw('');
      setNewPw('');
      setPwFeedback('Contraseña actualizada correctamente y sesiones previas cerradas.');
      loadEvents();
    } catch (err) {
      setPwError(err.message || 'No se pudo actualizar la contraseña.');
    } finally {
      setPwLoading(false);
    }
  };

  if (!isAuthenticated) {
    return (
      <main className="min-h-dvh px-4 py-10 flex flex-col items-center justify-center">
        <div className="w-full max-w-md space-y-4 anim-entrada">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="size-9 rounded-xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center shrink-0">
                <ShieldCheck className="size-5 text-emerald-400" aria-hidden="true" />
              </div>
              <span className="text-sm font-bold text-white">CajaViva · Administración</span>
            </div>
            <button
              type="button"
              onClick={onBackToPOS}
              className="boton-secundario min-h-[38px] px-3 py-1.5 text-xs"
            >
              <ArrowLeft className="size-3.5 shrink-0" aria-hidden="true" />
              Volver a Caja
            </button>
          </div>

          <div className="superficie-glass p-6 sm:p-7 space-y-5">
            <div className="flex items-center gap-3">
              <div className="size-11 rounded-2xl bg-blue-500/20 border border-blue-400/35 flex items-center justify-center shrink-0">
                <Lock className="size-5 text-sky-400" aria-hidden="true" />
              </div>
              <div>
                <h1 className="text-lg font-bold text-white">Panel privado del negocio</h1>
                <p className="text-xs text-slate-300 mt-0.5">
                  Inicia sesión para consultar webhooks, cortes CSV y bitácora
                </p>
              </div>
            </div>

            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label htmlFor="admin-user" className="block text-xs font-medium text-slate-200 mb-1.5">
                  Usuario
                </label>
                <input
                  id="admin-user"
                  type="text"
                  autoComplete="username"
                  required
                  aria-invalid={loginError ? 'true' : undefined}
                  aria-describedby={loginError ? 'admin-login-error' : undefined}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="campo-entrada"
                />
              </div>

              <div>
                <label htmlFor="admin-pass" className="block text-xs font-medium text-slate-200 mb-1.5">
                  Contraseña
                </label>
                <div className="relative">
                  <input
                    id="admin-pass"
                    type={showLoginPw ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    aria-invalid={loginError ? 'true' : undefined}
                    aria-describedby={loginError ? 'admin-login-error' : undefined}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="campo-entrada pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowLoginPw((v) => !v)}
                    aria-label={showLoginPw ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    aria-pressed={showLoginPw}
                    className="absolute inset-y-0 right-0 w-11 flex items-center justify-center text-slate-300 hover:text-white rounded-r-xl"
                  >
                    {showLoginPw ? (
                      <EyeOff className="size-4" aria-hidden="true" />
                    ) : (
                      <Eye className="size-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              {loginError && (
                <div
                  id="admin-login-error"
                  role="alert"
                  className="rounded-xl bg-rose-500/15 border border-rose-400/40 p-3 text-xs text-rose-100 flex items-start gap-2"
                >
                  <AlertCircle className="size-4 text-rose-300 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{loginError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loginLoading}
                aria-busy={loginLoading}
                className="boton-primario w-full min-h-[46px] py-3 text-sm"
              >
                {loginLoading ? 'Verificando acceso...' : 'Entrar al panel'}
              </button>
            </form>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-dvh px-4 sm:px-6 lg:px-8 py-6">
      <div className="max-w-5xl mx-auto space-y-6 anim-entrada">
        {/* Cabecera administrativa */}
        <header className="superficie-glass p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="size-10 rounded-xl bg-emerald-500/20 border border-emerald-400/35 flex items-center justify-center shrink-0">
              <ShieldCheck className="size-5 text-emerald-400" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-base font-bold text-white leading-tight">
                Panel de administración · CajaViva
              </h1>
              <p className="text-xs text-slate-300">Sesión activa: {authSession.username}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onBackToPOS}
              className="boton-secundario min-h-[40px] px-3.5 py-2 text-xs"
            >
              <ArrowLeft className="size-3.5 shrink-0" aria-hidden="true" />
              Ir a Caja
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="boton-secundario min-h-[40px] px-3.5 py-2 text-xs text-rose-200 border-rose-400/30 hover:bg-rose-500/15"
            >
              <LogOut className="size-3.5 text-rose-300 shrink-0" aria-hidden="true" />
              Cerrar sesión
            </button>
          </div>
        </header>

        {/* Pestañas internas del administrador */}
        <div
          role="tablist"
          aria-label="Secciones de administración"
          className="flex flex-wrap gap-2"
        >
          {ADMIN_TABS.map((tab) => {
            const Icon = tab.icon;
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                id={`admin-tab-${tab.id}`}
                role="tab"
                aria-selected={isSelected}
                aria-controls={`admin-panel-${tab.id}`}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 min-h-[42px] px-4 py-2.5 rounded-xl text-xs font-semibold touch-manipulation transition-[transform,background-color,color,border-color] duration-150 ease-out active:scale-[0.97] ${
                  isSelected
                    ? 'bg-white text-noche-900 shadow-md'
                    : 'bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 border border-white/10'
                }`}
              >
                <Icon
                  className={`size-4 shrink-0 ${isSelected ? 'text-blue-600' : 'text-sky-400'}`}
                  aria-hidden="true"
                />
                {tab.label}
              </button>
            );
          })}
        </div>

        {activeTab === 'webhooks' && (
          <div id="admin-panel-webhooks" role="tabpanel" aria-labelledby="admin-tab-webhooks">
            <WebhookMonitor authSession={authSession} />
          </div>
        )}

        {activeTab === 'corte' && (
          <section
            id="admin-panel-corte"
            role="tabpanel"
            aria-labelledby="admin-tab-corte"
            className="superficie-glass p-6 space-y-4 anim-entrada"
          >
            <div>
              <h2 className="text-base font-bold text-white">Descarga de corte de caja (CSV)</h2>
              <p className="text-xs text-slate-300 mt-1">
                Exporta el detalle de folios, montos exactos, claves de rastreo SPEI y horas de acreditación listo para Excel.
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
                  className={
                    opt.id === 'PAID'
                      ? 'boton-primario min-h-[42px] px-4 py-2.5 text-xs'
                      : 'boton-secundario min-h-[42px] px-4 py-2.5 text-xs'
                  }
                >
                  <Download className="size-3.5 shrink-0" aria-hidden="true" />
                  {opt.label}
                </a>
              ))}
            </div>
          </section>
        )}

        {activeTab === 'seguridad' && (
          <div
            id="admin-panel-seguridad"
            role="tabpanel"
            aria-labelledby="admin-tab-seguridad"
            className="space-y-6 anim-entrada"
          >
            <form onSubmit={handleChangePassword} className="superficie-glass p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <KeyRound className="size-5 text-sky-400 shrink-0" aria-hidden="true" />
                  <h2 className="text-sm font-bold text-white">
                    Cambiar contraseña de administrador
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowChangePw((v) => !v)}
                  aria-pressed={showChangePw}
                  className="text-xs text-slate-300 hover:text-white inline-flex items-center gap-1.5 min-h-[36px] px-2.5 rounded-lg hover:bg-white/[0.06]"
                >
                  {showChangePw ? (
                    <EyeOff className="size-3.5" aria-hidden="true" />
                  ) : (
                    <Eye className="size-3.5" aria-hidden="true" />
                  )}
                  {showChangePw ? 'Ocultar' : 'Mostrar'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label htmlFor="cur-pw" className="block text-xs font-medium text-slate-200 mb-1.5">
                    Contraseña actual
                  </label>
                  <input
                    id="cur-pw"
                    type={showChangePw ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    aria-invalid={pwError ? 'true' : undefined}
                    aria-describedby={pwError ? 'admin-pw-error' : undefined}
                    value={currentPw}
                    onChange={(e) => setCurrentPw(e.target.value)}
                    className="campo-entrada"
                  />
                </div>

                <div>
                  <label htmlFor="new-pw" className="block text-xs font-medium text-slate-200 mb-1.5">
                    Nueva contraseña (mínimo 10 caracteres)
                  </label>
                  <input
                    id="new-pw"
                    type={showChangePw ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    minLength={10}
                    aria-invalid={pwError ? 'true' : undefined}
                    aria-describedby={pwError ? 'admin-pw-error' : undefined}
                    value={newPw}
                    onChange={(e) => setNewPw(e.target.value)}
                    className="campo-entrada"
                  />
                </div>
              </div>

              {pwError && (
                <p id="admin-pw-error" role="alert" className="text-xs text-rose-200">
                  {pwError}
                </p>
              )}
              {pwFeedback && (
                <p role="status" aria-live="polite" className="text-xs text-emerald-300">
                  {pwFeedback}
                </p>
              )}

              <button
                type="submit"
                disabled={pwLoading}
                aria-busy={pwLoading}
                className="boton-primario min-h-[42px] px-4 py-2.5 text-xs"
              >
                {pwLoading ? 'Guardando...' : 'Guardar nueva contraseña'}
              </button>
            </form>

            <section
              aria-labelledby="security-log-title"
              aria-busy={eventsLoading}
              className="superficie-glass p-5 sm:p-6 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 id="security-log-title" className="text-base font-bold text-white">
                    Bitácora de seguridad
                  </h2>
                  <p className="text-xs text-slate-300 mt-0.5">
                    Registro de accesos, rechazos de firmas y eventos protegidos
                  </p>
                </div>

                <button
                  type="button"
                  onClick={loadEvents}
                  disabled={eventsLoading}
                  className="boton-secundario min-h-[38px] px-3 py-1.5 text-xs"
                >
                  <RefreshCw
                    className={`size-3.5 shrink-0 ${eventsLoading ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  Actualizar
                </button>
              </div>

              {eventsLoading && events.length === 0 ? (
                <div className="space-y-2.5" aria-label="Cargando bitácora">
                  {[0, 1, 2].map((idx) => (
                    <div
                      key={idx}
                      className="rounded-xl bg-noche-950/65 border border-white/10 p-3.5 space-y-2"
                    >
                      <div className="flex items-center gap-2">
                        <div className="esqueleto h-5 w-14 rounded-full" />
                        <div className="esqueleto h-4 w-32" />
                      </div>
                      <div className="esqueleto h-4 w-2/3" />
                    </div>
                  ))}
                </div>
              ) : events.length === 0 ? (
                <div className="rounded-2xl bg-noche-950/55 border border-white/10 p-8 text-center space-y-3">
                  <p className="text-sm font-semibold text-white">
                    No hay eventos registrados todavía
                  </p>
                  <p className="text-xs text-slate-300">
                    Aquí aparecerán inicios de sesión, cambios de contraseña y rechazos de firma.
                  </p>
                  <button
                    type="button"
                    onClick={loadEvents}
                    className="boton-secundario min-h-[38px] px-3.5 py-2 text-xs"
                  >
                    <RefreshCw className="size-3.5" aria-hidden="true" />
                    Actualizar bitácora
                  </button>
                </div>
              ) : (
                <ul className="space-y-2">
                  {events.map((ev) => {
                    const badgeStyle =
                      ev.severity === 'HIGH'
                        ? 'bg-rose-500/20 text-rose-200 border-rose-400/35'
                        : ev.severity === 'WARN'
                        ? 'bg-amber-500/20 text-amber-200 border-amber-400/35'
                        : 'bg-emerald-500/20 text-emerald-200 border-emerald-400/35';

                    return (
                      <li
                        key={ev.id}
                        className="rounded-xl bg-noche-950/70 border border-white/10 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`px-2 py-0.5 rounded-full font-bold text-[11px] border ${badgeStyle}`}
                            >
                              {ev.severity}
                            </span>
                            <span className="font-mono font-bold text-sky-300">
                              {ev.event_category}
                            </span>
                            {ev.path && (
                              <span className="font-mono text-slate-300 truncate">{ev.path}</span>
                            )}
                          </div>
                          <p className="text-slate-200">{ev.detail}</p>
                        </div>

                        <div className="font-mono tabular-nums text-xs text-slate-400 shrink-0 sm:text-right">
                          <div>IP: {ev.client_ip}</div>
                          <div>
                            {new Date(ev.created_at).toLocaleString('es-MX', {
                              dateStyle: 'short',
                              timeStyle: 'medium'
                            })}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        )}
      </div>
    </main>
  );
}
