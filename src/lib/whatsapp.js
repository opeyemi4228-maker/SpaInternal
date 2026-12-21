import { useMemo } from 'react';
import { useStore } from '../store/store';

/**
 * ESB has no WhatsApp Business connection, so nothing can be sent for you.
 * These helpers open WhatsApp with the message already typed. Pressing send there is the last step.
 */
export function waNumber(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.startsWith('0') && d.length === 11) d = `234${d.slice(1)}`;
  else if (d.length === 10) d = `234${d}`;
  return d.length >= 11 ? d : '';
}

export function openWhatsApp(phone, text) {
  const n = waNumber(phone);
  if (!n) return false;
  window.open(`https://wa.me/${n}${text ? `?text=${encodeURIComponent(text)}` : ''}`, '_blank', 'noopener');
  return true;
}

export const hello = (client, text) => `Hello ${client.name.split(' ')[0]}, ${text}`;

export function useWhatsApp() {
  const { run, toast } = useStore();
  return useMemo(() => {
    /** Open the chat with the message typed, and keep a note of it on the client's history. */
    const write = (client, text, about = {}) => {
      if (!client) return false;
      if (!openWhatsApp(client.phone, text)) { toast(`${client.name.split(' ')[0]} has no WhatsApp number. Add it on their profile first.`, 'error'); return false; }
      if (text) run('message.log', { clientId: client.id, text, ...about });
      return true;
    };
    /** Say what happened, with a button to tell the client about it. */
    const offer = (done, client, text, about) => toast(done, 'ok', client && waNumber(client.phone) ? { label: 'Tell them on WhatsApp', onClick: () => write(client, text, about) } : undefined);
    return { write, offer };
  }, [run, toast]);
}
