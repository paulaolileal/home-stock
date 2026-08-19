import { create } from "zustand";
import { persist } from "zustand/middleware";

interface CollapsedSectionsState {
  /** Keyed by a caller-chosen section id (e.g. "inventory:catId"). Absent/false = expanded. */
  collapsed: Record<string, boolean>;
  setCollapsed: (key: string, value: boolean) => void;
}

/** Persists which category sections the user collapsed, across inventory and shopping list. */
export const useCollapsedSectionsStore = create<CollapsedSectionsState>()(
  persist(
    (set) => ({
      collapsed: {},
      setCollapsed: (key, value) => set((s) => ({ collapsed: { ...s.collapsed, [key]: value } })),
    }),
    { name: "homestock:collapsed-sections" },
  ),
);
