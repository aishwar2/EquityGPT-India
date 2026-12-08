"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

import type { UserProfile } from "@/lib/types";

interface AppState {
  theme: "dark" | "light";
  toggleTheme: () => void;
  setTheme: (theme: "dark" | "light") => void;

  accessToken: string | null;
  refreshToken: string | null;
  user: UserProfile | null;
  setAuth: (accessToken: string, refreshToken: string, user: UserProfile) => void;
  logout: () => void;

  selectedModel: "llama3.2" | "qwen2.5";
  setSelectedModel: (model: "llama3.2" | "qwen2.5") => void;

  activeTicker: string;
  setActiveTicker: (ticker: string) => void;

  hasHydrated: boolean;
  setHasHydrated: (hydrated: boolean) => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      theme: "light",
      toggleTheme: () =>
        set((state) => ({ theme: state.theme === "dark" ? "light" : "dark" })),
      setTheme: (theme) => set({ theme }),

      accessToken: null,
      refreshToken: null,
      user: null,
      setAuth: (accessToken, refreshToken, user) =>
        set({
          accessToken,
          refreshToken,
          user,
          selectedModel: user.preferred_model || "llama3.2",
        }),
      logout: () => set({ accessToken: null, refreshToken: null, user: null }),

      selectedModel: "llama3.2",
      setSelectedModel: (selectedModel) => set({ selectedModel }),

      activeTicker: "RELIANCE",
      setActiveTicker: (activeTicker) => set({ activeTicker }),

      hasHydrated: false,
      setHasHydrated: (hasHydrated) => set({ hasHydrated }),
    }),
    {
      name: "marketmitra-store",
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated(true);
      },
      partialize: (state) => ({
        theme: state.theme,
        accessToken: state.accessToken,
        refreshToken: state.refreshToken,
        user: state.user,
        selectedModel: state.selectedModel,
        activeTicker: state.activeTicker,
      }),
    }
  )
);
