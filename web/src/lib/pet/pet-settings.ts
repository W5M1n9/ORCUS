// What is stored about the floating pet: pure browser preferences, kept in localStorage.

import { defaultPet, getPet } from "./pet-catalog";

export interface PetSettings {
  enabled: boolean;
  petId: string;
  /** Display scale; 1 shows the pet PET_BASE_SIZE px wide. */
  scale: number;
  opacity: number;
  /** Top-left corner as a fraction of the room the pet has on screen; null parks it bottom-right. */
  position: { x: number; y: number } | null;
  /** v2 pets turn towards the pointer. */
  followCursor: boolean;
  /** A short animation now and then while nothing else is going on. */
  idleActions: boolean;
  /** Clicks reach the page behind the pet; it can neither be dragged nor petted. */
  clickThrough: boolean;
  /** Follow task states: working, waiting, and a reaction when a task ends. Polls the task list. */
  taskAwareness: boolean;
}

export const PET_STORAGE_KEY = "orcus.pet";
/** Width of the floating pet in CSS pixels at scale 1. */
export const PET_BASE_SIZE = 96;
export const PET_SCALE_RANGE = { min: 0.5, max: 2, step: 0.1 } as const;
export const PET_OPACITY_RANGE = { min: 0.3, max: 1, step: 0.05 } as const;

export const PET_DEFAULTS: PetSettings = {
  enabled: false,
  // biome-ignore lint/suspicious/noUnnecessaryConditions: Biome reads defaultPet() as always defined, but it is undefined when no pet is bundled.
  petId: defaultPet()?.id ?? "",
  scale: 1,
  opacity: 1,
  position: null,
  followCursor: true,
  idleActions: true,
  clickThrough: false,
  taskAwareness: false,
};

const between = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
const fraction = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : null;
const flag = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);

/** The saved settings with every field checked against its range; anything else is a default. */
export function parsePetSettings(raw: string | null): PetSettings {
  let saved: Record<string, unknown> = {};
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === "object") saved = parsed as Record<string, unknown>;
  } catch {
    // A damaged value falls back to the defaults.
  }
  // A pet that is no longer bundled sends the browser back to the default one.
  const petId = typeof saved.petId === "string" && getPet(saved.petId) ? saved.petId : PET_DEFAULTS.petId;
  const x = fraction((saved.position as { x?: unknown } | null | undefined)?.x);
  const y = fraction((saved.position as { y?: unknown } | null | undefined)?.y);
  return {
    enabled: saved.enabled === true,
    petId,
    scale: between(saved.scale, PET_SCALE_RANGE.min, PET_SCALE_RANGE.max, PET_DEFAULTS.scale),
    opacity: between(saved.opacity, PET_OPACITY_RANGE.min, PET_OPACITY_RANGE.max, PET_DEFAULTS.opacity),
    position: x !== null && y !== null ? { x, y } : null,
    followCursor: flag(saved.followCursor, PET_DEFAULTS.followCursor),
    idleActions: flag(saved.idleActions, PET_DEFAULTS.idleActions),
    clickThrough: saved.clickThrough === true,
    taskAwareness: saved.taskAwareness === true,
  };
}

/** Only the settings of a state that also carries other things, as a fresh object. */
export function petSettingsOf(settings: PetSettings): PetSettings {
  const { enabled, petId, scale, opacity, position, followCursor, idleActions, clickThrough, taskAwareness } = settings;
  return { enabled, petId, scale, opacity, position, followCursor, idleActions, clickThrough, taskAwareness };
}

/** A patch that puts appearance and behaviour back to the defaults, keeping the chosen pet and whether it is shown. */
export function petBehaviourDefaults(): Partial<PetSettings> {
  const { enabled: _enabled, petId: _petId, ...behaviour } = PET_DEFAULTS;
  return behaviour;
}

/** Rounds a patch to what is worth storing, so a slider drag does not save six decimals. */
export function normalizePetSettings(patch: Partial<PetSettings>): Partial<PetSettings> {
  const round = (value: number, digits: number) => Math.round(value * 10 ** digits) / 10 ** digits;
  const next: Partial<PetSettings> = { ...patch };
  if (typeof next.scale === "number") next.scale = round(next.scale, 2);
  if (typeof next.opacity === "number") next.opacity = round(next.opacity, 2);
  if (next.position) next.position = { x: round(next.position.x, 4), y: round(next.position.y, 4) };
  return next;
}
