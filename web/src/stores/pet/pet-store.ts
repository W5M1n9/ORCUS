import { createStore } from "zustand/vanilla";

import { normalizePetSettings, PET_DEFAULTS, type PetSettings } from "@/lib/pet/pet-settings";
import type { PetAction } from "@/lib/pet/sprite-contract";

/** An action another part of the UI asked the floating pet to play; `nonce` makes each request distinct. */
export interface PetCue {
  action: PetAction;
  nonce: number;
}

export type PetState = PetSettings & {
  cue: PetCue | null;
  /** false until the saved settings have been read in the browser. */
  isSynced: boolean;
  setSettings: (patch: Partial<PetSettings>) => void;
  cueAction: (action: PetAction) => void;
  setIsSynced: (value: boolean) => void;
};

export const createPetStore = (init?: Partial<PetSettings>) =>
  createStore<PetState>()((set) => ({
    ...PET_DEFAULTS,
    ...init,
    cue: null,
    isSynced: false,
    setSettings: (patch) => set(normalizePetSettings(patch)),
    cueAction: (action) => set((state) => ({ cue: { action, nonce: (state.cue?.nonce ?? 0) + 1 } })),
    setIsSynced: (value) => set({ isSynced: value }),
  }));
