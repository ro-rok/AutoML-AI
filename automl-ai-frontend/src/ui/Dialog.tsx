import { useEffect, useRef, type ReactNode } from 'react';

/** Native modal dialog: focus moves in, Escape closes it, and focus returns to what opened it. */
export function Dialog({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    const opener = document.activeElement as HTMLElement | null;
    el.showModal();
    el.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    return () => {
      el.close();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="dlg"
      aria-label={label}
      onCancel={(e) => (e.preventDefault(), onClose())}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      {children}
    </dialog>
  );
}

export function Confirm(p: { title: string; body: string; yes: string; onYes: () => void; onClose: () => void }) {
  return (
    <Dialog label={p.title} onClose={p.onClose}>
      <h2>{p.title}</h2>
      <p>{p.body}</p>
      <div className="row">
        <button type="button" className="btn" onClick={p.onClose} data-autofocus>
          Cancel
        </button>
        <button type="button" className="btn is-primary" onClick={() => (p.onClose(), p.onYes())}>
          {p.yes}
        </button>
      </div>
    </Dialog>
  );
}
