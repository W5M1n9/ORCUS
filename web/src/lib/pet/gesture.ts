// Drag gesture recognition, adapted from the pet playground of
// github.com/legeling/awesome-codex-pet (MIT): the direction the pointer travelled over the
// last few samples decides which animation the pet plays while it is dragged.

import type { PetAction } from "./sprite-contract";

export interface DragSample {
  x: number;
  y: number;
  /** event.timeStamp of the pointer event. */
  time: number;
}

export type DragDirection = "left" | "right" | "vertical";

const SAMPLE_WINDOW_MS = 140;
const MIN_DISTANCE_PX = 10;
const AXIS_BIAS = 1.12;

/** Appends a sample and drops the ones older than the gesture window. Mutates `samples`. */
export function pushDragSample(samples: DragSample[], sample: DragSample): void {
  samples.push(sample);
  const cutoff = sample.time - SAMPLE_WINDOW_MS;
  while (samples.length > 2 && samples[1].time < cutoff) samples.shift();
}

/** Where the pointer is heading within the window, or null while it barely moved. */
export function resolveDragDirection(samples: readonly DragSample[]): DragDirection | null {
  if (samples.length < 2) return null;
  const first = samples[0];
  const last = samples[samples.length - 1];
  const dx = last.x - first.x;
  const dy = last.y - first.y;
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);

  if (Math.max(absX, absY) < MIN_DISTANCE_PX) return null;
  if (absX > absY * AXIS_BIAS) return dx < 0 ? "left" : "right";
  if (absY > absX * AXIS_BIAS) return "vertical";
  return null;
}

export function dragAction(direction: DragDirection): PetAction {
  if (direction === "left") return "running-left";
  return direction === "right" ? "running-right" : "jumping";
}

/** The animation of a pet carried by the pointer: a hop when it is picked up, then the run that matches its heading. */
export function carriedAction(dragging: boolean, direction: DragDirection | null): PetAction | null {
  if (!dragging) return null;
  return direction === null ? "jumping" : dragAction(direction);
}
