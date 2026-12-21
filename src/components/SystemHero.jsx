'use client';
import { Link } from '../lib/router';

/**
 * The banner at the top of each system (CRM, ERM, Staff Management): what it is, and a tile for
 * each part of it. Tiles with `to` go to another page; tiles with `onClick` switch tabs here.
 * The caller decides which tiles a role may see.
 */
export default function SystemHero({ kicker, title, text, mods, actions, tone = '' }) {
  return (
    <section className={`erm-hero ${tone}`}>
      <div className="erm-hero-top">
        <div className="erm-hero-text">
          <span className="erm-kicker">{kicker}</span>
          <h1>{title}</h1>
          {text && <p>{text}</p>}
        </div>
        {actions && <div className="erm-actions">{actions}</div>}
      </div>
      {mods?.length > 0 && (
        <div className="erm-mods">
          {mods.map((m) => {
            const I = m.icon;
            const body = <><span className="erm-ico"><I size={18} /></span><span><b>{m.label}</b>{m.sub && <small>{m.sub}</small>}</span>{m.count > 0 && <span className="erm-count">{m.count}</span>}</>;
            return m.to
              ? <Link key={m.label} to={m.to} className={`erm-mod ${m.on ? 'on' : ''}`}>{body}</Link>
              : <button key={m.label} type="button" className={`erm-mod ${m.on ? 'on' : ''}`} onClick={m.onClick} aria-pressed={!!m.on}>{body}</button>;
          })}
        </div>
      )}
    </section>
  );
}
