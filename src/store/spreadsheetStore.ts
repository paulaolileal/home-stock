import { create } from "zustand";
import { persist } from "zustand/middleware";

// Identifies whose spreadsheet link is being read/written. `id` is the
// Supabase Auth (GoTrue) user's uuid — the primary key going forward.
// `email` is kept for lookup/write-through compatibility with accounts
// linked before the migration to Supabase Auth (see CLAUDE.md).
export interface SpreadsheetIdentity {
  id: string;
  email: string;
}

interface SpreadsheetState {
  byUserId: Record<string, string>;
  byEmail: Record<string, string>;
  getSpreadsheetId: (user: SpreadsheetIdentity) => string | undefined;
  setSpreadsheetId: (user: SpreadsheetIdentity, id: string) => void;
  clearSpreadsheetId: (user: SpreadsheetIdentity) => void;
}

export const useSpreadsheetStore = create<SpreadsheetState>()(
  persist(
    (set, get) => ({
      byUserId: {},
      byEmail: {},
      getSpreadsheetId: (user) => get().byUserId[user.id] ?? get().byEmail[user.email],
      setSpreadsheetId: (user, id) =>
        set((s) => ({
          byUserId: { ...s.byUserId, [user.id]: id },
          byEmail: { ...s.byEmail, [user.email]: id },
        })),
      clearSpreadsheetId: (user) =>
        set((s) => {
          const { [user.id]: _removedById, ...byUserId } = s.byUserId;
          const { [user.email]: _removedByEmail, ...byEmail } = s.byEmail;
          return { byUserId, byEmail };
        }),
    }),
    { name: "homestock:spreadsheets" },
  ),
);
