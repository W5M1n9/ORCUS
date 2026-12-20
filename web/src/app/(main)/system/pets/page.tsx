"use client";

import * as React from "react";

import { ExternalLink, PawPrint, RotateCcw, Search, SearchX } from "lucide-react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";

import { PET_IDLE_POSE, PetSprite } from "@/components/pet/pet-sprite";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { locale, t } from "@/i18n";
import {
  defaultPet,
  getPet,
  type PetCatalogEntry,
  petCatalog,
  petDisplayName,
  petSpritesheetUrl,
} from "@/lib/pet/pet-catalog";
import { filterPets, type PetFilter, petCategoriesInUse } from "@/lib/pet/pet-gallery";
import { PET_BASE_SIZE, PET_OPACITY_RANGE, PET_SCALE_RANGE, petBehaviourDefaults } from "@/lib/pet/pet-settings";
import type { PetPose } from "@/lib/pet/pose";
import { PET_ANIMATIONS, type PetAction } from "@/lib/pet/sprite-contract";
import { cn } from "@/lib/utils";
import { usePetStore } from "@/stores/pet/pet-provider";

import { PetStage, petActionLabel } from "./_components/pet-stage";
import { initialPetsPageState, petsPageReducer, type StageAction } from "./_state/pets-page.reducer";

/** Every animation of the sheet in order, then the tour through the look poses. */
const STAGE_ACTIONS: readonly StageAction[] = [...PET_ANIMATIONS.map((animation) => animation.action), "look"];
/** A gallery card idles and greets on hover; cutting the sheet to those two rows keeps it small. */
const CARD_ROWS: readonly PetAction[] = Object.freeze(["idle", "waving"]);
const GREETING: PetPose = { kind: "animation", action: "waving" };
const VERSIONS: readonly PetFilter["version"][] = ["all", 1, 2];

export default function PetsPage() {
  const [state, dispatch] = React.useReducer(petsPageReducer, initialPetsPageState);
  const { query, category, version, sort, action, replay } = state;
  const petState = usePetStore(
    useShallow((source) => ({
      petId: source.petId,
      enabled: source.enabled,
      scale: source.scale,
      opacity: source.opacity,
      position: source.position,
      followCursor: source.followCursor,
      idleActions: source.idleActions,
      clickThrough: source.clickThrough,
      taskAwareness: source.taskAwareness,
      setSettings: source.setSettings,
    })),
  );
  const { setSettings } = petState;
  const active = getPet(petState.petId) ?? defaultPet();
  const pets = React.useMemo(
    () => filterPets(petCatalog, { query, category, version, sort }, locale),
    [query, category, version, sort],
  );
  const categories = React.useMemo(() => petCategoriesInUse(petCatalog), []);
  const size = Math.round(PET_BASE_SIZE * petState.scale);

  // Picking a pet puts it on screen, so it also turns the pet on when it was off.
  const selectPet = (pet: PetCatalogEntry) => {
    if (pet.id !== petState.petId) setSettings({ petId: pet.id });
    if (!petState.enabled) {
      setSettings({ enabled: true });
      toast.success(t("Desktop pet enabled: {name}", { name: petDisplayName(pet, locale) }));
    }
  };

  if (!active) {
    return (
      <div className="flex flex-1 flex-col gap-4 md:gap-6">
        <div>
          <h1 className="font-semibold text-xl tracking-tight">{t("Pet management")}</h1>
          <p className="text-muted-foreground text-sm">
            {t('No pets are bundled with this build. Run "npm run pets:import" in web/ to add them.')}
          </p>
        </div>
      </div>
    );
  }

  const activeName = petDisplayName(active, locale);
  const isV2 = active.version === 2;

  return (
    <div data-content-padding="false" className="flex flex-1 flex-col overflow-hidden">
      <div className="flex shrink-0 items-center gap-3 border-b px-4 py-2.5 lg:px-6">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h1 className="font-semibold text-sm leading-tight">{t("Pet management")}</h1>
          <p className="text-muted-foreground text-xs">
            {t("A desk pet that lives on every page · {count} bundled", { count: petCatalog.length })}
          </p>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <Label htmlFor="pet-enabled" className="font-normal text-muted-foreground text-sm">
            {t("Show the pet")}
          </Label>
          <Switch id="pet-enabled" checked={petState.enabled} onCheckedChange={(enabled) => setSettings({ enabled })} />
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
        {/* ── the pet in use: playground, credits and settings ── */}
        <div className="flex shrink-0 flex-col gap-4 border-b p-4 lg:w-[380px] lg:overflow-y-auto lg:border-r lg:border-b-0">
          <PetStage pet={active} action={action} replay={replay} size={size} />
          <fieldset className="flex min-w-0 flex-wrap gap-1.5">
            <legend className="sr-only">{t("Animations")}</legend>
            {STAGE_ACTIONS.map((item) => (
              <Button
                key={item}
                size="xs"
                variant={action === item ? "secondary" : "outline"}
                aria-pressed={action === item}
                disabled={item === "look" && !isV2}
                onClick={() => dispatch({ type: "actionChosen", action: item })}
              >
                {petActionLabel(item)}
              </Button>
            ))}
          </fieldset>

          <div className="space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="truncate font-semibold text-base leading-tight">{activeName}</h2>
                <p className="truncate text-muted-foreground text-xs">{t("by {author}", { author: active.author })}</p>
              </div>
              <Badge variant="outline" className="shrink-0">
                {isV2 ? t("V2 · follows the pointer") : "V1"}
              </Badge>
            </div>
            {active.description && <p className="text-muted-foreground text-sm">{active.description}</p>}
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="secondary">{t(active.category)}</Badge>
              {active.authorUrl && (
                <a
                  href={active.authorUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-primary text-xs underline-offset-2 hover:underline"
                >
                  {t("Author")}
                  <ExternalLink className="size-3" />
                </a>
              )}
              <CreditsDialog pet={active} name={activeName} />
            </div>
          </div>

          <div className="space-y-4 rounded-xl border p-3">
            <h3 className="font-semibold text-sm">{t("Settings")}</h3>
            <SliderRow
              label={t("Size")}
              display={`${petState.scale.toFixed(1)}×`}
              value={petState.scale}
              range={PET_SCALE_RANGE}
              onChange={(scale) => setSettings({ scale })}
            />
            <SliderRow
              label={t("Opacity")}
              display={`${Math.round(petState.opacity * 100)}%`}
              value={petState.opacity}
              range={PET_OPACITY_RANGE}
              onChange={(opacity) => setSettings({ opacity })}
            />
            <SettingRow
              id="pet-follow"
              label={t("Follow the pointer")}
              description={isV2 ? t("The pet turns towards the pointer when it comes near.") : t("Needs a V2 pet.")}
              checked={petState.followCursor && isV2}
              disabled={!isV2}
              onChange={(followCursor) => setSettings({ followCursor })}
            />
            <SettingRow
              id="pet-idle"
              label={t("Idle animations")}
              description={t("Play a short animation now and then while the pet has nothing to do.")}
              checked={petState.idleActions}
              onChange={(idleActions) => setSettings({ idleActions })}
            />
            <SettingRow
              id="pet-click-through"
              label={t("Click-through")}
              description={t("Clicks reach the page behind the pet instead of the pet itself.")}
              checked={petState.clickThrough}
              onChange={(clickThrough) => setSettings({ clickThrough })}
            />
            <SettingRow
              id="pet-tasks"
              label={t("Follow task status")}
              description={t(
                "Works while a task runs and reacts when one finishes or fails. Checks the task list every 20 seconds.",
              )}
              checked={petState.taskAwareness}
              onChange={(taskAwareness) => setSettings({ taskAwareness })}
            />
            <div className="flex gap-2 border-t pt-3">
              <Button
                variant="outline"
                size="sm"
                disabled={petState.position === null}
                onClick={() => setSettings({ position: null })}
              >
                <RotateCcw />
                {t("Reset position")}
              </Button>
              <Button variant="outline" size="sm" onClick={() => setSettings(petBehaviourDefaults())}>
                {t("Restore defaults")}
              </Button>
            </div>
          </div>
        </div>

        {/* ── gallery ── */}
        <div className="flex min-h-0 flex-1 flex-col lg:overflow-hidden">
          <div className="shrink-0 space-y-2 border-b p-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-52 flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={query}
                  aria-label={t("Search pets")}
                  placeholder={t("Search pets")}
                  className="pl-8"
                  onChange={(event) => dispatch({ type: "filtersChanged", patch: { query: event.target.value } })}
                />
              </div>
              <Select
                value={sort}
                onValueChange={(value) =>
                  dispatch({ type: "filtersChanged", patch: { sort: value === "name" ? "name" : "popular" } })
                }
              >
                <SelectTrigger className="w-36" aria-label={t("Sort by")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="popular">{t("Popularity")}</SelectItem>
                  <SelectItem value="name">{t("Name")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-muted-foreground text-xs">{t("Category")}</span>
              <FilterChip
                active={category === "all"}
                onClick={() => dispatch({ type: "filtersChanged", patch: { category: "all" } })}
              >
                {t("All")}
              </FilterChip>
              {categories.map((item) => (
                <FilterChip
                  key={item}
                  active={category === item}
                  onClick={() => dispatch({ type: "filtersChanged", patch: { category: item } })}
                >
                  {t(item)}
                </FilterChip>
              ))}
              <span className="pl-2 text-muted-foreground text-xs">{t("Version")}</span>
              {VERSIONS.map((item) => (
                <FilterChip
                  key={item}
                  active={version === item}
                  onClick={() => dispatch({ type: "filtersChanged", patch: { version: item } })}
                >
                  {item === "all" ? t("All") : `V${item}`}
                </FilterChip>
              ))}
            </div>
          </div>

          <div className="min-h-0 flex-1 p-4 lg:overflow-y-auto">
            {pets.length === 0 ? (
              <Empty className="border-0">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <SearchX />
                  </EmptyMedia>
                  <EmptyTitle>{t("No pets match these filters.")}</EmptyTitle>
                </EmptyHeader>
                <Button variant="outline" size="sm" onClick={() => dispatch({ type: "filtersCleared" })}>
                  {t("Clear filters")}
                </Button>
              </Empty>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-3">
                {pets.map((pet) => (
                  <PetCard key={pet.id} pet={pet} inUse={pet.id === active.id} onSelect={selectPet} />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function PetCard({
  pet,
  inUse,
  onSelect,
}: {
  readonly pet: PetCatalogEntry;
  readonly inUse: boolean;
  onSelect: (pet: PetCatalogEntry) => void;
}) {
  // A card waves at the pointer for as long as it stays over the card.
  const [greetedAt, setGreetedAt] = React.useState<number | null>(null);
  return (
    <button
      type="button"
      aria-pressed={inUse}
      title={t("Use this pet")}
      onClick={() => onSelect(pet)}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") setGreetedAt(performance.now());
      }}
      onPointerLeave={() => setGreetedAt(null)}
      className={cn(
        "relative flex cursor-pointer flex-col items-center gap-1 rounded-xl border p-3 pt-5 text-center transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        inUse && "border-primary ring-1 ring-primary",
      )}
    >
      {inUse && (
        <Badge className="absolute top-2 left-2" variant="default">
          {t("In use")}
        </Badge>
      )}
      {pet.version === 2 && (
        <Badge variant="outline" className="absolute top-2 right-2">
          V2
        </Badge>
      )}
      <div className="relative h-24 w-full">
        <PetSprite
          src={petSpritesheetUrl(pet)}
          version={pet.version}
          size={80}
          rows={CARD_ROWS}
          pose={greetedAt === null ? PET_IDLE_POSE : GREETING}
          replay={greetedAt ?? undefined}
          className="peer absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2"
        />
        <Skeleton className="absolute top-1/2 left-1/2 hidden size-20 -translate-x-1/2 -translate-y-1/2 rounded-full peer-data-[state=loading]:block" />
        <PawPrint className="absolute top-1/2 left-1/2 hidden size-6 -translate-x-1/2 -translate-y-1/2 text-muted-foreground peer-data-[state=failed]:block" />
      </div>
      <span className="w-full truncate font-medium text-sm">{petDisplayName(pet, locale)}</span>
      <span className="w-full truncate text-muted-foreground text-xs">{t("by {author}", { author: pet.author })}</span>
    </button>
  );
}

function FilterChip({
  active,
  children,
  onClick,
}: {
  readonly active: boolean;
  readonly children: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <Button
      size="xs"
      variant={active ? "secondary" : "ghost"}
      aria-pressed={active}
      className="rounded-full"
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

function SliderRow({
  label,
  display,
  value,
  range,
  onChange,
}: {
  readonly label: string;
  readonly display: string;
  readonly value: number;
  readonly range: { readonly min: number; readonly max: number; readonly step: number };
  onChange: (value: number) => void;
}) {
  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between">
        <Label className="font-normal text-sm">{label}</Label>
        <span className="text-muted-foreground text-xs tabular-nums">{display}</span>
      </div>
      <Slider
        value={[value]}
        min={range.min}
        max={range.max}
        step={range.step}
        aria-label={label}
        onValueChange={([next]) => onChange(next)}
      />
    </div>
  );
}

function SettingRow({
  id,
  label,
  description,
  checked,
  disabled = false,
  onChange,
}: {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly checked: boolean;
  readonly disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="grid gap-1">
        <Label htmlFor={id} className="font-normal text-sm leading-tight">
          {label}
        </Label>
        <p className="text-muted-foreground text-xs">{description}</p>
      </div>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </div>
  );
}

function CreditsDialog({ pet, name }: { readonly pet: PetCatalogEntry; readonly name: string }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button variant="link" size="xs" className="px-0" onClick={() => setOpen(true)}>
        {t("Credits")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("Credits: {name}", { name })}</DialogTitle>
            <DialogDescription>
              {t("The artwork keeps the license its author gave it. Pets are bundled from awesome-codex-pet.")}
            </DialogDescription>
          </DialogHeader>
          <dl className="grid gap-3 text-sm">
            <CreditTerm label={t("Author")}>
              <span>
                {pet.author}
                {pet.authorUrl && (
                  <>
                    {" · "}
                    <a
                      href={pet.authorUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="break-all text-primary underline-offset-2 hover:underline"
                    >
                      {pet.authorUrl}
                    </a>
                  </>
                )}
              </span>
            </CreditTerm>
            <CreditTerm label={t("License")}>
              <span className="whitespace-pre-wrap break-words">{pet.license}</span>
            </CreditTerm>
            {pet.attribution && (
              <CreditTerm label={t("Attribution")}>
                <span className="whitespace-pre-wrap break-words">{pet.attribution}</span>
              </CreditTerm>
            )}
            <CreditTerm label={t("Source")}>
              <a
                href={pet.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-start gap-1 break-all text-primary underline-offset-2 hover:underline"
              >
                {pet.sourceUrl}
                <ExternalLink className="mt-0.5 size-3 shrink-0" />
              </a>
            </CreditTerm>
          </dl>
          <a
            href="/pets/LICENSE.txt"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-primary text-xs underline-offset-2 hover:underline"
          >
            {t("Full license notice")}
            <ExternalLink className="size-3" />
          </a>
        </DialogContent>
      </Dialog>
    </>
  );
}

function CreditTerm({ label, children }: { readonly label: string; readonly children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="grid gap-1">{children}</dd>
    </div>
  );
}
