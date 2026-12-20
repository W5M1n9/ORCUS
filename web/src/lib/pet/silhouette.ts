// Hit shape of the floating pet. A cell is transparent around the character, so the
// element that takes pointer events is clipped to the character's silhouette: a click on
// the transparent margin reaches the page behind the pet, a click inside drags it.

import { loadPetImage } from "./image-cache";
import { PET_CELL, type PetAction, petAnimation } from "./sprite-contract";

export interface SilhouetteBand {
  /** Vertical span of the band, as fractions of the cell height. */
  top: number;
  bottom: number;
  /** Horizontal span of its opaque pixels, as fractions of the cell width; `left === right` when empty. */
  left: number;
  right: number;
}

// The frames whose opaque pixels make up the silhouette: every idle frame, a stride of each
// run and the widest poses, so a pose rarely sticks out of the pet's own hit area.
const SILHOUETTE_FRAMES: ReadonlyArray<readonly [PetAction, number]> = [
  ["idle", 0],
  ["idle", 1],
  ["idle", 2],
  ["idle", 3],
  ["idle", 4],
  ["idle", 5],
  ["running-right", 3],
  ["running-left", 3],
  ["waving", 1],
  ["jumping", 2],
];

// The mask is half a cell: enough to outline a character drawn for about 96 px on screen.
const MASK_WIDTH = PET_CELL.width / 2;
const MASK_HEIGHT = PET_CELL.height / 2;
const MASK_BANDS = 16;

/** Per horizontal band, the span of the pixels at least `threshold` opaque. */
export function silhouetteBands(
  alpha: ArrayLike<number>,
  width: number,
  height: number,
  bandCount: number,
  threshold = 40,
): SilhouetteBand[] {
  const bands: SilhouetteBand[] = [];
  for (let band = 0; band < bandCount; band++) {
    const top = Math.floor((band * height) / bandCount);
    const bottom = Math.floor(((band + 1) * height) / bandCount);
    let left = -1;
    let right = -1;
    for (let y = top; y < bottom; y++) {
      for (let x = 0; x < width; x++) {
        if (alpha[y * width + x] >= threshold) {
          if (left === -1) left = x;
          right = x;
        }
      }
    }
    bands.push(
      left === -1
        ? { top: top / height, bottom: bottom / height, left: 0.5, right: 0.5 }
        : { top: top / height, bottom: bottom / height, left: left / width, right: (right + 1) / width },
    );
  }
  return bands;
}

/** SVG path data of one rectangle. */
export function rectanglePath(x: number, y: number, width: number, height: number): string {
  return `M${x} ${y}H${x + width}V${y + height}H${x}Z`;
}

/**
 * CSS `path()` data for a box of `box.width` × `box.height`: one rectangle per band, and
 * a path fills the union of its rectangles. Every band grows by `pad` CSS pixels and stops
 * at the box edge.
 */
export function silhouettePath(
  bands: readonly SilhouetteBand[],
  offset: { x: number; y: number },
  box: { width: number; height: number },
  pad = 2,
): string {
  const round = (value: number) => Math.round(value * 10) / 10;
  const clampX = (value: number) => round(offset.x + Math.min(box.width, Math.max(0, value)));
  const clampY = (value: number) => round(offset.y + Math.min(box.height, Math.max(0, value)));
  return bands
    .filter((band) => band.left < band.right)
    .map((band) => {
      const left = clampX(band.left * box.width - pad);
      const right = clampX(band.right * box.width + pad);
      const top = clampY(band.top * box.height - pad);
      const bottom = clampY(band.bottom * box.height + pad);
      return rectanglePath(left, top, Math.max(0, right - left), Math.max(0, bottom - top));
    })
    .join("");
}

/** Bands of the opaque pixels across the silhouette frames of a sheet, or null when it fails to load. */
export async function loadPetSilhouette(src: string): Promise<SilhouetteBand[] | null> {
  try {
    const image = await loadPetImage(src);
    const canvas = document.createElement("canvas");
    canvas.width = MASK_WIDTH;
    canvas.height = MASK_HEIGHT;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    const coverage = new Uint8Array(MASK_WIDTH * MASK_HEIGHT);
    for (const [action, column] of SILHOUETTE_FRAMES) {
      const row = petAnimation(action).row;
      context.clearRect(0, 0, MASK_WIDTH, MASK_HEIGHT);
      context.drawImage(
        image,
        column * PET_CELL.width,
        row * PET_CELL.height,
        PET_CELL.width,
        PET_CELL.height,
        0,
        0,
        MASK_WIDTH,
        MASK_HEIGHT,
      );
      const { data } = context.getImageData(0, 0, MASK_WIDTH, MASK_HEIGHT);
      for (let index = 0; index < coverage.length; index++) {
        coverage[index] = Math.max(coverage[index], data[index * 4 + 3]);
      }
    }
    return silhouetteBands(coverage, MASK_WIDTH, MASK_HEIGHT, MASK_BANDS);
  } catch {
    return null;
  }
}
