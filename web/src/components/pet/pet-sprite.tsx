"use client";

import * as React from "react";

import { usePrefersReducedMotion } from "@/hooks/use-reduced-motion";
import { loadPetImage } from "@/lib/pet/image-cache";
import type { PetPose } from "@/lib/pet/pose";
import { PET_CELL, type PetAction, petAnimation, petFrameAt, petSheetSize } from "@/lib/pet/sprite-contract";
import { subscribeTick } from "@/lib/pet/ticker";
import { cn } from "@/lib/utils";

/** Height of a pet for a given width; a cell is 192x208. */
export const PET_ASPECT = PET_CELL.height / PET_CELL.width;

export const PET_IDLE_POSE: PetPose = Object.freeze({ kind: "animation", action: "idle" }) as PetPose;

/** The cell rows a sprite may be cut down to; see the `rows` prop of PetSprite. */
export const PET_IDLE_ROWS: readonly PetAction[] = Object.freeze(["idle"]);

interface PetSpriteProps {
  src: string;
  version: 1 | 2;
  /** Width in CSS pixels; the height follows the cell ratio. */
  size?: number;
  pose?: PetPose;
  /** Changing it replays the animation, e.g. to run the same action twice in a row. */
  replay?: number | string;
  /** Forces animation (true) or a still first frame (false); undefined follows the OS setting. */
  animate?: boolean;
  /**
   * The only rows the sprite will be asked to show, as a constant. The sheet is then cut
   * down to them at display size, which keeps a gallery of cards small in memory.
   */
  rows?: readonly PetAction[];
  className?: string;
  style?: React.CSSProperties;
}

interface DrawSource {
  image: CanvasImageSource;
  /** true when `image` is the cut-down sheet; `rowOffset` then maps sheet rows to its rows. */
  trimmed: boolean;
  rowOffset: Map<number, number>;
}

const poseKey = (pose: PetPose, replay: number | string | undefined) =>
  pose.kind === "look" ? `look:${pose.row}:${pose.column}` : `${pose.action}:${replay ?? ""}`;

/**
 * Plays one pose of a spritesheet on a canvas. All sprites share a single animation frame
 * loop and redraw only when their frame changes. `data-state` tells loading, ready and
 * failed, so a sibling can stand in for a sheet that has not arrived.
 */
export function PetSprite({
  src,
  version,
  size = 96,
  pose = PET_IDLE_POSE,
  replay,
  animate,
  rows,
  className,
  style,
}: PetSpriteProps) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const [state, setState] = React.useState<"loading" | "ready" | "failed">("loading");
  // A still first frame under prefers-reduced-motion, unless the caller decides.
  const reducedMotion = usePrefersReducedMotion();
  const animated = animate ?? !reducedMotion;

  // The frame loop reads the latest props through a ref, so it is subscribed once per sheet.
  const latest = React.useRef({ pose, replay, animated });
  React.useEffect(() => {
    latest.current = { pose, replay, animated };
  });
  const source = React.useRef<DrawSource | null>(null);
  const shown = React.useRef({ key: "", startedAt: 0, row: -1, column: -1, visible: true });

  const tick = React.useCallback((now: number) => {
    const canvas = canvasRef.current;
    const from = source.current;
    const screen = shown.current;
    if (!canvas || !from || !screen.visible) return;
    const { pose, replay, animated } = latest.current;

    const key = poseKey(pose, replay);
    if (key !== screen.key) {
      screen.key = key;
      screen.startedAt = now;
    }
    let row: number;
    let column: number;
    if (pose.kind === "look") {
      row = pose.row;
      column = pose.column;
    } else {
      const animation = petAnimation(pose.action);
      row = animation.row;
      column = animated ? petFrameAt(animation, now - screen.startedAt).index : 0;
    }
    if (row === screen.row && column === screen.column) return;
    screen.row = row;
    screen.column = column;

    const context = canvas.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    if (from.trimmed) {
      const target = from.rowOffset.get(row);
      // A row the sprite was not cut for is left to whoever asked for it.
      if (target === undefined) return;
      context.drawImage(
        from.image,
        column * canvas.width,
        target * canvas.height,
        canvas.width,
        canvas.height,
        0,
        0,
        canvas.width,
        canvas.height,
      );
    } else {
      context.drawImage(
        from.image,
        column * PET_CELL.width,
        row * PET_CELL.height,
        PET_CELL.width,
        PET_CELL.height,
        0,
        0,
        canvas.width,
        canvas.height,
      );
    }
  }, []);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Backing store at display resolution (capped at 2x: the cells are only 192x208).
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const cellWidth = Math.max(1, Math.round(size * ratio));
    const cellHeight = Math.max(1, Math.round(size * PET_ASPECT * ratio));
    canvas.width = cellWidth;
    canvas.height = cellHeight;
    source.current = null;
    Object.assign(shown.current, { key: "", row: -1, column: -1 });
    setState("loading");

    let cancelled = false;
    loadPetImage(src)
      .then((image) => {
        if (cancelled) return;
        const sheet = petSheetSize(version);
        const next: DrawSource = { image, trimmed: false, rowOffset: new Map() };
        if (rows) {
          const wanted = [...new Set(rows.map((action) => petAnimation(action).row))].sort((a, b) => a - b);
          const cut = document.createElement("canvas");
          cut.width = cellWidth * PET_CELL.columns;
          cut.height = cellHeight * wanted.length;
          const context = cut.getContext("2d");
          if (context) {
            context.imageSmoothingEnabled = true;
            context.imageSmoothingQuality = "high";
            wanted.forEach((row, index) => {
              context.drawImage(
                image,
                0,
                row * PET_CELL.height,
                sheet.width,
                PET_CELL.height,
                0,
                index * cellHeight,
                cut.width,
                cellHeight,
              );
              next.rowOffset.set(row, index);
            });
            next.image = cut;
            next.trimmed = true;
          }
        }
        source.current = next;
        setState("ready");
      })
      .catch(() => {
        if (!cancelled) setState("failed");
      });
    return () => {
      cancelled = true;
    };
  }, [src, version, size, rows]);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    const unsubscribe = subscribeTick(tick);
    if (!canvas || typeof IntersectionObserver === "undefined") return unsubscribe;
    // A card scrolled out of the gallery stops drawing until it is back.
    const observer = new IntersectionObserver(([entry]) => {
      const screen = shown.current;
      const visible = entry?.isIntersecting ?? true;
      if (visible && !screen.visible) screen.row = -1;
      screen.visible = visible;
    });
    observer.observe(canvas);
    return () => {
      observer.disconnect();
      unsubscribe();
    };
  }, [tick]);

  return (
    <canvas
      ref={canvasRef}
      data-state={state}
      aria-hidden
      className={cn("block select-none", className)}
      style={{ width: size, height: size * PET_ASPECT, ...style }}
    />
  );
}
