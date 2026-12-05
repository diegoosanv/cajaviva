import React from 'react';
import {
  Calculator,
  Users,
  History,
  Activity,
  Lock,
  ShieldCheck,
  Volume2,
  VolumeX,
  Wifi,
  AlertCircle
} from 'lucide-react';

const NAV_ITEMS = [
  { id: 'caja', path: '/caja', label: 'Caja Rapida', subtitle: 'Cobro directo', icon: Calculator },
  { id: 'split', path: '/split', label: 'Dividir Cuenta', subtitle: 'Cobro grupal', icon: Users },
  { id: 'historial', path: '/historial', label: 'Historial y Corte', subtitle: 'KPIs y CSV', icon: History },
  { id: 'webhooks', path: '/webhooks', label: 'Monitor Webhooks', subtitle: 'Auditoria admin', icon: Activity },
  { id: 'seguridad', path: '/seguridad', label: 'Seguridad y Admin', subtitle: 'Sesion y bitacora', icon: Lock }
];

export default function GlassSidebar({
  activeRoute,
  onNavigate,
  voiceEnabled,
  onToggleVoice,
  onTestVoice,
  health,
  networkOnline
}) {
  const peyReady = Boolean(health?.pey_configured);
  const webhookReady = Boolean(health?.webhook_secret_configured);
  const fullIntegrationReady = peyReady && webhookReady;

  let peyStatusLabel = 'Pendiente configurar llave de pey';
  if (fullIntegrationReady) {
    peyStatusLabel = 'API y Webhook pey activos';
  } else if (peyReady && !webhookReady) {
    peyStatusLabel = 'API lista | Falta secreto webhook';
  }

  return (
    <>
      {/* Barra lateral Desktop inspirada en Glassy Sidebar V10 */}
      <aside className="hidden lg:flex lg:w-80 xl:w-[330px] shrink-0 p-4 select-none">
        <div className="relative flex w-full rounded-[28px] bg-slate-950/65 backdrop-blur-xl border border-white/15 shadow-2xl overflow-hidden">
          <div className="flex flex-col justify-between flex-1 py-6 pl-5 pr-0 z-10">
            <div>
              {/* Cabecera de marca */}
              <div className="flex items-center gap-3 pr-5 mb-7">
                <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-6 h-6 text-emerald-400" />
                </div>
                <div className="min-w-0">
                  <h1 className="text-lg font-bold tracking-tight text-white leading-tight">CajaViva</h1>
                  <p className="text-xs text-slate-400 truncate">Escudo anti-estafas en vivo</p>
                </div>
              </div>

              {/* Navegacion con pestaña blanca conectada al riel derecho */}
              <nav className="space-y-2" aria-label="Navegacion principal">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeRoute === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onNavigate(item.path)}
                      className={`w-full flex items-center gap-3 px-4 py-3.5 text-left transition-all ${
                        isActive
                          ? 'bg-white text-noche-900 rounded-l-2xl font-semibold shadow-lg'
                          : 'mr-4 w-[calc(100%-1rem)] rounded-2xl bg-white/[0.05] hover:bg-white/[0.10] border border-white/10 text-slate-200'
                      }`}
                    >
                      <Icon
                        className={`w-5 h-5 shrink-0 ${
                          isActive ? 'text-blue-600' : 'text-sky-400/85'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="text-sm leading-tight truncate">{item.label}</div>
                        <div
                          className={`text-[11px] truncate ${
                            isActive ? 'text-slate-500 font-medium' : 'text-slate-400'
                          }`}
                        >
                          {item.subtitle}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </nav>
            </div>

            {/* Controles operativos e identidad obligatoria */}
            <div className="pr-4 pt-6 space-y-3">
              <div className="rounded-2xl bg-white/[0.05] border border-white/10 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-300">Alerta por voz (es-MX)</span>
                  <button
                    type="button"
                    onClick={onToggleVoice}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                      voiceEnabled
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                        : 'bg-white/10 text-slate-400 border border-white/10'
                    }`}
                  >
                    {voiceEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                    {voiceEnabled ? 'Activa' : 'Silencio'}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={onTestVoice}
                  className="w-full text-xs py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 transition-colors"
                >
                  Probar confirmacion de voz
                </button>
              </div>

              <div className="rounded-2xl bg-white/[0.05] border border-white/10 p-3.5 space-y-2">
                <div className="flex items-center gap-2 text-xs">
                  <Wifi className={`w-4 h-4 ${networkOnline ? 'text-emerald-400' : 'text-rose-400'}`} />
                  <span className="text-slate-200 font-medium">
                    {networkOnline ? 'Red activa' : 'Sin red movil / Wi-Fi'}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <AlertCircle
                    className={`w-4 h-4 shrink-0 ${
                      fullIntegrationReady ? 'text-emerald-400' : 'text-amber-400'
                    }`}
                  />
                  <span className={fullIntegrationReady ? 'text-emerald-300' : 'text-amber-300'}>
                    {peyStatusLabel}
                  </span>
                </div>
              </div>

              <div className="px-1 pt-1">
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Impulsado por CoDi via el API de pey
                </p>
              </div>
            </div>
          </div>

          {/* Riel blanco derecho conectado al estilo V10 */}
          <div className="w-11 bg-white text-noche-900 flex flex-col items-center justify-between py-5 shrink-0">
            <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center font-bold text-xs shadow">
              CV
            </div>
            <div
              className="text-[10px] font-bold tracking-[0.22em] text-slate-400 uppercase"
              style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}
            >
              {NAV_ITEMS.find((i) => i.id === activeRoute)?.label || 'CajaViva'}
            </div>
          </div>
        </div>
      </aside>

      {/* Cabecera compacta para movil y tablet */}
      <header className="lg:hidden sticky top-0 z-30 bg-noche-900/90 backdrop-blur-md border-b border-white/10 px-4 py-3">
        <div className="flex items-center justify-between gap-2 max-w-2xl mx-auto">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <div className="text-sm font-bold text-white leading-tight">CajaViva</div>
              <div className="text-[11px] text-slate-400">Impulsado por CoDi via el API de pey</div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium border ${
                networkOnline
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
                  : 'bg-rose-500/15 text-rose-300 border-rose-400/30'
              }`}
            >
              <Wifi className="w-3 h-3" />
              {networkOnline ? 'En linea' : 'Sin red'}
            </span>
            <button
              type="button"
              onClick={onToggleVoice}
              aria-label="Alternar alerta de voz"
              className={`p-2 rounded-xl border ${
                voiceEnabled
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30'
                  : 'bg-white/10 text-slate-400 border-white/15'
              }`}
            >
              {voiceEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Navegacion inferior rapida para movil */}
      <nav
        aria-label="Navegacion movil"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-noche-950/95 backdrop-blur-lg border-t border-white/15 px-2 py-1.5"
      >
        <div className="grid grid-cols-5 gap-1 max-w-lg mx-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeRoute === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.path)}
                className={`flex flex-col items-center justify-center py-2 px-1 rounded-xl text-[11px] font-medium transition-colors ${
                  isActive ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-4 h-4 mb-1" />
                <span className="truncate max-w-full">{item.label.split(' ')[0]}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
