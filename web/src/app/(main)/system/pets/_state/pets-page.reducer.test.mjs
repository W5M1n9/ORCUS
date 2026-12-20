import { petCatalog } from "@/lib/pet/pet-catalog";
import { filterPets, petCategoriesInUse } from "@/lib/pet/pet-gallery";

import { initialPetsPageState, petsPageReducer } from "./pets-page.reducer.ts";
import assert from "node:assert/strict";
import test from "node:test";

const reduce = (actions, state = initialPetsPageState) => actions.reduce(petsPageReducer, state);
const filter = (patch) => filterPets(petCatalog, { ...initialPetsPageState, ...patch }, "en");

test("filter patches keep the state object when nothing changes; clearing restores the defaults", () => {
  const typed = reduce([{ type: "filtersChanged", patch: { query: "cat" } }]);
  assert.equal(typed.query, "cat");
  assert.equal(petsPageReducer(typed, { type: "filtersChanged", patch: { query: "cat" } }), typed);
  const narrowed = petsPageReducer(typed, { type: "filtersChanged", patch: { category: "Animals", version: 2 } });
  assert.deepEqual(
    { query: narrowed.query, category: narrowed.category, version: narrowed.version },
    { query: "cat", category: "Animals", version: 2 },
  );
  const cleared = petsPageReducer(narrowed, { type: "filtersCleared" });
  assert.deepEqual({ ...cleared, action: null, replay: 0 }, { ...initialPetsPageState });
  assert.equal(petsPageReducer(cleared, { type: "filtersCleared" }), cleared);
  // Clearing the filters leaves the playground alone.
  const playing = { ...narrowed, action: "jumping", replay: 3 };
  const after = petsPageReducer(playing, { type: "filtersCleared" });
  assert.equal(after.action, "jumping");
  assert.equal(after.replay, 3);
});

test("choosing an action gives every playback a fresh nonce", () => {
  const first = reduce([{ type: "actionChosen", action: "waving" }]);
  assert.deepEqual({ action: first.action, replay: first.replay }, { action: "waving", replay: 1 });
  const again = petsPageReducer(first, { type: "actionChosen", action: "waving" });
  assert.deepEqual({ action: again.action, replay: again.replay }, { action: "waving", replay: 2 });
  const different = petsPageReducer(again, { type: "actionChosen", action: "jumping" });
  assert.deepEqual({ action: different.action, replay: different.replay }, { action: "jumping", replay: 3 });
  const cleared = petsPageReducer(different, { type: "actionChosen", action: null });
  assert.equal(cleared.action, null);
  assert.equal(cleared.replay, 3);
  assert.equal(petsPageReducer(cleared, { type: "actionChosen", action: null }), cleared);
});

test("filters narrow the gallery by category, version and words over name, author and description", () => {
  assert.ok(petCatalog.length > 0);
  assert.equal(filter({}).length, petCatalog.length);
  assert.ok(filter({ version: 2 }).length > 0 && filter({ version: 1 }).length > 0);
  for (const pet of filter({ version: 2 })) assert.equal(pet.version, 2);
  const animals = filter({ category: "Animals" });
  assert.ok(animals.length > 0 && animals.every((pet) => pet.category === "Animals"));
  assert.ok(filter({ query: "firefly fan-art" }).some((pet) => pet.id === "firefly--lingxiaotian"));
  // Words combine: every one of them must appear.
  assert.deepEqual(filter({ query: "firefly nomatch" }), []);
  assert.deepEqual(filter({ query: "  " }).length, petCatalog.length);
});

test("popular order follows installs, name order is alphabetical, categories come from the catalog", () => {
  const installs = filter({ sort: "popular" }).map((pet) => pet.installs);
  assert.deepEqual(
    installs,
    [...installs].sort((a, b) => b - a),
  );
  const names = filter({ sort: "name" }).map((pet) => pet.name);
  assert.deepEqual(
    names,
    [...names].sort((a, b) => a.localeCompare(b, "en", { numeric: true })),
  );
  assert.deepEqual(petCategoriesInUse([]), []);
  for (const category of petCategoriesInUse(petCatalog)) assert.ok(filter({ category }).length > 0);
});
