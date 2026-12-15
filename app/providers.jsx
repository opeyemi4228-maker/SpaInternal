'use client';
import { Suspense } from 'react';
import { StoreProvider, useStore } from '../src/store/store';
import { PinPrompt } from '../src/components/ui';
import Layout from '../src/components/Layout';
import Login from '../src/views/Login';

const Boot = () => <div className="boot">Loading ESB Brand…</div>;

/** Loads the session, then shows the sign-in page or the signed-in shell around the current screen. */
export default function Providers({ children }) {
  return (
    <StoreProvider>
      <Gate>{children}</Gate>
    </StoreProvider>
  );
}

function Gate({ children }) {
  const { phase } = useStore();
  if (phase === 'loading') return <Boot />;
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
