import { petCatalog } from "./pet-catalog.ts";
import {
  normalizePetSettings,
  PET_DEFAULTS,
  parsePetSettings,
  petBehaviourDefaults,
  petSettingsOf,
} from "./pet-settings.ts";
import assert from "node:assert/strict";
import test from "node:test";

test("settings fall back to the defaults field by field", () => {
  assert.deepEqual(parsePetSettings(null), PET_DEFAULTS);
  assert.deepEqual(parsePetSettings("{not json"), PET_DEFAULTS);
  assert.deepEqual(parsePetSettings("[]"), PET_DEFAULTS);
  assert.ok(petCatalog.some((pet) => pet.id === PET_DEFAULTS.petId));
});

test("out-of-range and stale values are brought back in range", () => {
  const settings = parsePetSettings(
    JSON.stringify({
      enabled: true,
      petId: "no-longer-bundled",
      scale: 99,
      opacity: -1,
      position: { x: 2, y: -3 },
      followCursor: false,
      clickThrough: true,
    }),
  );
  assert.equal(settings.enabled, true);
  assert.equal(settings.petId, PET_DEFAULTS.petId);
  assert.equal(settings.scale, 2);
  assert.equal(settings.opacity, 0.3);
  assert.deepEqual(settings.position, { x: 1, y: 0 });
  assert.equal(settings.followCursor, false);
  assert.equal(settings.idleActions, true);
  assert.equal(settings.clickThrough, true);
  assert.equal(settings.taskAwareness, false);
  // Half a position is no position.
  assert.equal(parsePetSettings(JSON.stringify({ position: { x: 0.5 } })).position, null);
});

test("a patch is rounded, and only settings are persisted", () => {
  assert.deepEqual(normalizePetSettings({ scale: 1.23456, opacity: 0.66666, position: { x: 0.123456, y: 0.5 } }), {
    scale: 1.23,
    opacity: 0.67,
    position: { x: 0.1235, y: 0.5 },
  });
  assert.deepEqual(petSettingsOf({ ...PET_DEFAULTS, cue: { action: "idle", nonce: 3 }, isSynced: true }), PET_DEFAULTS);
});

test("restoring the defaults keeps which pet is shown and whether it is shown", () => {
  const { enabled, petId, ...behaviour } = PET_DEFAULTS;
  assert.deepEqual(petBehaviourDefaults(), behaviour);
  assert.ok(!("enabled" in petBehaviourDefaults()) && !("petId" in petBehaviourDefaults()));
});
