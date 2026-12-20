import catalog from "./catalog.json";

/** Primary categories of the upstream gallery. */
export const PET_CATEGORIES = [
  "Animals",
  "Anime Characters",
  "Fantasy Creatures",
  "Game Characters",
  "Human Avatars",
  "Mascots",
  "Memes",
  "Objects & Props",
  "Original Characters",
  "Others",
  "Robots",
] as const;
export type PetCategory = (typeof PET_CATEGORIES)[number];

/** One bundled pet, as scripts/import-pets.mjs writes it. */
export interface PetCatalogEntry {
  id: string;
  /** English name, or the author's own spelling when there is no English one. */
  name: string;
  /** Simplified Chinese name when the author provided one. */
  nameZh: string | null;
  /** The name exactly as the author wrote it, for the search. */
  fallbackName: string;
  author: string;
  authorUrl: string;
  category: PetCategory;
  description: string;
  /** Sprite contract version; v2 sheets add 16 look directions. */
  version: 1 | 2;
  license: string;
  attribution: string;
  sourceUrl: string;
  /** Installs counted by the upstream gallery when the pet was imported. */
  installs: number;
}

export const petCatalog = catalog as readonly PetCatalogEntry[];

/** The pet a new browser starts with: a v2 one from the featured set, so the look-around shows. */
export const DEFAULT_PET_ID = "citlali--zaytsevzy";

export function getPet(id: string): PetCatalogEntry | undefined {
  for (const pet of petCatalog) {
    if (pet.id === id) return pet;
  }
  return undefined;
}

/** The default pet, or the most installed one when the default is not bundled. */
export function defaultPet(): PetCatalogEntry | undefined {
  const featured = getPet(DEFAULT_PET_ID);
  if (featured) return featured;
  let mostInstalled: PetCatalogEntry | undefined;
  for (const pet of petCatalog) {
    if (!mostInstalled || pet.installs > mostInstalled.installs) mostInstalled = pet;
  }
  return mostInstalled;
}

/** The name for a UI locale (the code from `@/i18n`): the Chinese one where the author provided it. */
export function petDisplayName(pet: PetCatalogEntry, uiLocale: string): string {
  return uiLocale.startsWith("zh") && pet.nameZh ? pet.nameZh : pet.name;
}

export function petSpritesheetUrl(pet: PetCatalogEntry): string {
  return `/pets/${encodeURIComponent(pet.id)}/spritesheet.webp`;
}
