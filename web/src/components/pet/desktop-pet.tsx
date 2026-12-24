"use client";

import * as React from "react";

import Link from "next/link";

import { EyeOff, Hand, Settings2 } from "lucide-react";
import { useShallow } from "zustand/react/shallow";

import { PET_ASPECT, PetSprite } from "@/components/pet/pet-sprite";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useIsMobile } from "@/hooks/use-mobile";
import { usePetDrag } from "@/hooks/use-pet-drag";
import { usePetLook } from "@/hooks/use-pet-look";
import { usePrefersReducedMotion } from "@/hooks/use-reduced-motion";
import { locale, t } from "@/i18n";
import { api } from "@/lib/api";
import { carriedAction } from "@/lib/pet/gesture";
import { getPet, type PetCatalogEntry, petDisplayName, petSpritesheetUrl } from "@/lib/pet/pet-catalog";
import { PET_BASE_SIZE } from "@/lib/pet/pet-settings";
import { PET_AMBIENT_ACTIONS, PET_REACTION_MS, PET_REACTIONS, pickReaction, resolvePetPose } from "@/lib/pet/pose";
import { loadPetSilhouette, rectanglePath, type SilhouetteBand, silhouettePath } from "@/lib/pet/silhouette";
import type { PetAction } from "@/lib/pet/sprite-contract";
import { deriveTaskMood, taskStatuses } from "@/lib/pet/task-mood";
import { setVisibleInterval } from "@/lib/polling";
import { cn } from "@/lib/utils";
import { usePetStore } from "@/stores/pet/pet-provider";

/** Strip above the sprite that holds the hover controls, and stays clickable once they are shown. */
const TOOLBAR_HEIGHT = 34;
const EDGE_MARGIN = 16;
const IDLE_MIN_DELAY_MS = 8000;
const IDLE_MAX_DELAY_MS = 16000;
/** The task list is one of the heavier endpoints, so task awareness polls it gently. */
const TASK_POLL_MS = 20000;

interface Reaction {
  action: PetAction;
  startedAt: number;
}

/** The room a box of `width` × `height` has in the viewport. */
function viewportRoom(width: number, height: number) {
  return { x: Math.max(0, window.innerWidth - width), y: Math.max(0, window.innerHeight - height) };
}

/** The pet that floats over every page once it is enabled on the Pet management page. */
export function DesktopPet() {
  const petId = usePetStore((state) => (state.enabled ? state.petId : ""));
  const pet = petId ? getPet(petId) : undefined;
  const isMobile = useIsMobile();
  // Not shown on phones: it would cover too much of a small screen.
  return pet && !isMobile ? <FloatingPet pet={pet} /> : null;
}

function FloatingPet({ pet }: { readonly pet: PetCatalogEntry }) {
  const settings = usePetStore(
    useShallow((state) => ({
      scale: state.scale,
      opacity: state.opacity,
      position: state.position,
      followCursor: state.followCursor,
      idleActions: state.idleActions,
      clickThrough: state.clickThrough,
      taskAwareness: state.taskAwareness,
      isSynced: state.isSynced,
      cue: state.cue,
      setSettings: state.setSettings,
    })),
  );
  const { setSettings } = settings;
  const reduced = usePrefersReducedMotion();
  const width = Math.round(PET_BASE_SIZE * settings.scale);
  const height = Math.round(width * PET_ASPECT);
  const boxHeight = TOOLBAR_HEIGHT + height;
  const src = petSpritesheetUrl(pet);

  const rootRef = React.useRef<HTMLDivElement>(null);
  const hitRef = React.useRef<HTMLDivElement>(null);
  const position = React.useRef({ x: 0, y: 0 });
  const origin = React.useRef({ x: 0, y: 0 });
  const [hot, setHot] = React.useState(false);
  const [bands, setBands] = React.useState<SilhouetteBand[] | null>(null);
  const [reaction, setReaction] = React.useState<Reaction | null>(null);
  const [mood, setMood] = React.useState<PetAction>("idle");

  const place = React.useCallback(
    (x: number, y: number) => {
      const room = viewportRoom(width, boxHeight);
      const next = { x: Math.min(room.x, Math.max(0, x)), y: Math.min(room.y, Math.max(0, y)) };
      position.current = next;
      // Written straight to the element: a drag must not wait for a render.
      if (rootRef.current) rootRef.current.style.transform = `translate3d(${next.x}px, ${next.y}px, 0)`;
    },
    [width, boxHeight],
  );

  const { direction, dragging, handlers } = usePetDrag({
    onStart: () => {
      origin.current = position.current;
      setReaction(null);
    },
    onDrag: (travel) => place(origin.current.x + travel.x, origin.current.y + travel.y),
    onDrop: () => {
      const room = viewportRoom(width, boxHeight);
      const point = position.current;
      setSettings({ position: room.x > 0 && room.y > 0 ? { x: point.x / room.x, y: point.y / room.y } : null });
      // The pointer may have been released anywhere; the controls stay only if it is still over the pet.
      setHot(hitRef.current?.matches(":hover") ?? false);
    },
    onTap: () => setReaction({ action: pickReaction(PET_REACTIONS), startedAt: performance.now() }),
  });

  const saved = settings.position;
  const restore = React.useCallback(() => {
    const room = viewportRoom(width, boxHeight);
    if (saved) place(saved.x * room.x, saved.y * room.y);
    else place(room.x - EDGE_MARGIN, room.y - EDGE_MARGIN);
  }, [saved, place, width, boxHeight]);
  // Before paint, so the pet never flashes in the top-left corner: on mount, when its size
  // changes and when the saved corner is replaced (e.g. by "Reset position").
  React.useLayoutEffect(() => {
    restore();
  }, [restore]);
  React.useEffect(() => {
    const onResize = () => {
      if (!dragging) restore();
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [dragging, restore]);

  // The hit area follows the character's outline, so the transparent cell around it lets
  // clicks through to the page. Until the sheet is read, or if that fails, the whole cell counts.
  React.useEffect(() => {
    let cancelled = false;
    void loadPetSilhouette(src).then((next) => {
      if (!cancelled) setBands(next);
    });
    return () => {
      cancelled = true;
    };
  }, [src]);

  React.useEffect(() => {
    if (!reaction) return;
    const remaining = Math.max(0, PET_REACTION_MS - (performance.now() - reaction.startedAt));
    const startedAt = reaction.startedAt;
    const timer = window.setTimeout(() => {
      setReaction((current) => (current?.startedAt === startedAt ? null : current));
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [reaction]);

  // Another part of the UI asked for an action, e.g. a control on the Pet management page.
  const cue = settings.cue;
  React.useEffect(() => {
    if (cue) setReaction({ action: cue.action, startedAt: performance.now() });
  }, [cue]);

  const taskAwareness = settings.taskAwareness && settings.isSynced;
  React.useEffect(() => {
    if (!taskAwareness) {
      setMood("idle");
      return;
    }
    let previous: Map<string, string> | null = null;
    let alive = true;
    const poll = async () => {
      try {
        const { tasks } = await api.tasks();
        if (!alive) return;
        const next = deriveTaskMood(previous, tasks);
        previous = taskStatuses(tasks);
        setMood(next.mood);
        if (next.reaction) setReaction({ action: next.reaction, startedAt: performance.now() });
      } catch {
        // A failed first poll retries on the next visible interval.
      }
    };
    void poll();
    const stop = setVisibleInterval(poll, TASK_POLL_MS);
    return () => {
      alive = false;
      stop();
    };
  }, [taskAwareness]);

  // Now and then, while nothing else is going on, the pet plays a little animation.
  React.useEffect(() => {
    if (!settings.idleActions || reduced || dragging || reaction || mood !== "idle") return;
    const delay = IDLE_MIN_DELAY_MS + Math.random() * (IDLE_MAX_DELAY_MS - IDLE_MIN_DELAY_MS);
    const timer = window.setTimeout(() => {
      setReaction({ action: pickReaction(PET_AMBIENT_ACTIONS), startedAt: performance.now() });
    }, delay);
    return () => window.clearTimeout(timer);
  }, [settings.idleActions, reduced, dragging, reaction, mood]);

  const look = usePetLook(hitRef, {
    version: pet.version,
    enabled: settings.followCursor && !reduced,
    eye: (TOOLBAR_HEIGHT + height * 0.35) / boxHeight,
  });

  const pose = resolvePetPose(
    { dragging: carriedAction(dragging, direction), reaction: reaction?.action ?? null, look, mood },
    pet.version,
  );

  const outline = bands ? silhouettePath(bands, { x: 0, y: TOOLBAR_HEIGHT }, { width, height }) : "";
  const body = outline || rectanglePath(0, TOOLBAR_HEIGHT, width, height);
  // While the controls are shown, the strip holding them is part of the hit area, so the
  // pointer can travel from the pet up to them without the pet losing focus.
  const clipPath = `path("${hot || dragging ? rectanglePath(0, 0, width, TOOLBAR_HEIGHT) : ""}${body}")`;

  return (
    <div
      ref={rootRef}
      data-slot="desktop-pet"
      role="img"
      aria-label={t("Desktop pet: {name}", { name: petDisplayName(pet, locale) })}
      className="pointer-events-none fixed top-0 left-0 z-40 h-0 w-0"
      style={{ opacity: settings.opacity }}
    >
      <PetSprite
        src={src}
        version={pet.version}
        size={width}
        pose={pose}
        replay={reaction?.startedAt}
        animate={reduced ? false : undefined}
        className="absolute left-0"
        style={{ top: TOOLBAR_HEIGHT }}
      />
      <div
        ref={hitRef}
        data-dragging={dragging || undefined}
        className="absolute top-0 left-0 cursor-grab touch-none select-none data-dragging:cursor-grabbing"
        style={{
          width,
          height: boxHeight,
          clipPath,
          pointerEvents: settings.clickThrough ? "none" : "auto",
        }}
        {...handlers}
        onPointerDownCapture={(event) => {
          if (event.target instanceof Element && event.target.closest("button, a")) event.stopPropagation();
        }}
        onPointerEnter={() => setHot(true)}
        onPointerLeave={() => {
          if (!dragging) setHot(false);
        }}
      >
        <PetToolbar
          visible={hot}
          onWave={() => setReaction({ action: pickReaction(PET_REACTIONS), startedAt: performance.now() })}
          onHide={() => setSettings({ enabled: false })}
        />
      </div>
    </div>
  );
}

function PetToolbar({
  visible,
  onWave,
  onHide,
}: {
  readonly visible: boolean;
  onWave: () => void;
  onHide: () => void;
}) {
  return (
    <div
      className={cn(
        "absolute top-0 left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-lg border bg-popover/95 p-0.5 shadow-md backdrop-blur-xs transition-opacity duration-150",
        visible ? "opacity-100" : "pointer-events-none opacity-0",
      )}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon-xs" aria-label={t("Wave")} onClick={onWave}>
            <Hand />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top">{t("Wave")}</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon-xs" aria-label={t("Pet management")} asChild>
            <Link prefetch={false} href="/system/pets">
              <Settings2 />
            </Link>
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top">{t("Pet management")}</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon-xs" aria-label={t("Hide the pet")} onClick={onHide}>
            <EyeOff />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top">{t("Hide the pet")}</TooltipContent>
      </Tooltip>
    </div>
  );
}
