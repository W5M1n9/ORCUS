"use client";

import * as React from "react";

import { petLookAngle, petLookFrame } from "@/lib/pet/sprite-contract";
import { subscribeTick } from "@/lib/pet/ticker";

const LOOK_RANGE_PX = 280;
/** The pet stops staring this long after the pointer went still. */
const LOOK_REST_MS = 4000;

interface PetLookOptions {
  version: 1 | 2;
  enabled?: boolean;
  /** The pointer must come this close to be noticed; "inside" only while it is over the target. */
  range?: number | "inside";
  /** Height of the eyes, as a fraction of the element the pet is measured from. */
  eye?: number;
  /** The element the pet sits in; defaults to the target. A playground passes the pet itself
   *  so the angle starts at its eyes while the "inside" test still covers the whole stage. */
  from?: React.RefObject<HTMLElement | null>;
}

function samePose(a: number | null, b: number | null): boolean {
  if (a === null || b === null) return a === b;
  const left = petLookFrame(a);
  const right = petLookFrame(b);
  return left.row === right.row && left.column === right.column;
}

/**
 * Clockwise angle in degrees (0° = up) from a pet to the pointer, for pets whose sheet has
 * the look rows; null when there is nothing to look at. The elements are read on every
 * animation frame, so the pet follows the pointer without the caller throttling anything.
 */
export function usePetLook(
  target: React.RefObject<HTMLElement | null>,
  { version, enabled = true, range = LOOK_RANGE_PX, eye = 0.35, from = target }: PetLookOptions,
): number | null {
  const [look, setLook] = React.useState<number | null>(null);
  const latest = React.useRef({ version, enabled, range, eye, from });
  React.useEffect(() => {
    latest.current = { version, enabled, range, eye, from };
  });
  const pointer = React.useRef({ x: 0, y: 0, movedAt: 0 });

  React.useEffect(() => {
    const onMove = (event: PointerEvent) => {
      pointer.current = { x: event.clientX, y: event.clientY, movedAt: event.timeStamp };
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, []);

  React.useEffect(
    () =>
      subscribeTick((now) => {
        const { version, enabled, range, eye, from } = latest.current;
        const area = target.current?.getBoundingClientRect();
        const subject = from.current;
        let next: number | null = null;
        if (area && subject && enabled && version === 2) {
          const body = subject.getBoundingClientRect();
          const fromX = body.left + body.width / 2;
          const fromY = body.top + body.height * eye;
          const { x, y, movedAt } = pointer.current;
          const inside = x >= area.left && x <= area.right && y >= area.top && y <= area.bottom;
          const noticed =
            movedAt > 0 &&
            now - movedAt < LOOK_REST_MS &&
            (range === "inside"
              ? inside
              : Math.hypot(x - (area.left + area.width / 2), y - (area.top + area.height * eye)) <= range);
          if (noticed) next = petLookAngle(fromX, fromY, x, y);
        }
        setLook((current) => (samePose(current, next) ? current : next));
      }),
    [target],
  );

  return look;
}
