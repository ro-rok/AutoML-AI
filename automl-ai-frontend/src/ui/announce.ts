let live: HTMLElement | null = null;
/** Polite status message for screen readers. */
export function announce(text: string) {
  if (!live) {
    live = document.createElement('div');
    live.setAttribute('role', 'status');
    live.className = 'vh';
    document.body.append(live);
  }
  live.textContent = '';
  setTimeout(() => {
    if (live) live.textContent = text;
  }, 30);
}
