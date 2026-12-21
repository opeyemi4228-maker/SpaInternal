/** Business hours (minutes from midnight). */
export const OPEN = 9 * 60;
export const CLOSE = 21 * 60;

/** All branches are in Lagos. Servers (Vercel runs on UTC) and browsers anywhere agree on the business day. */
export const TIME_ZONE = 'Africa/Lagos';
const FMT = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** While offline work is being replayed, "now" is the moment it was actually done (see lib/replay.js). */
let replayAt = null;
export const setReplayAt = (ts) => { replayAt = ts; };

/** Current timestamp. One place to change if the server clock ever needs an offset. */
export function nowTs() {
  return replayAt ?? Date.now();
}

export function getNow() {
  const ts = nowTs();
  const p = Object.fromEntries(FMT.formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
  return { today: `${p.year}-${p.month}-${p.day}`, mins: Number(p.hour) * 60 + Number(p.minute), ts };
}
