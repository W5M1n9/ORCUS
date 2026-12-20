import { rectanglePath, silhouetteBands, silhouettePath } from "./silhouette.ts";
import assert from "node:assert/strict";
import test from "node:test";

// A 4x4 mask of a figure two pixels wide above and four pixels wide below.
const FIGURE = [0, 255, 255, 0, 0, 255, 255, 0, 255, 255, 255, 255, 255, 255, 255, 255];

test("bands record the opaque span of each horizontal stripe as fractions of the mask", () => {
  assert.deepEqual(silhouetteBands(FIGURE, 4, 4, 4), [
    { top: 0, bottom: 0.25, left: 0.25, right: 0.75 },
    { top: 0.25, bottom: 0.5, left: 0.25, right: 0.75 },
    { top: 0.5, bottom: 0.75, left: 0, right: 1 },
    { top: 0.75, bottom: 1, left: 0, right: 1 },
  ]);
  // Faint pixels count as transparent; a band without pixels collapses on the centre line.
  assert.deepEqual(silhouetteBands([30, 30, 30, 30], 4, 1, 1), [{ top: 0, bottom: 1, left: 0.5, right: 0.5 }]);
  assert.deepEqual(silhouetteBands([255, 30, 255, 30], 4, 1, 1), [{ top: 0, bottom: 1, left: 0, right: 0.75 }]);
});

test("the path is a rectangle per band, stretched over the box, padded and held inside it", () => {
  assert.equal(
    silhouettePath(silhouetteBands(FIGURE, 4, 4, 4), { x: 10, y: 20 }, { width: 8, height: 8 }, 1),
    "M11 20H17V23H11ZM11 21H17V25H11ZM10 23H18V27H10ZM10 25H18V28H10Z",
  );
  // Bands that collapsed to a line take no area.
  assert.equal(silhouettePath(silhouetteBands([0, 0], 2, 1, 1), { x: 0, y: 0 }, { width: 96, height: 104 }), "");
  assert.equal(rectanglePath(1, 2, 3, 4), "M1 2H4V6H1Z");
});
