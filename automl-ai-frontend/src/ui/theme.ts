import { create } from 'zustand';

export type Theme = 'dark' | 'light';
const KEY = 'automl-theme';

/** index.html sets the first value before anything is drawn, so nothing flashes. */
export const useTheme = create<{ theme: Theme; toggle: () => void }>((set, get) => ({
  theme: document.documentElement.dataset.theme === 'light' ? 'light' : 'dark',
  toggle() {
    const theme = get().theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      /* storage blocked: the choice lasts until the page closes */
    }
    set({ theme });
  },
}));
