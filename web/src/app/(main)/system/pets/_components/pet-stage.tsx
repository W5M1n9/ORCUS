"use client";

import * as React from "react";

import { RotateCcw } from "lucide-react";

import { PET_ASPECT, PetSprite } from "@/components/pet/pet-sprite";
import { Button } from "@/components/ui/button";
import { usePetDrag } from "@/hooks/use-pet-drag";
import { usePetLook } from "@/hooks/use-pet-look";
import { usePrefersReducedMotion } from "@/hooks/use-reduced-motion";
import { locale, t } from "@/i18n";
import { carriedAction } from "@/lib/pet/gesture";
import { type PetCatalogEntry, petDisplayName, petSpritesheetUrl } from "@/lib/pet/pet-catalog";
import { PET_REACTION_MS, PET_REACTIONS, type PetPose, pickReaction, resolvePetPose } from "@/lib/pet/pose";
import type { PetAction } from "@/lib/pet/sprite-contract";
import { PET_LOOK_DIRECTIONS, petAnimation, petLookFrame } from "@/lib/pet/sprite-contract";

import type { StageAction } from "../_state/pets-page.reducer";

const LOOK_STEP_MS = 160;
const EDGE_PADDING = 8;

/** UI names of the animations; the English label is also the translation key. */
const ACTION_LABELS: Record<PetAction, string> = {
  idle: "Idle",
  "running-right": "Run right",
  "running-left": "Run left",
  waving: "Waving",
  jumping: "Jumping",
  failed: "Failed",
  waiting: "Waiting",
  running: "Working",
  review: "Reviewing",
};

export function petActionLabel(action: StageAction | PetAction): string {
  return t(action === "look" ? "Look around" : ACTION_LABELS[action]);
}

/**
 * The playground of the Pet management page: the pet at its real size, dragged around a
 * stage, greeting on a click, following the pointer, or playing the animation chosen below.
 */
export function PetStage({
  pet,
  action,
  replay,
  size,
}: {
  readonly pet: PetCatalogEntry;
  readonly action: StageAction | null;
  readonly replay: number;
  /** Width of the pet in CSS pixels. */
  readonly size: number;
}) {
  const stageRef = React.useRef<HTMLDivElement>(null);
  const petRef = React.useRef<HTMLDivElement>(null);
  const origin = React.useRef({ x: 0, y: 0 });
  const [offset, setOffset] = React.useState({ x: 0, y: 0 });
  const [reaction, setReaction] = React.useState<{ action: PetAction; startedAt: number } | null>(null);
  const [lookStep, setLookStep] = React.useState(0);
  const [playedOut, setPlayedOut] = React.useState<{ action: PetAction; replay: number } | null>(null);
  const reduced = usePrefersReducedMotion();
  const height = Math.round(size * PET_ASPECT);

  const confine = React.useCallback(
    (x: number, y: number) => {
      const stage = stageRef.current?.getBoundingClientRect();
      const limitX = stage ? Math.max(0, (stage.width - size) / 2 - EDGE_PADDING) : 0;
      const limitY = stage ? Math.max(0, (stage.height - height) / 2 - EDGE_PADDING) : 0;
      return { x: Math.min(limitX, Math.max(-limitX, x)), y: Math.min(limitY, Math.max(-limitY, y)) };
    },
    [size, height],
  );

  const { direction, dragging, handlers } = usePetDrag({
    onStart: () => {
      origin.current = offset;
      setReaction(null);
    },
    onDrag: (travel) => setOffset(confine(origin.current.x + travel.x, origin.current.y + travel.y)),
    onTap: () => setReaction({ action: pickReaction(PET_REACTIONS), startedAt: performance.now() }),
  });

  const look = usePetLook(stageRef, {
    version: pet.version,
    enabled: !reduced,
    range: "inside",
    from: petRef,
  });

  // A growing pet or a shrinking stage must not leave it outside the stage.
  React.useLayoutEffect(() => {
    setOffset((current) => confine(current.x, current.y));
  }, [confine]);

  React.useEffect(() => {
    if (!reaction) return;
    const remaining = Math.max(0, PET_REACTION_MS - (performance.now() - reaction.startedAt));
    const startedAt = reaction.startedAt;
    const timer = window.setTimeout(() => {
      setReaction((current) => (current?.startedAt === startedAt ? null : current));
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [reaction]);

  // The look rows are poses, so "look around" walks through them.
  React.useEffect(() => {
    if (action !== "look") return;
    const timer = window.setInterval(() => setLookStep((step) => (step + 1) % PET_LOOK_DIRECTIONS), LOOK_STEP_MS);
    return () => window.clearInterval(timer);
  }, [action]);

  const chosen = action && action !== "look" ? action : null;
  const loop = chosen && petAnimation(chosen).loop ? chosen : null;
  const oneShot = chosen && !petAnimation(chosen).loop ? chosen : null;
  React.useEffect(() => {
    if (!oneShot) return;
    const duration = petAnimation(oneShot).durations.reduce((total, frame) => total + frame, 0);
    const timer = window.setTimeout(() => setPlayedOut({ action: oneShot, replay }), duration);
    return () => window.clearTimeout(timer);
  }, [oneShot, replay]);

  const layers = {
    dragging: carriedAction(dragging, direction),
    reaction: reaction?.action ?? null,
    look,
    mood: loop ?? "idle",
  };
  // A dragged or reacting pet ignores the chosen animation; otherwise a one-shot plays once
  // before the stage goes back to idle, and "look around" overrides the pointer.
  let pose: PetPose = resolvePetPose(layers, pet.version);
  if (!layers.dragging && !layers.reaction) {
    if (oneShot && (playedOut?.action !== oneShot || playedOut.replay !== replay)) {
      pose = { kind: "animation", action: oneShot };
    } else if (action === "look") {
      pose = { kind: "look", ...petLookFrame((lookStep * 360) / PET_LOOK_DIRECTIONS) };
    }
  }

  const name = petDisplayName(pet, locale);
  return (
    <div
      ref={stageRef}
      data-slot="pet-stage"
      className="relative h-60 overflow-hidden rounded-xl border bg-muted/40 [background-image:repeating-conic-gradient(var(--border)_0_25%,transparent_0_50%)] [background-size:16px_16px]"
    >
      <div
        aria-live="polite"
        className="absolute top-2 left-2 z-10 rounded-md border bg-background/85 px-2 py-0.5 font-medium text-xs backdrop-blur"
      >
        {pose.kind === "look" ? petActionLabel("look") : petActionLabel(pose.action)}
      </div>
      <Button
        variant="outline"
        size="icon-sm"
        className="absolute top-2 right-2 z-10"
        aria-label={t("Reset position")}
        title={t("Reset position")}
        onClick={() => setOffset({ x: 0, y: 0 })}
      >
        <RotateCcw />
      </Button>
      <div
        ref={petRef}
        data-dragging={dragging || undefined}
        role="img"
        aria-label={name}
        className="absolute top-1/2 left-1/2 cursor-grab touch-none select-none data-dragging:cursor-grabbing"
        style={{
          width: size,
          height,
          transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))`,
        }}
        {...handlers}
      >
        <PetSprite
          src={petSpritesheetUrl(pet)}
          version={pet.version}
          size={size}
          pose={pose}
          replay={reaction ? reaction.startedAt : replay}
          animate={reduced ? false : undefined}
        />
      </div>
      <p className="pointer-events-none absolute inset-x-2 bottom-2 text-center text-[11px] text-muted-foreground">
        {t("Drag it around, click it to greet you. A V2 pet also follows your pointer.")}
      </p>
    </div>
  );
}
