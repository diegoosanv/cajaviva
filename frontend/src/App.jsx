import React, { useCallback, useEffect, useState } from 'react';
import { api, setCsrfToken } from './api/client';
import { useVoiceAlert } from './hooks/useVoiceAlert';
import GlassSidebar from './components/GlassSidebar';
import QuickPOS from './components/QuickPOS';
import SplitBill from './components/SplitBill';
import OrderHistory from './components/OrderHistory';
import WebhookMonitor from './components/WebhookMonitor';
import AdminSecurityPanel from './components/AdminSecurityPanel';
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
  if (clean === '/split') return { view: 'split', search };
  if (clean === '/historial') return { view: 'historial', search };
  if (clean === '/webhooks') return { view: 'webhooks', search };
  if (clean === '/seguridad') return { view: 'seguridad', search };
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
        const k = await api.getKpis();
        setKpis(k);
      }
    } catch {
      // Mantiene ultimo estado conocido ante microcorte
    }
  }, []);

  // Las rutas publicas del cliente (/pay y /verificar) jamas consultan sesion ni KPIs del comercio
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

  return (
    <div className="min-h-screen flex flex-col lg:flex-row">
      <GlassSidebar
        activeRoute={route.view}
        onNavigate={navigate}
        voiceEnabled={voiceEnabled}
        onToggleVoice={toggleVoice}
        onTestVoice={() => speakText('Escudo anti estafas activo en CajaViva', true)}
        health={health}
        networkOnline={networkOnline}
      />

      <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 pt-5 pb-24 lg:py-7">
        <div className="max-w-6xl mx-auto space-y-6">
          {health && !health.pey_configured && (
            <div className="rounded-2xl bg-amber-500/15 border border-amber-400/35 px-4 py-3 text-xs text-amber-100 flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong>Modo preparacion local:</strong> Configura tus credenciales productivas de pey en el archivo{' '}
                <code className="font-mono text-amber-200">.env</code> del servidor para emitir cobros CoDi reales.
              </span>
              <span className="font-mono text-[11px] text-amber-300">Cero QRs simulados</span>
            </div>
          )}

          {health && health.pey_configured && !health.webhook_secret_configured && (
            <div className="rounded-2xl bg-amber-500/15 border border-amber-400/35 px-4 py-3 text-xs text-amber-100 flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong>Aviso de Webhook:</strong> La generacion de QR CoDi ya esta activa, pero falta registrar la URL del webhook en{' '}
                <code className="font-mono text-amber-200">portal.pey.mx</code> y guardar su secreto en el servidor para activar el aviso automatico en vivo. Mientras tanto puedes usar el boton de verificacion directa.
              </span>
              <span className="font-mono text-[11px] text-amber-300">Falta secreto webhook</span>
            </div>
          )}

          {posLocked && route.view !== 'seguridad' ? (
            <AdminSecurityPanel
              authSession={authSession}
              onAuthChanged={(nextSess) => {
                setAuthSession(nextSess);
                refreshSystemStatus();
              }}
            />
          ) : (
            <>
              {route.view === 'caja' && (
                <QuickPOS
                  activeOrderId={activePosOrderId}
                  onSelectOrderId={setActivePosOrderId}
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
                  onRequireAdmin={() => navigate('/seguridad')}
                  onRefreshKpis={refreshSystemStatus}
                  onInspectOrder={handleInspectOrder}
                  onOpenVerify={handleOpenVerify}
                />
              )}

              {route.view === 'webhooks' && (
                <WebhookMonitor
                  authSession={authSession}
                  onRequireAdmin={() => navigate('/seguridad')}
                />
              )}

              {route.view === 'seguridad' && (
                <AdminSecurityPanel
                  authSession={authSession}
                  onAuthChanged={(nextSess) => {
                    setAuthSession(nextSess);
                    refreshSystemStatus();
                  }}
                />
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
