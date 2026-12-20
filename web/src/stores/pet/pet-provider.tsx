"use client";

import { createContext, type ReactNode, useContext, useEffect, useState } from "react";

import { type StoreApi, useStore } from "zustand";

import { getLocalStorageValue, setLocalStorageValue } from "@/lib/local-storage.client";
import { PET_STORAGE_KEY, parsePetSettings, petSettingsOf } from "@/lib/pet/pet-settings";

import { createPetStore, type PetState } from "./pet-store";

const PetStoreContext = createContext<StoreApi<PetState> | null>(null);

export const PetStoreProvider = ({ children }: { children: ReactNode }) => {
  const [store] = useState<StoreApi<PetState>>(() => createPetStore());

  useEffect(() => {
    // Read after mount: the static export renders the defaults, and reading storage during
    // render would make hydration disagree with that markup.
    store.setState({ ...parsePetSettings(getLocalStorageValue(PET_STORAGE_KEY)), isSynced: true });
    let stored = JSON.stringify(petSettingsOf(store.getState()));
    const unsubscribe = store.subscribe((state) => {
      const next = JSON.stringify(petSettingsOf(state));
      if (next === stored) return;
      stored = next;
      setLocalStorageValue(PET_STORAGE_KEY, next);
    });
    // A pet changed in one tab follows into the others.
    const onStorage = (event: StorageEvent) => {
      if (event.key !== PET_STORAGE_KEY) return;
      store.setState(parsePetSettings(event.newValue));
      stored = JSON.stringify(petSettingsOf(store.getState()));
    };
    window.addEventListener("storage", onStorage);
    return () => {
      unsubscribe();
      window.removeEventListener("storage", onStorage);
    };
  }, [store]);

  return <PetStoreContext.Provider value={store}>{children}</PetStoreContext.Provider>;
};

export const usePetStore = <T,>(selector: (state: PetState) => T): T => {
  const store = useContext(PetStoreContext);
  if (!store) throw new Error("Missing PetStoreProvider");
  return useStore(store, selector);
};
