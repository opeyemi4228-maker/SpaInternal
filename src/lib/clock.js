import { isoDate } from './format.js';

/** Business hours (minutes from midnight). */
export const OPEN = 9 * 60;
export const CLOSE = 21 * 60;

/** Current timestamp. One place to change if the server clock ever needs an offset. */
export function nowTs() {
  return Date.now();
}

export function getNow() {
  const ts = nowTs();
  const d = new Date(ts);
  return { today: isoDate(d), mins: d.getHours() * 60 + d.getMinutes(), ts };
}
