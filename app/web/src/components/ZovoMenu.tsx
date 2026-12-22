import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';

export function ZovoLinks({ mobile = false }: { mobile?: boolean }) {
  return <nav aria-label="Zovo" className="zovo-links">
    {!mobile && <Link to="/settings">Settings</Link>}
    {!mobile && <Link to="/settings/plugins">Plugins</Link>}
    <Link to="/config">Config</Link>
    <a href="https://github.com/kon-rad/zovo" target="_blank" rel="noreferrer">GitHub</a>
    <a href="https://kon-rad.github.io/zovo/" target="_blank" rel="noreferrer">{mobile ? 'Zovo Docs' : 'Docs'}</a>
  </nav>;
}

export function ZovoMenu() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const location = useLocation();
  useEffect(() => setOpen(false), [location]);
  useEffect(() => {
    if (!open) return;
    function outside(e: Event) {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [open]);
  return <div className="relative hidden md:block" ref={root} onKeyDown={e => {
    if (e.key === 'Escape') { setOpen(false); button.current?.focus(); }
  }}>
    <button ref={button} type="button" className="appearance-control" aria-label="Zovo menu"
      aria-expanded={open} onClick={() => setOpen(!open)}>
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
        <path d="M2 4h16M2 10h16M2 16h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
      </svg>
    </button>
    {open && <div className="zovo-dropdown" onClick={() => setOpen(false)}><ZovoLinks /></div>}
  </div>;
}
