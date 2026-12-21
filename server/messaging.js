/**
 * Delivers queued follow-up messages.
 *
 *   SMS:   Termii (Nigerian SMS gateway).  TERMII_API_KEY, TERMII_SENDER_ID (approved sender name, default "ESBBrand")
 *   Email: Resend.                         RESEND_API_KEY, EMAIL_FROM (e.g. "ESB Brand <hello@esbbrand.ng>")
 *
 * When a channel has no keys, its messages are marked "logged": recorded on the client's
 * history but not delivered. Nothing pretends to have been sent.
 */
export function providers() {
  return {
    sms: !!process.env.TERMII_API_KEY,
    email: !!(process.env.RESEND_API_KEY && process.env.EMAIL_FROM),
  };
}

/** Termii wants the number in international format without '+', e.g. 2348031234567. */
export function toTermiiNumber(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.startsWith('0') && d.length === 11) d = `234${d.slice(1)}`;
  if (d.length === 10) d = `234${d}`;
  return d;
}

async function post(url, body, headers = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10000);
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: ctrl.signal });
    const text = await r.text();
    let data = null;
    try { data = JSON.parse(text); } catch { /* not JSON */ }
    if (!r.ok) throw new Error(data?.message || data?.error?.message || data?.name || `HTTP ${r.status}`);
    return data ?? {};
  } finally { clearTimeout(t); }
}

/** Send one message. Resolves to { status: 'sent' | 'failed' | 'logged', providerId?, error? }. */
export async function deliver(msg) {
  const p = providers();
  if (!p[msg.channel]) return { status: 'logged' };
  try {
    if (msg.channel === 'sms') {
      const to = toTermiiNumber(msg.to);
      if (to.length < 12) return { status: 'failed', error: 'Invalid phone number' };
      const data = await post('https://api.ng.termii.com/api/sms/send', {
        api_key: process.env.TERMII_API_KEY, to, from: process.env.TERMII_SENDER_ID || 'ESBBrand', sms: msg.text, type: 'plain', channel: 'generic',
      });
      return { status: 'sent', providerId: data.message_id ? String(data.message_id) : null };
    }
    if (msg.channel === 'email') {
      const data = await post('https://api.resend.com/emails', {
        from: process.env.EMAIL_FROM, to: [msg.to], subject: msg.subject || 'ESB Brand', text: msg.text,
      }, { Authorization: `Bearer ${process.env.RESEND_API_KEY}` });
      return { status: 'sent', providerId: data.id ?? null };
    }
    return { status: 'failed', error: `Unknown channel ${msg.channel}` };
  } catch (e) {
    return { status: 'failed', error: String(e.message || e).slice(0, 200) };
  }
}
