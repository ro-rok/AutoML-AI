import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { streamReply, toApiError } from '../api/client';
import { int, num, TYPE_LABEL } from '../data/format';
import type { ColumnInfo } from '../data/types';

export interface Message {
  id: string;
  role: 'user' | 'bot';
  text: string;
  status: 'waiting' | 'done' | 'stopped' | 'failed';
  about?: string;
  error?: string;
}
interface Assistant {
  open: boolean;
  sessionId: string | null;
  messages: Message[];
  draft: string;
  about: string | null;
  setOpen(open: boolean): void;
  setDraft(draft: string): void;
  attach(column: string | null): void;
  /** `facts` are measured in the app and sent with the question, so the reply is about the table as it is now. */
  ask(p: {
    sessionId: string;
    step: string;
    text: string;
    column?: ColumnInfo;
    rows: number;
    target: string | null;
  }): Promise<void>;
  stop(): void;
  clear(): void;
  /** A conversation belongs to one dataset. */
  belongTo(sessionId: string | null): void;
}

export function factsAbout(c: ColumnInfo, rows: number) {
  const parts = [
    `${TYPE_LABEL[c.type]} column`,
    c.missing ? `${int(c.missing)} of ${int(rows)} values missing` : 'no missing values',
  ];
  if (c.mean !== undefined)
    parts.push(
      `mean ${num(c.mean)}, median ${num(c.median)}, range ${num(c.min)} to ${num(c.max)}, skew ${num(c.skew)}`,
    );
  else if (c.counts?.length)
    parts.push(
      `most common: ${c.counts
        .slice(0, 3)
        .map(([k, n]) => `${k} (${int(n)})`)
        .join(', ')}`,
    );
  return parts.join('; ');
}

let current: AbortController | null = null;
export const useAssistant = create<Assistant>()(
  persist(
    (set, get) => {
      const patch = (id: string, p: Partial<Message>) =>
        set((s) => ({ messages: s.messages.map((m) => (m.id === id ? { ...m, ...p } : m)) }));
      return {
        open: false,
        sessionId: null,
        messages: [],
        draft: '',
        about: null,
        setOpen: (open) => set({ open }),
        setDraft: (draft) => set({ draft }),
        attach: (about) => set({ about }),
        belongTo(sessionId) {
          if (get().sessionId === sessionId) return;
          current?.abort();
          set({ sessionId, messages: [], about: null });
        },
        async ask({ sessionId, step, text, column, rows, target }) {
          if (current || !text.trim()) return;
          const id = crypto.randomUUID();
          const ctl = (current = new AbortController());
          set((s) => ({
            draft: '',
            about: null,
            messages: [
              ...s.messages.slice(-60),
              { id: `${id}-q`, role: 'user', text: text.trim(), status: 'done', about: column?.name },
              { id, role: 'bot', text: '', status: 'waiting' },
            ],
          }));
          const facts = [
            `Table: ${int(rows)} rows.`,
            target && `Target: ${target}.`,
            column && `Column "${column.name}": ${factsAbout(column, rows)}.`,
          ]
            .filter(Boolean)
            .join(' ');
          try {
            await streamReply(sessionId, `${text.trim()}\n\n${facts}`, step, (t) => patch(id, { text: t }), ctl.signal);
            patch(id, { status: 'done' });
          } catch (e) {
            if (ctl.signal.aborted) patch(id, { status: 'stopped' });
            else
              patch(id, {
                status: 'failed',
                error:
                  toApiError(e).kind === 'server'
                    ? 'The assistant is not working on the server right now. Your data and steps are not affected.'
                    : toApiError(e).message,
              });
          } finally {
            if (current === ctl) current = null;
          }
        },
        stop: () => current?.abort(),
        clear() {
          current?.abort();
          set({ messages: [] });
        },
      };
    },
    {
      name: 'automl-assistant',
      version: 1,
      partialize: ({ open, sessionId, messages, draft }) => ({
        open,
        sessionId,
        draft,
        messages: messages.map((m) => (m.status === 'waiting' ? { ...m, status: 'stopped' as const } : m)),
      }),
    },
  ),
);
