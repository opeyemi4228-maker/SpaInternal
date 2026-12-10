import { BrowserRouter, Route, Routes, Navigate } from 'react-router-dom';
import { StoreProvider, useStore } from './store/store';
import { PinPrompt } from './components/ui';
import Login from './pages/Login';
import Layout from './components/Layout';
import Dashboard from './pages/Dashboard';
import Calendar from './pages/Calendar';
import FrontDesk from './pages/FrontDesk';
import Inbox from './pages/Inbox';
import Clients from './pages/Clients';
import Orders from './pages/Orders';
import Memberships from './pages/Memberships';
import Marketing from './pages/Marketing';
import Staff from './pages/Staff';
import Rooms from './pages/Rooms';
import Inventory from './pages/Inventory';
import Catalog from './pages/Catalog';
import Reports from './pages/Reports';
import Settings from './pages/Settings';

export default function App() {
  return (
    <StoreProvider>
      <Gate />
    </StoreProvider>
  );
}

function Gate() {
  const { phase } = useStore();
  if (phase === 'loading') return <div className="boot">Loading the spa…</div>;
  if (phase === 'login') return <Login />;
  return (
    <>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Dashboard />} />
            <Route path="calendar" element={<Calendar />} />
            <Route path="front-desk" element={<FrontDesk />} />
            <Route path="inbox" element={<Inbox />} />
            <Route path="clients" element={<Clients />} />
            <Route path="orders" element={<Orders />} />
            <Route path="memberships" element={<Memberships />} />
            <Route path="marketing" element={<Marketing />} />
            <Route path="staff" element={<Staff />} />
            <Route path="rooms" element={<Rooms />} />
            <Route path="inventory" element={<Inventory />} />
            <Route path="catalog" element={<Catalog />} />
            <Route path="reports" element={<Reports />} />
            <Route path="settings" element={<Settings />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
      <PinPrompt />
    </>
  );
}
