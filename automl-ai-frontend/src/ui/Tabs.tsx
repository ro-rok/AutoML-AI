import type { KeyboardEvent, ReactNode } from 'react';

export function Tabs<K extends string>(p: {
  label: string;
  value: K;
  items: { key: K; label: ReactNode }[];
  onChange: (key: K) => void;
  panel: string;
}) {
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    const at = p.items.findIndex((x) => x.key === p.value);
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? p.items.length - 1
          : step
            ? (at + step + p.items.length) % p.items.length
            : -1;
    if (next < 0) return;
    e.preventDefault();
    p.onChange(p.items[next].key);
    (e.currentTarget.children[next] as HTMLElement).focus();
  };
  return (
    <div className="tabs" role="tablist" aria-label={p.label} onKeyDown={onKeyDown}>
      {p.items.map((x) => (
        <button
          key={x.key}
          type="button"
          role="tab"
          id={`${p.panel}-${x.key}`}
          aria-controls={p.panel}
          aria-selected={x.key === p.value}
          tabIndex={x.key === p.value ? 0 : -1}
          onClick={() => p.onChange(x.key)}
        >
          {x.label}
        </button>
      ))}
    </div>
  );
}
