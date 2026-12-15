'use client';
import { Navigate } from '../src/lib/router';

/** Unknown addresses go back to the dashboard. */
export default function NotFound() {
  return <Navigate to="/" replace />;
}
