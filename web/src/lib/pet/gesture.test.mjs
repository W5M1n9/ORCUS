import { dragAction, pushDragSample, resolveDragDirection } from "./gesture.ts";
import assert from "node:assert/strict";
import test from "node:test";

const sample = (x, y, time) => ({ x, y, time });

test("a direction needs more than a short wobble", () => {
  assert.equal(resolveDragDirection([]), null);
  assert.equal(resolveDragDirection([sample(0, 0, 0)]), null);
  assert.equal(resolveDragDirection([sample(0, 0, 0), sample(5, 3, 50)]), null);
});

test("horizontal and vertical travel are told apart with a bias", () => {
  assert.equal(resolveDragDirection([sample(0, 0, 0), sample(-40, 8, 60)]), "left");
  assert.equal(resolveDragDirection([sample(0, 0, 0), sample(40, 8, 60)]), "right");
  assert.equal(resolveDragDirection([sample(0, 0, 0), sample(4, 50, 60)]), "vertical");
  // Diagonal: neither axis dominates by the bias.
  assert.equal(resolveDragDirection([sample(0, 0, 0), sample(30, 30, 60)]), null);
  assert.equal(dragAction("left"), "running-left");
  assert.equal(dragAction("right"), "running-right");
  assert.equal(dragAction("vertical"), "jumping");
});

test("samples older than the gesture window are dropped, two are always kept", () => {
  const samples = [];
  pushDragSample(samples, sample(0, 0, 0));
  pushDragSample(samples, sample(100, 0, 100));
  pushDragSample(samples, sample(100, 0, 260));
  assert.deepEqual(samples, [sample(100, 0, 100), sample(100, 0, 260)]);
  // 260 is not older than the new cutoff (400 - 140): the history keeps three samples.
  pushDragSample(samples, sample(100, 0, 400));
  assert.deepEqual(samples, [sample(100, 0, 100), sample(100, 0, 260), sample(100, 0, 400)]);
  // Two samples aged out at once.
  pushDragSample(samples, sample(100, 0, 560));
  assert.deepEqual(samples, [sample(100, 0, 400), sample(100, 0, 560)]);
});
