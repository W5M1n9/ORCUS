import { PET_AMBIENT_ACTIONS, PET_REACTIONS, pickReaction, resolvePetPose } from "./pose.ts";
import assert from "node:assert/strict";
import test from "node:test";

const layers = (patch) => ({ dragging: null, reaction: null, look: null, mood: "idle", ...patch });
const idle = { kind: "animation", action: "idle" };

test("drag beats reaction, reaction beats mood, mood beats looking", () => {
  const all = layers({ dragging: "running-left", reaction: "waving", look: 90, mood: "running" });
  assert.deepEqual(resolvePetPose(all, 2), { kind: "animation", action: "running-left" });
  assert.deepEqual(resolvePetPose({ ...all, dragging: null }, 2), { kind: "animation", action: "waving" });
  assert.deepEqual(resolvePetPose({ ...all, dragging: null, reaction: null }, 2), {
    kind: "animation",
    action: "running",
  });
  assert.deepEqual(resolvePetPose({ ...all, dragging: null, reaction: null, mood: "idle" }, 2), {
    kind: "look",
    row: 9,
    column: 4,
  });
});

test("looking needs a v2 sheet; everything else falls back to idle", () => {
  assert.deepEqual(resolvePetPose(layers({ look: 90 }), 1), idle);
  assert.deepEqual(resolvePetPose(layers({ look: 0 }), 2), { kind: "look", row: 9, column: 0 });
  assert.deepEqual(resolvePetPose(layers({}), 2), idle);
});

test("reactions are picked inside the list and survive random() = 1", () => {
  assert.equal(
    pickReaction(PET_REACTIONS, () => 0),
    "waving",
  );
  assert.equal(
    pickReaction(PET_REACTIONS, () => 0.99),
    "jumping",
  );
  assert.equal(
    pickReaction(PET_REACTIONS, () => 1),
    "jumping",
  );
  assert.equal(
    pickReaction(["waving"], () => 1),
    "waving",
  );
  // A console pet never fails on its own.
  assert.ok(!PET_AMBIENT_ACTIONS.includes("failed"));
});
