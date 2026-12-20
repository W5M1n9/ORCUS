// Decides what a pet shows at a given moment from a few overlapping inputs, by priority:
// being dragged beats a one-shot reaction, which beats a sustained mood (a running task),
// which beats following the pointer, which beats idle.

import type { PetAction, PetSpriteVersion } from "./sprite-contract";
import { petLookFrame } from "./sprite-contract";

export interface PetLayers {
  /** The row matching the drag direction while the pointer carries the pet. */
  dragging: PetAction | null;
  /** A one-shot animation (greet, jump, fail) that is playing. */
  reaction: PetAction | null;
  /** Clockwise angle in degrees from the pet to the pointer (0° = up), null to not look. */
  look: number | null;
  /** What the pet does whenever nothing above claims it; "idle" for no mood. */
  mood: PetAction;
}

export type PetPose = { kind: "animation"; action: PetAction } | { kind: "look"; row: number; column: number };

/** Animations a click or tap may answer with. */
export const PET_REACTIONS: readonly PetAction[] = ["waving", "jumping"];

/** What the pet plays on its own now and then. A failure is never picked unprompted: in a
 * console it would read as "something broke". */
export const PET_AMBIENT_ACTIONS: readonly PetAction[] = ["waving", "jumping", "waiting", "review"];

/** How long a reaction plays before the pet falls back to what it was doing. */
export const PET_REACTION_MS = 2200;

export function resolvePetPose(layers: PetLayers, version: PetSpriteVersion): PetPose {
  if (layers.dragging) return { kind: "animation", action: layers.dragging };
  if (layers.reaction) return { kind: "animation", action: layers.reaction };
  if (layers.mood !== "idle") return { kind: "animation", action: layers.mood };
  if (layers.look !== null && version === 2) {
    return { kind: "look", ...petLookFrame(layers.look) };
  }
  return { kind: "animation", action: "idle" };
}

export function pickReaction(actions: readonly PetAction[], random: () => number = Math.random): PetAction {
  return actions[Math.min(actions.length - 1, Math.floor(random() * actions.length))];
}
