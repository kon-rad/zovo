import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

const STORAGE_KEY = 'zovo.appearance.v1';

const GROUPS = [
  { key: 'space', label: 'Spacing', choices: ['compact', 'standard', 'relaxed'] },
  { key: 'size', label: 'Font size', choices: ['small', 'medium', 'large'] },
  { key: 'font', label: 'Font', choices: ['default', 'serif', 'mono'] },
  { key: 'palette', label: 'Color palette', choices: ['zovo', 'modern', 'solarized'] },
  { key: 'theme', label: 'Theme', choices: ['light', 'dark', 'system'] },
] as const;

type Group = typeof GROUPS[number];
type Preferences = { [G in Group as G['key']]: G['choices'][number] };

const DEFAULTS: Preferences = { space: 'standard', size: 'medium', theme: 'system', font: 'default', palette: 'zovo' };

function readPreferences(): Preferences {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (!saved || typeof saved !== 'object') return DEFAULTS;
    const { space, size, theme, font, palette } = saved as Record<string, unknown>;
    return {
      font: font === 'serif' || font === 'mono' ? font : DEFAULTS.font,
      palette: palette === 'modern' || palette === 'solarized' ? palette : DEFAULTS.palette,
      space: space === 'compact' || space === 'relaxed' ? space : DEFAULTS.space,
      size: size === 'small' || size === 'large' ? size : DEFAULTS.size,
      theme: theme === 'light' || theme === 'dark' ? theme : DEFAULTS.theme,
    };
  } catch {
    return DEFAULTS;
  }
}

export function useAppearance() {
  const [preferences, setPreferences] = useState(readPreferences);
  const [sessionOnly, setSessionOnly] = useState(false);

  useLayoutEffect(() => {
    Object.assign(document.documentElement.dataset, preferences);
  }, [preferences]);

  function update(next: Preferences): void {
    setPreferences(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
        ...next,
        font: next.font === DEFAULTS.font ? undefined : next.font,
        palette: next.palette === DEFAULTS.palette ? undefined : next.palette,
      }));
      setSessionOnly(false);
    } catch {
      setSessionOnly(true);
    }
  }

  return { preferences, sessionOnly, update };
}

export default function Appearance({ preferences, sessionOnly, update, inline = false }: ReturnType<typeof useAppearance> & { inline?: boolean }) {
  const [open, setOpen] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();

  useLayoutEffect(() => {
    if (open) wrapper.current?.querySelector<HTMLInputElement>('input:checked')?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent): void {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);

  function close(): void {
    setOpen(false);
    trigger.current?.focus();
  }

  return (
    <div
      className="appearance"
      ref={wrapper}
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      {!inline && <button
        ref={trigger}
        type="button"
        className="appearance-control"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        Appearance
      </button>}
      <section id={id} aria-labelledby={`${id}-title`} role="group" className="appearance-panel" hidden={!inline && !open}>
        <h2 id={`${id}-title`}>Appearance</h2>
        {GROUPS.map(({ key, label, choices }) => (
          <fieldset key={key}>
            <legend>{label}</legend>
            <div className="appearance-choices">
              {choices.map((choice) => (
                <label key={choice}>
                  <input
                    className="sr-only"
                    type="radio"
                    name={`${id}-${key}`}
                    checked={preferences[key] === choice}
                    onChange={() => update({ ...preferences, [key]: choice })}
                  />
                  <span data-font={key === 'font' ? choice : undefined}>
                    {key === 'palette' && <i aria-hidden className={`palette-dot ${choice}`} />}
                    {choice.charAt(0).toUpperCase() + choice.slice(1)}</span>
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        <div className="appearance-actions">
          <button type="button" className="appearance-control" onClick={() => update(DEFAULTS)}>Reset defaults</button>
          {!inline && <button type="button" className="appearance-control appearance-primary" onClick={close}>Done</button>}
        </div>
        {sessionOnly && <p role="status">Preferences apply to this session only.</p>}
      </section>
    </div>
  );
}
