import {
  PET_ANIMATIONS,
  petAnimation,
  petFrameAt,
  petLookAngle,
  petLookFrame,
  petSheetSize,
  petVersionForHeight,
} from "./sprite-contract.ts";
import assert from "node:assert/strict";
import test from "node:test";

test("sheet geometry follows the atlas contract", () => {
  assert.deepEqual(petSheetSize(1), { width: 1536, height: 1872 });
  assert.deepEqual(petSheetSize(2), { width: 1536, height: 2288 });
  assert.equal(petVersionForHeight(1872), 1);
  assert.equal(petVersionForHeight(2288), 2);
  assert.equal(petVersionForHeight(1000), null);
});

test("every animation sits on its own row with the contract's frame counts", () => {
  assert.deepEqual(
    PET_ANIMATIONS.map((a) => a.action),
    ["idle", "running-right", "running-left", "waving", "jumping", "failed", "waiting", "running", "review"],
  );
  assert.deepEqual(
    PET_ANIMATIONS.map((a) => a.row),
    [0, 1, 2, 3, 4, 5, 6, 7, 8],
  );
  assert.deepEqual(
    PET_ANIMATIONS.map((a) => a.durations.length),
    [6, 8, 8, 4, 5, 8, 6, 6, 6],
  );
  for (const animation of PET_ANIMATIONS) assert.ok(animation.durations.at(-1) > animation.durations[0]);
  assert.deepEqual(
    PET_ANIMATIONS.filter((a) => !a.loop).map((a) => a.action),
    ["waving", "jumping", "failed"],
  );
  assert.equal(petAnimation("review").row, 8);
});

test("frame timeline respects per-frame durations and loops", () => {
  const idle = petAnimation("idle"); // 280, 110, 110, 140, 140, 320 → 1100 ms
  assert.equal(petFrameAt(idle, 0).index, 0);
  assert.equal(petFrameAt(idle, 279).index, 0);
  assert.equal(petFrameAt(idle, 280).index, 1);
  assert.equal(petFrameAt(idle, 389).index, 1);
  assert.equal(petFrameAt(idle, 390).index, 2);
  assert.equal(petFrameAt(idle, 1099).index, 5);
  assert.deepEqual(petFrameAt(idle, 1100), { index: 0, done: false });
  const run = petAnimation("running-right"); // 7 × 120 + 220 → 1060 ms
  assert.equal(petFrameAt(run, 7 * 120 - 1).index, 6);
  assert.equal(petFrameAt(run, 7 * 120).index, 7);
  assert.equal(petFrameAt(run, 1060).index, 0);
});

test("story rows play once and hold their last frame", () => {
  const waving = petAnimation("waving"); // 140, 140, 140, 280 → 700 ms
  assert.equal(petFrameAt(waving, 500).index, 3);
  assert.deepEqual(petFrameAt(waving, 699), { index: 3, done: false });
  assert.deepEqual(petFrameAt(waving, 700), { index: 3, done: true });
  assert.deepEqual(petFrameAt(waving, 99999), { index: 3, done: true });
});

test("look poses cover 16 clockwise directions starting from up", () => {
  assert.deepEqual(petLookFrame(0), { row: 9, column: 0 });
  assert.deepEqual(petLookFrame(11), { row: 9, column: 0 }); // rounds to the nearest pose
  assert.deepEqual(petLookFrame(12), { row: 9, column: 1 });
  assert.deepEqual(petLookFrame(90), { row: 9, column: 4 });
  assert.deepEqual(petLookFrame(180), { row: 10, column: 0 });
  assert.deepEqual(petLookFrame(270), { row: 10, column: 4 });
  assert.deepEqual(petLookFrame(340), { row: 10, column: 7 });
  assert.deepEqual(petLookFrame(359), { row: 9, column: 0 }); // rounds back up
  assert.deepEqual(petLookFrame(360), { row: 9, column: 0 });
  assert.deepEqual(petLookFrame(-90), { row: 10, column: 4 });
});

test("look angle is clockwise from up in screen coordinates", () => {
  assert.equal(petLookAngle(100, 100, 100, 0), 0);
  assert.equal(petLookAngle(100, 100, 200, 100), 90);
  assert.equal(petLookAngle(100, 100, 100, 200), 180);
  assert.equal(petLookAngle(100, 100, 0, 100), 270);
  assert.equal(petLookAngle(0, 0, 1, -1), 45);
});
