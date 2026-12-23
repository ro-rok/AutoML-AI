// The server sleeps when nobody uses it. This wakes it on arrival, keeps it awake while the page is in view, and says so while waiting.
import { useEffect } from 'react';
import { create } from 'zustand';
import { api } from '../api/client';

type Wake = 'unknown' | 'awake' | 'waking' | 'down';
const GIVE_UP_AFTER = 90_000;
const KEEP_ALIVE_EVERY = 10 * 60_000;

export const useServer = create<{ wake: Wake; check: () => Promise<void> }>((set, get) => {
  let running = false;
  return {
    wake: 'unknown',
    async check() {
      if (running) return;
      running = true;
      const start = Date.now();
      const slow = setTimeout(() => get().wake !== 'awake' && set({ wake: 'waking' }), 2500);
      try {
        for (;;) {
          try {
            await api.ping();
            set({ wake: 'awake' });
            return;
          } catch {
            if (Date.now() - start > GIVE_UP_AFTER) {
              set({ wake: 'down' });
              return;
            }
            set({ wake: 'waking' });
            await new Promise((r) => setTimeout(r, 2000));
          }
        }
      } finally {
        clearTimeout(slow);
        running = false;
      }
    },
  };
});

export function useKeepAwake() {
  const check = useServer((s) => s.check);
  useEffect(() => {
    void check();
    const inView = () => document.visibilityState === 'visible' && void check();
    const timer = setInterval(inView, KEEP_ALIVE_EVERY);
    document.addEventListener('visibilitychange', inView);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', inView);
    };
  }, [check]);
}
