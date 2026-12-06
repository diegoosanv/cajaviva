import React from 'react';
import {
  Calculator,
  Users,
  Receipt,
  ShieldCheck,
  Volume2,
  VolumeX,
  Wifi,
  Play
} from 'lucide-react';

const NAV_ITEMS = [
  { id: 'caja', path: '/caja', label: 'Cobrar', subtitle: 'Punto de cobro', icon: Calculator },
  { id: 'split', path: '/split', label: 'Dividir cuenta', subtitle: 'Mesas y grupos', icon: Users },
  { id: 'historial', path: '/historial', label: 'Movimientos', subtitle: 'Ventas del dia', icon: Receipt }
];

export default function GlassSidebar({
  activeRoute,
  onNavigate,
  voiceEnabled,
  onToggleVoice,
  onTestVoice,
  networkOnline
}) {
  return (
    <>
      {/* Barra lateral Desktop inspirada en Glassy Sidebar V10 */}
      <aside className="hidden lg:flex lg:w-80 xl:w-[324px] shrink-0 p-4 select-none print:hidden">
        <div className="relative flex w-full rounded-[28px] bg-slate-950/70 backdrop-blur-xl border border-white/15 shadow-2xl overflow-hidden">
          <div className="flex flex-col justify-between flex-1 py-6 pl-5 pr-0 z-10">
            <div>
              {/* Identidad de marca */}
              <div className="flex items-center gap-3 pr-5 mb-8">
                <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-6 h-6 text-emerald-400" />
                </div>
                <div className="min-w-0">
                  <h1 className="text-lg font-bold tracking-tight text-white leading-tight">CajaViva</h1>
                  <p className="text-xs text-slate-400 truncate">Punto de cobro instantaneo</p>
                </div>
              </div>

              {/* Navegacion publica limpia (solo 3 secciones operativas) */}
              <nav className="space-y-2.5" aria-label="Navegacion principal">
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
                          isActive ? 'text-blue-600' : 'text-sky-400/90'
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

            {/* Controles del cajero y atribucion oficial pey + CoDi */}
            <div className="pr-4 pt-6 space-y-3">
              <div className="rounded-2xl bg-white/[0.05] border border-white/10 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-300">Aviso por voz</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={onTestVoice}
                      title="Probar aviso de voz"
                      aria-label="Probar aviso de voz"
                      className="p-1.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] text-slate-300 transition-colors"
                    >
                      <Play className="w-3 h-3" />
                    </button>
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
                      {voiceEnabled ? 'Activo' : 'Silencio'}
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2 text-xs pt-1 border-t border-white/10">
                  <Wifi className={`w-3.5 h-3.5 ${networkOnline ? 'text-emerald-400' : 'text-rose-400'}`} />
                  <span className={networkOnline ? 'text-slate-300' : 'text-rose-300'}>
                    {networkOnline ? 'Conexion activa' : 'Sin conexion a internet'}
                  </span>
                </div>
              </div>

              <div className="rounded-2xl bg-white/[0.04] border border-white/10 px-3.5 py-3 space-y-2">
                <img
                  src="/brand/pey-codi-oscuro.svg"
                  alt="pey y CoDi"
                  className="h-6 w-auto opacity-95"
                />
                <p className="text-[11px] text-slate-400 leading-snug">
                  Impulsado por CoDi via el API de pey
                </p>
              </div>
            </div>
          </div>

          {/* Riel blanco conectado al estilo Glassy Sidebar V10 */}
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

      {/* Cabecera compacta movil */}
      <header className="lg:hidden sticky top-0 z-30 bg-noche-900/90 backdrop-blur-md border-b border-white/10 px-4 py-3 print:hidden">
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
              aria-label="Alternar aviso por voz"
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

      {/* Navegacion inferior movil (solo 3 pestañas limpias) */}
      <nav
        aria-label="Navegacion movil"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-noche-950/95 backdrop-blur-lg border-t border-white/15 px-3 py-1.5 print:hidden"
      >
        <div className="grid grid-cols-3 gap-2 max-w-md mx-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeRoute === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.path)}
                className={`flex flex-col items-center justify-center py-2 px-2 rounded-xl text-[11px] font-medium transition-colors ${
                  isActive ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-4 h-4 mb-1" />
                <span className="truncate max-w-full">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
