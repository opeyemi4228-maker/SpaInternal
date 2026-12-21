'use client';
import { Suspense, useEffect } from 'react';
import { StoreProvider, useStore } from '../src/store/store';
import { PinPrompt } from '../src/components/ui';
import Layout from '../src/components/Layout';
import Login from '../src/views/Login';

const Boot = () => <div className="boot">Loading ESB Brand…</div>;

/** Loads the session, then shows the sign-in page or the signed-in shell around the current screen. */
export default function Providers({ children }) {
  // Keep the screens on this device so the app opens without a connection (not while developing: code changes constantly).
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready).then((r) => r.active?.postMessage('refresh')).catch(() => {});
  }, []);
  return (
    <StoreProvider>
      <Gate>{children}</Gate>
    </StoreProvider>
  );
}

/** Shown when the server answers but can't work (e.g. no database connected on Vercel). */
function Unavailable({ message }) {
  return (
    <div className="boot" role="alert" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, textAlign: 'center', padding: 24 }}>
      <b style={{ fontSize: 18, color: 'var(--ink)' }}>ESB Brand can’t start right now</b>
      <span style={{ maxWidth: 460, lineHeight: 1.6 }}>{message}</span>
      <button className="btn primary" onClick={() => window.location.reload()}>Try again</button>
    </div>
  );
}

function Gate({ children }) {
  const { phase, notice } = useStore();
  if (phase === 'loading') return <Boot />;
  if (phase === 'error') return <Unavailable message={notice} />;
  if (phase === 'login') return <Login />;
  return (
    <>
      <Suspense fallback={<Boot />}>
        <Layout>{children}</Layout>
      </Suspense>
      <PinPrompt />
    </>
  );
}
