// One requestAnimationFrame loop for every pet on the page (the floating pet and each
// gallery card), started on the first subscriber and stopped when the last one leaves.
// Browsers pause requestAnimationFrame in hidden tabs, so a pet costs nothing in the
// background.

type Tick = (now: number) => void;

const ticks = new Set<Tick>();
let frame = 0;

function loop(now: number) {
  for (const tick of ticks) tick(now);
  // The loop ends by itself once the last subscriber left inside this frame.
  frame = ticks.size ? requestAnimationFrame(loop) : 0;
}

export function subscribeTick(tick: Tick): () => void {
  ticks.add(tick);
  if (!frame) frame = requestAnimationFrame(loop);
  return () => {
    ticks.delete(tick);
  };
}
