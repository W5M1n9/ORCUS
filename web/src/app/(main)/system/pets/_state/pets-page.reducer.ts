import { PET_FILTER_DEFAULTS, type PetFilter } from "@/lib/pet/pet-gallery";
import type { PetAction } from "@/lib/pet/sprite-contract";
import { mergePatch } from "@/lib/reducers/slice";

/** An animation the playground can be asked for besides the sheet's own rows: cycling the look poses. */
export type StageAction = PetAction | "look";

export type PetsPageState = PetFilter & {
  /** The animation chosen in the playground; null leaves the pet to idle, look around and react. */
  action: StageAction | null;
  /** Bumped whenever an action is chosen, so choosing the same one again replays it. */
  replay: number;
};

export type PetsPageAction =
  | { type: "filtersChanged"; patch: Partial<PetFilter> }
  | { type: "filtersCleared" }
  | { type: "actionChosen"; action: StageAction | null };

export const initialPetsPageState: PetsPageState = { ...PET_FILTER_DEFAULTS, action: null, replay: 0 };

export function petsPageReducer(state: PetsPageState, action: PetsPageAction): PetsPageState {
  switch (action.type) {
    case "filtersChanged":
      return mergePatch<PetsPageState>(state, action.patch);
    case "filtersCleared":
      return mergePatch<PetsPageState>(state, PET_FILTER_DEFAULTS);
    case "actionChosen":
      if (action.action === null) return mergePatch(state, { action: null });
      return {
        action: action.action,
        replay: state.replay + 1,
        query: state.query,
        category: state.category,
        version: state.version,
        sort: state.sort,
      };
  }
}
