import React, { useCallback, useEffect, useState } from 'react';
import {
  Lock,
  LogOut,
  KeyRound,
  ShieldAlert,
  ShieldCheck,
  RefreshCw,
  AlertCircle
} from 'lucide-react';
import { api } from '../api/client';

export default function AdminSecurityPanel({ authSession, onAuthChanged }) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState('');

  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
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
    loadEvents();
  }, [loadEvents]);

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
      setPwError('La nueva contrasena debe tener como minimo 10 caracteres.');
      return;
    }
    setPwLoading(true);
    try {
      await api.changePassword(currentPw, newPw);
      setCurrentPw('');
      setNewPw('');
      setPwFeedback('Contrasena actualizada con hash PBKDF2-SHA256 y otras sesiones revocadas.');
      loadEvents();
    } catch (err) {
      setPwError(err.message || 'No se pudo actualizar la contrasena.');
    } finally {
      setPwLoading(false);
    }
  };

  if (!isAuthenticated) {
    return (
      <div className="max-w-md mx-auto superficie-glass p-6 sm:p-7 space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-blue-500/20 border border-blue-400/35 flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5 text-sky-400" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-white">Acceso de Administracion</h2>
            <p className="text-xs text-slate-400">
              Protege exportacion CSV, monitor de webhooks y bitacora de seguridad
            </p>
          </div>
        </div>

        {!authSession?.admin_configured && (
          <div className="rounded-xl bg-amber-500/15 border border-amber-400/35 p-3.5 text-xs text-amber-100">
            Falta definir <code className="font-mono">ADMIN_PASSWORD_HASH</code> en{' '}
            <code className="font-mono">.env</code>. Generalo con{' '}
            <code className="font-mono">python -m app.security</code>.
          </div>
        )}

        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label htmlFor="admin-user" className="block text-xs font-medium text-slate-300 mb-1">
              Usuario administrador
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
            <input
              id="admin-pass"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl bg-noche-950/80 border border-white/15 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-sky-400"
            />
          </div>

          {loginError && (
            <div className="rounded-xl bg-rose-500/15 border border-rose-400/35 p-3 text-xs text-rose-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{loginError}</span>
            </div>
          )}

          <button type="submit" disabled={loginLoading} className="boton-primario w-full py-3 text-sm">
            {loginLoading ? 'Verificando hash PBKDF2...' : 'Iniciar sesion segura'}
          </button>
        </form>

        <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3 text-[11px] text-slate-400 space-y-1">
          <p>Controles activos: Cookie HttpOnly + SameSite=Strict, token X-CSRF-Token y bloqueo tras 5 intentos fallidos.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Estado de sesion y rotacion de contrasena */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 superficie-glass p-5 sm:p-6 space-y-4 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 border border-emerald-400/35 flex items-center justify-center">
                <ShieldCheck className="w-5 h-5 text-emerald-400" />
              </div>
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                  Sesion autenticada
                </span>
                <h2 className="text-lg font-bold text-white">Usuario: {authSession.username}</h2>
              </div>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              Tienes acceso habilitado al Monitor de Webhooks en vivo, descarga de corte financiero CSV y auditoria de eventos sospechosos.
            </p>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="boton-secundario w-full py-2.5 text-xs text-rose-200 border-rose-400/25 hover:bg-rose-500/15"
          >
            <LogOut className="w-4 h-4 text-rose-400" />
            Cerrar sesion y revocar cookie
          </button>
        </div>

        <form onSubmit={handleChangePassword} className="lg:col-span-7 superficie-glass p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <KeyRound className="w-5 h-5 text-sky-400" />
            <h3 className="text-sm font-bold text-white">Cambiar contrasena de administrador</h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="cur-pw" className="block text-xs text-slate-300 mb-1">
                Contrasena actual
              </label>
              <input
                id="cur-pw"
                type="password"
                autoComplete="current-password"
                required
                value={currentPw}
                onChange={(e) => setCurrentPw(e.target.value)}
                className="w-full rounded-xl bg-noche-950/80 border border-white/15 px-3 py-2 text-sm text-white focus:outline-none focus:border-sky-400"
              />
            </div>

            <div>
              <label htmlFor="new-pw" className="block text-xs text-slate-300 mb-1">
                Nueva contrasena (min. 10 caracteres)
              </label>
              <input
                id="new-pw"
                type="password"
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
            {pwLoading ? 'Actualizando hash...' : 'Guardar nueva contrasena'}
          </button>
        </form>
      </div>

      {/* Bitacora de vigilancia y actividad sospechosa */}
      <div className="superficie-glass p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="w-5 h-5 text-amber-400" />
            <div>
              <h3 className="text-base font-bold text-white">
                Bitacora de Vigilancia y Actividad Rara
              </h3>
              <p className="text-xs text-slate-400">
                Registro automatico de intentos de intrusion, fallos CSRF, firmas invalidas y excesos de trafico
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={loadEvents}
            className="boton-secundario px-3 py-1.5 text-xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${eventsLoading ? 'animate-spin' : ''}`} />
            Actualizar bitacora
          </button>
        </div>

        {events.length === 0 ? (
          <p className="text-xs text-slate-400 py-6 text-center">
            No hay eventos de seguridad registrados todavia.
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
  );
}
