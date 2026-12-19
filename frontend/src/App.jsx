import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { api, setCsrfToken } from './api/client';
import { usePaymentSound } from './hooks/usePaymentSound';
import GlassSidebar from './components/GlassSidebar';
import QuickPOS from './components/QuickPOS';
import SplitBill from './components/SplitBill';
import OrderHistory from './components/OrderHistory';
import SettingsView from './components/SettingsView';
import AdminConsole from './components/AdminConsole';
import VerifyReceipt from './components/VerifyReceipt';
import PublicPayView from './components/PublicPayView';

function parseLocation(pathname, search = '') {
  const clean = pathname.replace(/\/+$/, '') || '/caja';
  if (clean.startsWith('/verificar/')) {
    return {
      view: 'verificar',
      folio: decodeURIComponent(clean.slice('/verificar/'.length)),
      search
    };
  }
  if (clean === '/verificar') {
    return { view: 'verificar', folio: '', search };
  }
  if (clean.startsWith('/pay/')) {
    return { view: 'pay', paymentId: decodeURIComponent(clean.slice('/pay/'.length)), search };
  }
  if (clean === '/admin' || clean === '/seguridad' || clean === '/webhooks') {
    return { view: 'admin', search };
  }
  if (clean === '/ajustes' || clean === '/configuracion') return { view: 'ajustes', search };
  if (clean === '/split') return { view: 'split', search };
  if (clean === '/historial') return { view: 'historial', search };
  return { view: 'caja', search };
}

export default function App() {
  const [route, setRoute] = useState(() =>
    parseLocation(window.location.pathname, window.location.search)
  );
  const [activePosOrderId, setActivePosOrderId] = useState(null);
  const [activeSplitOrderId, setActiveSplitOrderId] = useState(null);
  const [openedVerifyFromPOS, setOpenedVerifyFromPOS] = useState(false);
  const [health, setHealth] = useState(null);
  const [kpis, setKpis] = useState(null);
  const [recentOrders, setRecentOrders] = useState([]);
  const [authSession, setAuthSession] = useState(null);
  const [networkOnline, setNetworkOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const { enabled: soundEnabled, toggleSound, playPaymentSound, playTestSound } = usePaymentSound();
  const isPublicCustomerRoute = route.view === 'verificar' || route.view === 'pay';

  const navigate = useCallback((fullUrlOrPath) => {
    const urlObj = new URL(fullUrlOrPath, window.location.origin);
    const nextFull = `${urlObj.pathname}${urlObj.search}`;
    if (`${window.location.pathname}${window.location.search}` !== nextFull) {
      window.history.pushState({}, '', nextFull);
    }
    const parsed = parseLocation(urlObj.pathname, urlObj.search);
    if (parsed.view !== 'verificar') {
      setOpenedVerifyFromPOS(false);
    }
    setRoute(parsed);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const parsed = parseLocation(window.location.pathname, window.location.search);
      if (parsed.view !== 'verificar') {
        setOpenedVerifyFromPOS(false);
      }
      setRoute(parsed);
    };
    const onOnline = () => setNetworkOnline(true);
    const onOffline = () => setNetworkOnline(false);

    window.addEventListener('popstate', onPopState);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const refreshSystemStatus = useCallback(async () => {
    try {
      const [sess, h] = await Promise.all([api.getSession(), api.getHealth()]);
      setAuthSession(sess);
      if (sess?.csrf_token) setCsrfToken(sess.csrf_token);
      setHealth(h);

      if (!sess?.require_auth_for_pos || sess?.authenticated) {
        const [k, latest] = await Promise.all([api.getKpis(), api.listOrders('TODOS', 6)]);
        setKpis(k);
        setRecentOrders(latest || []);
      }
    } catch {
      // Mantiene último estado conocido ante microcorte
    }
  }, []);

  // Las rutas públicas de clientes (/pay y /verificar) jamás consultan sesión ni ventas del comercio
  useEffect(() => {
    if (!isPublicCustomerRoute) {
      refreshSystemStatus();
    }
  }, [isPublicCustomerRoute, refreshSystemStatus]);

  if (route.view === 'verificar') {
    const canReturnToPOS = openedVerifyFromPOS || Boolean(authSession?.authenticated);
    return (
      <VerifyReceipt
        initialFolio={route.folio}
        querySearch={route.search}
        onBackToPOS={canReturnToPOS ? () => navigate('/caja') : null}
      />
    );
  }

  if (route.view === 'pay') {
    return <PublicPayView paymentId={route.paymentId} />;
  }

  if (route.view === 'admin') {
    return (
      <AdminConsole
        authSession={authSession}
        onAuthChanged={(nextSess) => {
          setAuthSession(nextSess);
          refreshSystemStatus();
        }}
        onBackToPOS={() => navigate('/caja')}
      />
    );
  }

  const handleOpenVerify = (verifyPathOrFolio) => {
    setOpenedVerifyFromPOS(true);
    if (verifyPathOrFolio.startsWith('/verificar/')) {
      navigate(verifyPathOrFolio);
    } else {
      navigate(`/verificar/${encodeURIComponent(verifyPathOrFolio)}`);
    }
  };

  const handleInspectOrder = (ord) => {
    if (ord.split_count > 1) {
      setActiveSplitOrderId(ord.id);
      navigate('/split');
    } else {
      setActivePosOrderId(ord.id);
      navigate('/caja');
    }
  };

  const posLocked = Boolean(authSession?.require_auth_for_pos && !authSession?.authenticated);
  if (posLocked) {
    return (
      <AdminConsole
        authSession={authSession}
        onAuthChanged={(nextSess) => {
          setAuthSession(nextSess);
          refreshSystemStatus();
        }}
        onBackToPOS={() => navigate('/caja')}
      />
    );
  }

  return (
    <div className="min-h-dvh flex flex-col lg:flex-row">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-xl focus:bg-blue-600 focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg"
      >
        Saltar al contenido principal
      </a>

      <GlassSidebar
        activeRoute={route.view}
        onNavigate={navigate}
        soundEnabled={soundEnabled}
        onToggleSound={toggleSound}
        networkOnline={networkOnline}
      />

      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 pt-5 pb-28 lg:py-7 focus:outline-none"
      >
        <div className="max-w-6xl mx-auto space-y-5">
          {!networkOnline && (
            <div
              role="alert"
              className="rounded-2xl bg-rose-500/15 border border-rose-400/35 px-4 py-3 text-xs text-rose-100 flex items-center gap-2.5"
            >
              <AlertTriangle className="size-4 text-rose-300 shrink-0" aria-hidden="true" />
              <span>Sin conexión a internet. Verifica tu señal para generar o confirmar cobros CoDi.</span>
            </div>
          )}

          {health && !health.pey_configured && (
            <div
              role="status"
              className="rounded-2xl bg-amber-500/15 border border-amber-400/35 px-4 py-3 text-xs text-amber-100 flex items-center gap-2.5"
            >
              <AlertTriangle className="size-4 text-amber-300 shrink-0" aria-hidden="true" />
              <span>La cuenta de cobro CoDi aún no está conectada en el servidor.</span>
            </div>
          )}

          {health && health.pey_configured && !health.webhook_secret_configured && (
            <div
              role="status"
              className="rounded-2xl bg-amber-500/15 border border-amber-400/35 px-4 py-3 text-xs text-amber-100 flex items-center gap-2.5"
            >
              <AlertTriangle className="size-4 text-amber-300 shrink-0" aria-hidden="true" />
              <span>
                Las confirmaciones automáticas requieren configurar el secreto de webhook en el servidor.
              </span>
            </div>
          )}

          <div key={route.view} className="anim-entrada">
            {route.view === 'caja' && (
              <QuickPOS
                activeOrderId={activePosOrderId}
                recentOrders={recentOrders}
                onSelectOrderId={setActivePosOrderId}
                onInspectOrder={handleInspectOrder}
                onPaymentConfirmedSound={playPaymentSound}
                onOpenVerify={handleOpenVerify}
                onRefreshKpis={refreshSystemStatus}
              />
            )}

            {route.view === 'split' && (
              <SplitBill
                activeSplitOrderId={activeSplitOrderId}
                onSelectSplitOrderId={setActiveSplitOrderId}
                onPaymentConfirmedSound={playPaymentSound}
                onOpenVerify={handleOpenVerify}
                onRefreshKpis={refreshSystemStatus}
              />
            )}

            {route.view === 'historial' && (
              <OrderHistory
                kpis={kpis}
                authSession={authSession}
                onRefreshKpis={refreshSystemStatus}
                onInspectOrder={handleInspectOrder}
                onOpenVerify={handleOpenVerify}
                onGoToPOS={() => navigate('/caja')}
              />
            )}

            {route.view === 'ajustes' && (
              <SettingsView
                soundEnabled={soundEnabled}
                onToggleSound={toggleSound}
                onTestSound={playTestSound}
                networkOnline={networkOnline}
                health={health}
                authSession={authSession}
                onOpenAdmin={() => navigate('/admin')}
                onRefreshStatus={refreshSystemStatus}
              />
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
