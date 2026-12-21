'use client';
import { useMemo } from 'react';
import { useStore } from '../store/store';
import { clientIndex } from './crm.js';

/** Rhythm, segment, 12-month spend and tier for every client the user can see. */
export function useClientIndex() {
  const { state, now } = useStore();
  return useMemo(() => clientIndex(state, now.today), [state.clients, state.bookings, state.sales, state.settings, now.today]); // eslint-disable-line react-hooks/exhaustive-deps
}
