import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export function StudioMenu<T extends string | number>({ label, trigger, options, value, onSelect }: {
  label: string; trigger?: ReactNode; options: readonly (readonly [T, string])[];
  value?: T; onSelect(value: T): void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  function close() {
    setOpen(false);
    button.current?.focus();
  }
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      close();
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape, true);
    const menu = root.current?.querySelector('[role=menu]');
    (menu?.querySelector<HTMLButtonElement>('[aria-checked=true]') ?? menu?.querySelector('button'))?.focus();
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape, true);
    };
  }, [open]);
  return <div className="wt-menu" ref={root} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <button className="wt-button" ref={button} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open}
      onClick={() => setOpen(!open)}>{trigger ?? label}<ChevronDown size={13} /></button>
    {open && <div role="menu" aria-label={label} onKeyDown={event => {
      const items = Array.from(event.currentTarget.querySelectorAll('button'));
      const index = items.indexOf(event.target as HTMLButtonElement);
      const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: items.length - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      items[(next + items.length) % items.length]?.focus();
    }}>
      {options.map(([key, text]) => <button key={key} role={value === undefined ? 'menuitem' : 'menuitemradio'}
        tabIndex={-1} aria-checked={value === undefined ? undefined : value === key}
        onClick={() => { close(); onSelect(key); }}>{text}{value === key && <Check size={13} />}</button>)}
    </div>}
  </div>;
}
