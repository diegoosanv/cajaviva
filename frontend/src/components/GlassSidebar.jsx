import React from 'react';
import {
  Calculator,
  Users,
  Receipt,
  Settings,
  ShieldCheck,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff
} from 'lucide-react';

const NAV_ITEMS = [
  {
    id: 'caja',
    path: '/caja',
    label: 'Cobrar',
    mobileLabel: 'Cobrar',
    subtitle: 'Punto de cobro',
    icon: Calculator
  },
  {
    id: 'split',
    path: '/split',
    label: 'Dividir cuenta',
    mobileLabel: 'Dividir',
    subtitle: 'Mesas y grupos',
    icon: Users
  },
  {
    id: 'historial',
    path: '/historial',
    label: 'Movimientos',
    mobileLabel: 'Ventas',
    subtitle: 'Ventas del día',
    icon: Receipt
  },
  {
    id: 'ajustes',
    path: '/ajustes',
    label: 'Ajustes',
    mobileLabel: 'Ajustes',
    subtitle: 'Sonido y admin',
    icon: Settings
  }
];

export default function GlassSidebar({
  activeRoute,
  onNavigate,
  soundEnabled,
  onToggleSound,
  networkOnline
}) {
  const activeItem = NAV_ITEMS.find((i) => i.id === activeRoute) || NAV_ITEMS[0];

  return (
    <>
      {/* Barra lateral Desktop inspirada en Glassy Sidebar V10 */}
      <aside className="hidden lg:flex lg:w-80 xl:w-[328px] shrink-0 p-4 select-none print:hidden">
        <div className="sticky top-4 flex w-full max-h-[calc(100dvh-2rem)] rounded-[28px] bg-slate-950/75 backdrop-blur-xl border border-white/15 shadow-2xl overflow-hidden ring-1 ring-inset ring-white/[0.06]">
          <div className="flex flex-col justify-between flex-1 py-6 pl-5 pr-0 z-10 min-w-0">
            <div className="space-y-6">
              {/* Identidad de marca en azul marino + azul cielo */}
              <div className="flex items-center gap-3 pr-3">
                <div className="size-11 rounded-2xl bg-blue-500/20 border border-sky-400/35 flex items-center justify-center shrink-0">
                  <ShieldCheck className="size-6 text-sky-400" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="text-lg font-bold text-white leading-tight">CajaViva</div>
                  <p className="text-[11px] text-slate-300 leading-snug">
                    Punto de cobro instantáneo
                  </p>
                </div>
              </div>

              {/* Navegación principal (4 secciones operativas) */}
              <nav aria-label="Navegación principal">
                <p className="text-[11px] font-semibold uppercase text-slate-400 px-1 mb-2.5">
                  Operación
                </p>
                <ul className="space-y-2">
                  {NAV_ITEMS.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeRoute === item.id;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => onNavigate(item.path)}
                          aria-current={isActive ? 'page' : undefined}
                          className={`flex items-center gap-3 px-4 py-3 text-left touch-manipulation transition-[background-color,color,border-color,transform] duration-150 ease-out active:scale-[0.98] ${
                            isActive
                              ? 'pestana-v10-activa w-full bg-white text-noche-900 rounded-l-2xl font-semibold shadow-md'
                              : 'w-[calc(100%-1rem)] rounded-2xl bg-white/[0.045] hover:bg-white/[0.1] border border-white/10 text-slate-200'
                          }`}
                        >
                          <Icon
                            className={`size-5 shrink-0 ${
                              isActive ? 'text-blue-600' : 'text-sky-400'
                            }`}
                            aria-hidden="true"
                          />
                          <div className="min-w-0">
                            <div className="text-sm leading-tight truncate">{item.label}</div>
                            <div
                              className={`text-xs truncate ${
                                isActive ? 'text-slate-600 font-medium' : 'text-slate-400'
                              }`}
                            >
                              {item.subtitle}
                            </div>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </nav>
            </div>

            {/* Estado compacto de red + acceso rápido silencio + marca oficial pey/CoDi */}
            <div className="pr-4 pt-5 space-y-3">
              <div className="rounded-2xl bg-white/[0.05] border border-white/10 px-3.5 py-2.5 flex items-center justify-between gap-2">
                <div
                  role="status"
                  aria-live="polite"
                  className="flex items-center gap-2 text-xs min-w-0"
                >
                  {networkOnline ? (
                    <Wifi className="size-3.5 text-sky-400 shrink-0" aria-hidden="true" />
                  ) : (
                    <WifiOff className="size-3.5 text-rose-400 shrink-0" aria-hidden="true" />
                  )}
                  <span
                    className={`truncate ${
                      networkOnline ? 'text-slate-200' : 'text-rose-200 font-medium'
                    }`}
                  >
                    {networkOnline ? 'Conexión activa' : 'Sin conexión'}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={onToggleSound}
                  aria-label={soundEnabled ? 'Silenciar sonido de pago' : 'Activar sonido de pago'}
                  aria-pressed={soundEnabled}
                  title={soundEnabled ? 'Sonido activo (clic para silenciar)' : 'Sonido silenciado'}
                  className={`size-8 rounded-lg border flex items-center justify-center shrink-0 transition-[transform,background-color,border-color,color] duration-150 ease-out active:scale-95 ${
                    soundEnabled
                      ? 'bg-sky-500/20 text-sky-200 border-sky-400/35 hover:bg-sky-500/25'
                      : 'bg-white/10 text-slate-300 border-white/15 hover:bg-white/15'
                  }`}
                >
                  {soundEnabled ? (
                    <Volume2 className="size-3.5" aria-hidden="true" />
                  ) : (
                    <VolumeX className="size-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>

              <div className="rounded-2xl bg-white/[0.04] border border-white/10 px-3.5 py-3 space-y-2">
                <img
                  src="/brand/pey-codi-oscuro.svg"
                  alt="pey y CoDi"
                  className="h-6 w-auto opacity-95"
                />
                <p className="text-xs text-slate-400 leading-snug">
                  Impulsado por CoDi vía el API de pey
                </p>
              </div>
            </div>
          </div>

          {/* Riel blanco conectado al estilo Glassy Sidebar V10 */}
          <div className="w-12 bg-white text-noche-900 flex flex-col items-center justify-between py-5 shrink-0">
            <div className="flex flex-col items-center gap-3">
              <div
                aria-hidden="true"
                className="size-8 rounded-xl bg-blue-600 text-white flex items-center justify-center font-bold text-xs shadow-sm"
              >
                CV
              </div>
              <div className="flex flex-col items-center gap-1.5 pt-1">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeRoute === item.id;
                  return (
                    <button
                      key={`rail-${item.id}`}
                      type="button"
                      onClick={() => onNavigate(item.path)}
                      aria-label={item.label}
                      title={item.label}
                      className={`size-8 rounded-lg flex items-center justify-center transition-[transform,background-color,color] duration-150 ease-out active:scale-95 ${
                        isActive
                          ? 'bg-blue-50 text-blue-600'
                          : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                      }`}
                    >
                      <Icon className="size-4" aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            </div>
            <div
              aria-hidden="true"
              className="text-[10px] font-bold text-slate-500 uppercase select-none"
              style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}
            >
              {activeItem.mobileLabel}
            </div>
          </div>
        </div>
      </aside>

      {/* Cabecera compacta móvil con soporte safe-area */}
      <header className="lg:hidden sticky top-0 z-30 bg-noche-900/95 backdrop-blur-md border-b border-white/10 px-4 pb-3 safe-top print:hidden">
        <div className="flex items-center justify-between gap-2 max-w-2xl mx-auto">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="size-9 rounded-xl bg-blue-500/20 border border-sky-400/35 flex items-center justify-center shrink-0">
              <ShieldCheck className="size-5 text-sky-400" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-white leading-tight">CajaViva</div>
              <div className="text-[11px] text-slate-300 leading-tight">
                Impulsado por CoDi vía el API de pey
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              role="status"
              aria-live="polite"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium border ${
                networkOnline
                  ? 'bg-sky-500/15 text-sky-200 border-sky-400/35'
                  : 'bg-rose-500/15 text-rose-200 border-rose-400/30'
              }`}
            >
              {networkOnline ? (
                <Wifi className="size-3.5" aria-hidden="true" />
              ) : (
                <WifiOff className="size-3.5" aria-hidden="true" />
              )}
              {networkOnline ? 'En línea' : 'Sin red'}
            </span>
            <button
              type="button"
              onClick={onToggleSound}
              aria-label={soundEnabled ? 'Silenciar sonido de pago' : 'Activar sonido de pago'}
              aria-pressed={soundEnabled}
              className={`size-10 rounded-xl border flex items-center justify-center touch-manipulation transition-[transform,background-color,border-color] duration-150 ease-out active:scale-95 ${
                soundEnabled
                  ? 'bg-sky-500/20 text-sky-200 border-sky-400/35'
                  : 'bg-white/10 text-slate-300 border-white/15'
              }`}
            >
              {soundEnabled ? (
                <Volume2 className="size-4" aria-hidden="true" />
              ) : (
                <VolumeX className="size-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Navegación inferior móvil (4 pestañas limpias, touch targets >= 48px, safe-area) */}
      <nav
        aria-label="Navegación móvil"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-noche-950/95 backdrop-blur-lg border-t border-white/15 px-3 pt-2 safe-bottom print:hidden"
      >
        <ul className="grid grid-cols-4 gap-1.5 max-w-md mx-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeRoute === item.id;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => onNavigate(item.path)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`w-full min-h-[48px] flex flex-col items-center justify-center py-2 px-1.5 rounded-xl text-xs font-semibold touch-manipulation transition-[transform,background-color,color] duration-150 ease-out active:scale-[0.97] ${
                    isActive
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  <Icon className="size-4 mb-1" aria-hidden="true" />
                  <span className="truncate max-w-full leading-none">{item.mobileLabel}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
