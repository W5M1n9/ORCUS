// Maps ORCUS task statuses onto what the pet does: it works while a task runs, waits while
// one is queued or paused, and reacts once when a task finishes or fails.

import type { PetAction } from "./sprite-contract";

export interface PetTask {
  id: string;
  status: string;
}

export interface PetTaskMood {
  mood: PetAction;
  reaction: PetAction | null;
}

const FAILED_STATUSES = new Set(["failed", "timeout"]);

// `previous` holds the statuses of the last poll. Reactions only fire for a change seen
// between two polls, so the first one must not replay the outcome of tasks that ended long
// ago. A failure outranks a completion seen in the same poll.
export function deriveTaskMood(previous: ReadonlyMap<string, string> | null, tasks: readonly PetTask[]): PetTaskMood {
  let mood: PetAction = "idle";
  let reaction: PetAction | null = null;
  for (const task of tasks) {
    const before = previous?.get(task.id);
    if (before !== undefined && before !== task.status) {
      if (FAILED_STATUSES.has(task.status)) reaction = "failed";
      else if (task.status === "done" && reaction === null) reaction = "review";
    }
    if (task.status === "running") mood = "running";
    else if (mood !== "running" && (task.status === "queued" || task.status === "paused")) mood = "waiting";
  }
  return { mood, reaction };
}

export function taskStatuses(tasks: readonly PetTask[]): Map<string, string> {
  return new Map(tasks.map((task) => [task.id, task.status]));
}
