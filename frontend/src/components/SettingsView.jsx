import React from 'react';
import {
  Volume2,
  VolumeX,
  Play,
  Lock,
  ShieldCheck,
  Wifi,
  WifiOff,
  Radio,
  ArrowRight,
  RefreshCw,
  CheckCircle2,
  AlertTriangle
} from 'lucide-react';

export default function SettingsView({
  soundEnabled,
  onToggleSound,
  onTestSound,
  networkOnline,
  health,
  authSession,
  onOpenAdmin,
  onRefreshStatus
}) {
  const isAdminActive = Boolean(authSession?.authenticated);

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white leading-tight">Ajustes</h1>
          <p className="text-xs sm:text-sm text-slate-300 mt-0.5">
            Sonido de caja, estado del servicio CoDi y acceso al panel de administración
          </p>
        </div>

        <button
          type="button"
          onClick={onRefreshStatus}
          className="boton-secundario min-h-[40px] px-3.5 py-2 text-xs"
        >
          <RefreshCw className="size-3.5 shrink-0" aria-hidden="true" />
          Actualizar estado
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Tarjeta 1: Firma sonora de CajaViva */}
        <section aria-labelledby="settings-sound-title" className="superficie-glass p-5 sm:p-6 space-y-4 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="size-11 rounded-2xl bg-blue-500/20 border border-sky-400/35 flex items-center justify-center shrink-0">
                  {soundEnabled ? (
                    <Volume2 className="size-5 text-sky-400" aria-hidden="true" />
                  ) : (
                    <VolumeX className="size-5 text-slate-300" aria-hidden="true" />
                  )}
                </div>
                <div className="min-w-0">
                  <h2 id="settings-sound-title" className="text-base font-bold text-white leading-tight">
                    Sonido de confirmación
                  </h2>
                  <p className="text-xs text-slate-300 mt-0.5">
                    Timbre distintivo de CajaViva al liquidarse cada cobro CoDi
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onToggleSound}
                aria-pressed={soundEnabled}
                className={`inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold border shrink-0 touch-manipulation transition-[transform,background-color,border-color,color] duration-150 ease-out active:scale-[0.97] ${
                  soundEnabled
                    ? 'bg-sky-500/20 text-sky-200 border-sky-400/40 hover:bg-sky-500/25'
                    : 'bg-white/10 text-slate-300 border-white/15 hover:bg-white/15'
                }`}
              >
                {soundEnabled ? 'Activo' : 'Silenciado'}
              </button>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              Reproduce un acorde ascendente cristalino en el dispositivo (más vibración táctil en Android) para confirmar pagos reales sin depender de voz sintética.
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5 pt-2 border-t border-white/10">
            <button
              type="button"
              onClick={() => onTestSound?.('full')}
              className="boton-primario min-h-[42px] px-4 py-2 text-xs"
            >
              <Play className="size-3.5 shrink-0" aria-hidden="true" />
              Probar pago completo
            </button>
            <button
              type="button"
              onClick={() => onTestSound?.('partial')}
              className="boton-secundario min-h-[42px] px-4 py-2 text-xs"
            >
              <Play className="size-3.5 text-sky-400 shrink-0" aria-hidden="true" />
              Probar abono parcial
            </button>
          </div>
        </section>

        {/* Tarjeta 2: Acceso protegido a Administración (/admin) */}
        <section aria-labelledby="settings-admin-title" className="superficie-glass p-5 sm:p-6 space-y-4 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="size-11 rounded-2xl bg-blue-500/20 border border-sky-400/35 flex items-center justify-center shrink-0">
                  {isAdminActive ? (
                    <ShieldCheck className="size-5 text-sky-400" aria-hidden="true" />
                  ) : (
                    <Lock className="size-5 text-sky-400" aria-hidden="true" />
                  )}
                </div>
                <div className="min-w-0">
                  <h2 id="settings-admin-title" className="text-base font-bold text-white leading-tight">
                    Panel de administración
                  </h2>
                  <p className="text-xs text-slate-300 mt-0.5">
                    Monitor de Webhooks, cortes CSV y bitácora de seguridad
                  </p>
                </div>
              </div>

              <span
                className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border shrink-0 ${
                  isAdminActive
                    ? 'bg-sky-500/20 text-sky-200 border-sky-400/40'
                    : 'bg-white/[0.08] text-slate-200 border-white/15'
                }`}
              >
                {isAdminActive ? `Sesión: ${authSession.username}` : 'Con contraseña'}
              </span>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              Accede al área protegida del negocio desde esta misma aplicación para auditar webhooks firmados de <code className="font-mono text-sky-300">pey</code>, descargar el corte de caja en Excel (CSV) o cambiar tu clave.
            </p>
          </div>

          <div className="pt-2 border-t border-white/10">
            <button
              type="button"
              onClick={onOpenAdmin}
              className="boton-primario w-full sm:w-auto min-h-[44px] px-5 py-2.5 text-xs"
            >
              <Lock className="size-3.5 shrink-0" aria-hidden="true" />
              {isAdminActive ? 'Entrar al panel de administración' : 'Iniciar sesión de administrador'}
              <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
            </button>
          </div>
        </section>
      </div>

      {/* Tarjeta 3: Estado operativo de la terminal */}
      <section aria-labelledby="settings-status-title" className="superficie-glass p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 id="settings-status-title" className="text-sm font-bold text-white">
            Estado de la terminal
          </h2>
          <img
            src="/brand/pey-codi-oscuro.svg"
            alt="pey y CoDi"
            className="h-5 w-auto opacity-90"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-xl bg-noche-950/70 border border-white/10 p-3.5 flex items-center gap-3">
            {networkOnline ? (
              <Wifi className="size-5 text-sky-400 shrink-0" aria-hidden="true" />
            ) : (
              <WifiOff className="size-5 text-rose-400 shrink-0" aria-hidden="true" />
            )}
            <div className="min-w-0">
              <div className="text-xs text-slate-400">Conexión</div>
              <div className={`text-sm font-semibold ${networkOnline ? 'text-white' : 'text-rose-200'}`}>
                {networkOnline ? 'En línea' : 'Sin conexión'}
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-noche-950/70 border border-white/10 p-3.5 flex items-center gap-3">
            {health?.pey_configured ? (
              <CheckCircle2 className="size-5 text-sky-400 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="size-5 text-amber-400 shrink-0" aria-hidden="true" />
            )}
            <div className="min-w-0">
              <div className="text-xs text-slate-400">API CoDi (pey)</div>
              <div className="text-sm font-semibold text-white">
                {health ? (health.pey_configured ? 'Conectada' : 'Sin configurar') : 'Verificando...'}
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-noche-950/70 border border-white/10 p-3.5 flex items-center gap-3">
            {health?.webhook_secret_configured ? (
              <Radio className="size-5 text-sky-400 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="size-5 text-amber-400 shrink-0" aria-hidden="true" />
            )}
            <div className="min-w-0">
              <div className="text-xs text-slate-400">Webhooks firmados</div>
              <div className="text-sm font-semibold text-white">
                {health
                  ? health.webhook_secret_configured
                    ? 'Activos'
                    : 'Pendientes'
                  : 'Verificando...'}
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
