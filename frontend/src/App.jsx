import React, { useCallback, useEffect, useState } from 'react';
import { api, setCsrfToken } from './api/client';
import { useVoiceAlert } from './hooks/useVoiceAlert';
import GlassSidebar from './components/GlassSidebar';
import QuickPOS from './components/QuickPOS';
import SplitBill from './components/SplitBill';
import OrderHistory from './components/OrderHistory';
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
  const [health, setHealth] = useState(null);
  const [kpis, setKpis] = useState(null);
  const [recentOrders, setRecentOrders] = useState([]);
  const [authSession, setAuthSession] = useState(null);
  const [networkOnline, setNetworkOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const { enabled: voiceEnabled, toggleVoice, announcePayment, speakText } = useVoiceAlert();
  const isPublicCustomerRoute = route.view === 'verificar' || route.view === 'pay';

  const navigate = useCallback((fullUrlOrPath) => {
    const urlObj = new URL(fullUrlOrPath, window.location.origin);
    const nextFull = `${urlObj.pathname}${urlObj.search}`;
    if (`${window.location.pathname}${window.location.search}` !== nextFull) {
      window.history.pushState({}, '', nextFull);
    }
    setRoute(parseLocation(urlObj.pathname, urlObj.search));
  }, []);

  useEffect(() => {
    const onPopState = () =>
      setRoute(parseLocation(window.location.pathname, window.location.search));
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
      // Mantiene ultimo estado conocido ante microcorte
    }
  }, []);

  // Las rutas publicas de clientes (/pay y /verificar) jamas consultan sesion ni ventas del comercio
  useEffect(() => {
    if (!isPublicCustomerRoute) {
      refreshSystemStatus();
    }
  }, [isPublicCustomerRoute, refreshSystemStatus]);

  if (route.view === 'verificar') {
    return (
      <VerifyReceipt
        initialFolio={route.folio}
        querySearch={route.search}
        onBackToPOS={() => navigate('/caja')}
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
    <div className="min-h-screen flex flex-col lg:flex-row">
      <GlassSidebar
        activeRoute={route.view}
        onNavigate={navigate}
        voiceEnabled={voiceEnabled}
        onToggleVoice={toggleVoice}
        onTestVoice={() => speakText('Aviso por voz listo en CajaViva', true)}
        networkOnline={networkOnline}
      />

      <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 pt-5 pb-24 lg:py-7">
        <div className="max-w-6xl mx-auto space-y-6">
          {health && !health.pey_configured && (
            <div className="rounded-2xl bg-amber-500/15 border border-amber-400/35 px-4 py-3 text-xs text-amber-100">
              La cuenta de cobro CoDi aun no esta conectada en el servidor.
            </div>
          )}

          {health && health.pey_configured && !health.webhook_secret_configured && (
            <div className="rounded-2xl bg-amber-500/15 border border-amber-400/35 px-4 py-3 text-xs text-amber-100">
              Las confirmaciones automaticas requieren configurar el secreto de webhook en el servidor.
            </div>
          )}

          {route.view === 'caja' && (
            <QuickPOS
              activeOrderId={activePosOrderId}
              recentOrders={recentOrders}
              onSelectOrderId={setActivePosOrderId}
              onInspectOrder={handleInspectOrder}
              onPaymentConfirmedVoice={announcePayment}
              onOpenVerify={handleOpenVerify}
              onRefreshKpis={refreshSystemStatus}
            />
          )}

          {route.view === 'split' && (
            <SplitBill
              activeSplitOrderId={activeSplitOrderId}
              onSelectSplitOrderId={setActiveSplitOrderId}
              onPaymentConfirmedVoice={announcePayment}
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
            />
          )}
        </div>
      </main>
    </div>
  );
}
