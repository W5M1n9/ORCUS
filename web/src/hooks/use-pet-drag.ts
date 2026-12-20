"use client";

import * as React from "react";

import { type DragDirection, type DragSample, pushDragSample, resolveDragDirection } from "@/lib/pet/gesture";

const CLICK_SLOP_PX = 4;

export interface PetTravel {
  x: number;
  y: number;
}

export interface PetDragHandlers {
  onPointerDown: (event: React.PointerEvent<HTMLElement>) => void;
  onPointerMove: (event: React.PointerEvent<HTMLElement>) => void;
  onPointerUp: (event: React.PointerEvent<HTMLElement>) => void;
  onPointerCancel: (event: React.PointerEvent<HTMLElement>) => void;
}

interface PetDragCallbacks {
  /** The pet was picked up. */
  onStart?: () => void;
  /** The pointer's travel from the press point, once it exceeds a click. */
  onDrag?: (travel: PetTravel) => void;
  /** The pointer was released after a drag. */
  onDrop?: (travel: PetTravel) => void;
  /** The pointer was pressed and released without moving: a click or a tap. */
  onTap?: () => void;
}

interface PetDragState {
  pointerId: number;
  startX: number;
  startY: number;
  moved: boolean;
  samples: DragSample[];
}

/**
 * Drags a pet with the pointer and recognises where it is heading (see lib/pet/gesture), so
 * the caller can switch to the matching animation. The pointer is captured, so the drag
 * carries on outside the element; a press without travel is reported as a tap.
 */
export function usePetDrag({ onStart, onDrag, onDrop, onTap }: PetDragCallbacks) {
  // Where the pointer is heading while it carries the pet; null before it has made up its mind.
  const [direction, setDirection] = React.useState<DragDirection | null>(null);
  const [dragging, setDragging] = React.useState(false);
  const drag = React.useRef<PetDragState | null>(null);
  const callbacks = React.useRef({ onStart, onDrag, onDrop, onTap });
  React.useEffect(() => {
    callbacks.current = { onStart, onDrag, onDrop, onTap };
  });

  const handlers = React.useMemo<PetDragHandlers>(() => {
    const travelOf = (event: React.PointerEvent<HTMLElement>, state: PetDragState): PetTravel => ({
      x: event.clientX - state.startX,
      y: event.clientY - state.startY,
    });
    const end = (event: React.PointerEvent<HTMLElement>) => {
      const state = drag.current;
      if (!state || state.pointerId !== event.pointerId) return;
      drag.current = null;
      setDragging(false);
      setDirection(null);
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      if (!state.moved) {
        if (event.type === "pointerup") callbacks.current.onTap?.();
        return;
      }
      callbacks.current.onDrop?.(travelOf(event, state));
    };
    return {
      onPointerDown(event) {
        if (event.button !== 0) return;
        // No text selection, no focus change and no compatibility mouse events while dragging.
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          moved: false,
          samples: [{ x: event.clientX, y: event.clientY, time: event.timeStamp }],
        };
        setDragging(true);
        setDirection(null);
        callbacks.current.onStart?.();
      },
      onPointerMove(event) {
        const state = drag.current;
        if (!state || state.pointerId !== event.pointerId) return;
        pushDragSample(state.samples, { x: event.clientX, y: event.clientY, time: event.timeStamp });
        // The last direction sticks while the pointer slows down, so the animation does not flicker.
        const next = resolveDragDirection(state.samples);
        if (next) setDirection((current) => (current === next ? current : next));
        const travel = travelOf(event, state);
        if (!state.moved && Math.hypot(travel.x, travel.y) < CLICK_SLOP_PX) return;
        state.moved = true;
        callbacks.current.onDrag?.(travel);
      },
      onPointerUp: end,
      onPointerCancel: end,
    };
  }, []);

  return { direction, dragging, handlers };
}
