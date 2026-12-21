/**
 * Run one action so that it gives the same ids and codes wherever it runs. The device does it
 * straight away while offline; the server does it again when the connection is back. Because the
 * ids match, later offline work that points at them (check out the booking I just made) still fits.
 *
 * `fn` must be synchronous: the clock and id source are swapped only while it runs.
 */
import { setReplayAt } from './clock.js';
import { setIdSource } from './format.js';

export const validKey = (k) => typeof k === 'string' && /^[a-z0-9]{20,40}$/.test(k);

export function newKey() {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(b, (x) => (x % 36).toString(36)).join('');
}

export function replay({ key, at }, fn) {
  setReplayAt(at ?? null);
  setIdSource(key);
  try { return fn(); } finally { setReplayAt(null); setIdSource(null); }
}
