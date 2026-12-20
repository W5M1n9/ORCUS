// Search, filters and ordering of the pet gallery.

import { PET_CATEGORIES, type PetCatalogEntry, type PetCategory, petDisplayName } from "./pet-catalog";

export type PetSort = "popular" | "name";

export interface PetFilter {
  /** Matched against names, author and description; every word must appear. */
  query: string;
  category: PetCategory | "all";
  version: "all" | 1 | 2;
  sort: PetSort;
}

export const PET_FILTER_DEFAULTS: PetFilter = { query: "", category: "all", version: "all", sort: "popular" };

/** The categories that have at least one pet, in gallery order. */
export function petCategoriesInUse(pets: readonly PetCatalogEntry[]): PetCategory[] {
  const present = new Set(pets.map((pet) => pet.category));
  return PET_CATEGORIES.filter((category) => present.has(category));
}

/** The pets matching a filter, in its order. */
export function filterPets(pets: readonly PetCatalogEntry[], filter: PetFilter, uiLocale: string): PetCatalogEntry[] {
  const words = filter.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matched = pets.filter((pet) => {
    if (filter.category !== "all" && pet.category !== filter.category) return false;
    if (filter.version !== "all" && pet.version !== filter.version) return false;
    const haystack = [pet.name, pet.nameZh ?? "", pet.fallbackName, pet.author, pet.description]
      .join("\n")
      .toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
  const byName = (a: PetCatalogEntry, b: PetCatalogEntry) =>
    petDisplayName(a, uiLocale).localeCompare(petDisplayName(b, uiLocale), uiLocale, { numeric: true }) ||
    a.id.localeCompare(b.id);
  // The stable copy keeps equal installs and names in a fixed order across engines.
  return filter.sort === "name"
    ? [...matched].sort(byName)
    : [...matched].sort((a, b) => b.installs - a.installs || byName(a, b));
}
