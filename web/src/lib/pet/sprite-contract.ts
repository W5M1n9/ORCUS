// The Codex pet sprite atlas contract every pet of github.com/legeling/awesome-codex-pet
// follows: 8 columns of 192x208 cells, one animation per row, the last used frame of a row
// held longer than the others. v1 sheets have 9 rows; v2 adds two rows of 8 poses each that
// let the pet look in 16 directions (0° = up, clockwise).

export const PET_CELL = { width: 192, height: 208, columns: 8 } as const;

export type PetSpriteVersion = 1 | 2;

export type PetAction =
  | "idle"
  | "running-right"
  | "running-left"
  | "waving"
  | "jumping"
  | "failed"
  | "waiting"
  | "running"
  | "review";

export interface PetAnimation {
  readonly action: PetAction;
  readonly row: number;
  /** Display time of each used frame in ms. */
  readonly durations: readonly number[];
  /** false for the rows that tell a story (greet, jump, fail) and end on their last frame. */
  readonly loop: boolean;
}

const stepped = (count: number, step: number, last: number) => [...Array<number>(count - 1).fill(step), last];

/** Every animation row, in sheet order. */
export const PET_ANIMATIONS: readonly PetAnimation[] = [
  { action: "idle", row: 0, durations: [280, 110, 110, 140, 140, 320], loop: true },
  { action: "running-right", row: 1, durations: stepped(8, 120, 220), loop: true },
  { action: "running-left", row: 2, durations: stepped(8, 120, 220), loop: true },
  { action: "waving", row: 3, durations: stepped(4, 140, 280), loop: false },
  { action: "jumping", row: 4, durations: stepped(5, 140, 280), loop: false },
  { action: "failed", row: 5, durations: stepped(8, 140, 240), loop: false },
  { action: "waiting", row: 6, durations: stepped(6, 150, 260), loop: true },
  { action: "running", row: 7, durations: stepped(6, 120, 220), loop: true },
  { action: "review", row: 8, durations: stepped(6, 150, 280), loop: true },
];

const ANIMATION_ROWS = PET_ANIMATIONS.length;
const LOOK_FIRST_ROW = ANIMATION_ROWS;
export const PET_LOOK_DIRECTIONS = 16;

export function petAnimation(action: PetAction): PetAnimation {
  return PET_ANIMATIONS.find((animation) => animation.action === action) ?? PET_ANIMATIONS[0];
}

/** Sheet size of a sprite version; v2 is v1 plus the two look-direction rows. */
export function petSheetSize(version: PetSpriteVersion): { width: number; height: number } {
  const rows = version === 2 ? LOOK_FIRST_ROW + 2 : ANIMATION_ROWS;
  return { width: PET_CELL.columns * PET_CELL.width, height: rows * PET_CELL.height };
}

/** The sheet a runtime actually loaded, told apart by its height. */
export function petVersionForHeight(height: number): PetSpriteVersion | null {
  if (height === petSheetSize(2).height) return 2;
  return height === petSheetSize(1).height ? 1 : null;
}

export interface PetFrame {
  index: number;
  /** true once a non-looping row has played through. */
  done: boolean;
}

/** The frame of `animation` to show `elapsed` ms after the animation started. */
export function petFrameAt(animation: PetAnimation, elapsed: number): PetFrame {
  const { durations } = animation;
  const total = durations.reduce((sum, duration) => sum + duration, 0);
  if (durations.length === 0 || total <= 0) return { index: 0, done: true };
  const done = !animation.loop && elapsed >= total;
  let time = animation.loop ? ((elapsed % total) + total) % total : Math.min(Math.max(elapsed, 0), total - 1);
  for (let index = 0; index < durations.length; index++) {
    if (time < durations[index]) return { index, done };
    time -= durations[index];
  }
  return { index: durations.length - 1, done };
}

/** The cell of the v2 look rows for a clockwise angle from the pet to the pointer, 0° = up. */
export function petLookFrame(degrees: number): { row: number; column: number } {
  const step = 360 / PET_LOOK_DIRECTIONS;
  const index = ((Math.round(degrees / step) % PET_LOOK_DIRECTIONS) + PET_LOOK_DIRECTIONS) % PET_LOOK_DIRECTIONS;
  return {
    row: LOOK_FIRST_ROW + Math.floor(index / PET_CELL.columns),
    column: index % PET_CELL.columns,
  };
}

/** Clockwise angle in degrees (0° = up) from one point to another in screen coordinates. */
export function petLookAngle(fromX: number, fromY: number, toX: number, toY: number): number {
  // Screen y grows downwards, so atan2 already runs clockwise from "right" (90°); +90° moves
  // the origin to "up". Rounded so the cardinal directions are exact rather than 359.999… .
  const degrees = Math.round(((Math.atan2(toY - fromY, toX - fromX) * 180) / Math.PI + 90) * 1e6) / 1e6;
  return (degrees + 360) % 360;
}
