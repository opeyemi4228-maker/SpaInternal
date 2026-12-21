'use client';
import { Gift, Handshake, HeartPulse, MessageCircle, Phone, ShoppingBag, Users } from 'lucide-react';
import { useStore } from '../store/store';
import { can } from '../lib/permissions';
import { useAlerts } from '../lib/selectors';
import SystemHero from './SystemHero';

/** CRM header, shared by Sales Pipeline, Clients & Loyalty and Follow-ups & Marketing. */
export default function CrmHero({ current, title, text, actions, pipelineSub }) {
  const { role } = useStore();
  const { counts } = useAlerts();
  const mods = [
    (can(role, 'leads') || role === 'sales') && { to: '/sales', icon: Handshake, label: 'Sales pipeline', sub: pipelineSub || 'Leads, client owners, targets' },
    can(role, 'clients') && { to: '/clients', icon: Users, label: 'Clients & loyalty', sub: 'Profiles, visit rhythm, tiers, points' },
    can(role, 'progress') && { to: '/progress', icon: HeartPulse, label: 'Client progress', sub: 'Treatment plans, results, photos' },
    can(role, 'marketing') && { to: '/marketing', icon: Phone, label: 'Follow-ups & call list', sub: 'Thank-yous, reminders, win-backs' },
    can(role, 'inbox') && { to: '/inbox', icon: MessageCircle, label: 'WhatsApp inbox', sub: 'Every client conversation', count: counts.inbox },
    can(role, 'memberships') && { to: '/memberships', icon: Gift, label: 'Memberships & gifts', sub: 'Packages, gift cards, credit' },
    can(role, 'orders') && { to: '/orders', icon: ShoppingBag, label: 'Online orders', sub: 'Shop orders to pack and send', count: counts.orders },
  ].filter(Boolean).map((m) => ({ ...m, on: m.to === current }));
  return <SystemHero tone="crm" kicker="CRM System" title={title} text={text} actions={actions} mods={mods} />;
}
