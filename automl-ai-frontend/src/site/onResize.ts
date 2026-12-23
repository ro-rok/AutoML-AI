/** Runs once at the start and after each size change, on the next frame so drawing never feeds back into the measurement. */
export function onResize(el: Element, run: () => void): () => void {
  let next = 0;
  const seen = new ResizeObserver(() => {
    cancelAnimationFrame(next);
    next = requestAnimationFrame(run);
  });
  seen.observe(el);
  return () => {
    cancelAnimationFrame(next);
    seen.disconnect();
  };
}
