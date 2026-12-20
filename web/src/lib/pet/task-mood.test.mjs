import { deriveTaskMood, taskStatuses } from "./task-mood.ts";
import assert from "node:assert/strict";
import test from "node:test";

const task = (id, status) => ({ id, status });
const IDLE = { mood: "idle", reaction: null };

test("the first poll only sets the mood; it never replays old outcomes", () => {
  assert.deepEqual(deriveTaskMood(null, [task("a", "failed"), task("b", "done")]), IDLE);
  assert.deepEqual(deriveTaskMood(new Map(), [task("a", "done")]), IDLE);
});

test("a running task outranks a queued or paused one", () => {
  assert.deepEqual(deriveTaskMood(null, [task("a", "queued"), task("b", "paused")]), {
    mood: "waiting",
    reaction: null,
  });
  assert.deepEqual(deriveTaskMood(null, [task("a", "paused"), task("b", "running")]), {
    mood: "running",
    reaction: null,
  });
});

test("a task that failed or finished since the last poll makes the pet react once", () => {
  const previous = taskStatuses([task("a", "running"), task("b", "running")]);
  assert.deepEqual(deriveTaskMood(previous, [task("a", "timeout"), task("b", "done")]), {
    mood: "idle",
    reaction: "failed",
  });
  assert.deepEqual(deriveTaskMood(previous, [task("a", "done"), task("b", "running")]), {
    mood: "running",
    reaction: "review",
  });
  // Nothing changed: no reaction.
  assert.deepEqual(deriveTaskMood(previous, [task("a", "running"), task("b", "running")]), {
    mood: "running",
    reaction: null,
  });
  // A task that left the list is not a transition.
  assert.deepEqual(deriveTaskMood(previous, [task("a", "done")]), { mood: "idle", reaction: "review" });
});
