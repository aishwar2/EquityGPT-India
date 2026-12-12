"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

import type { AIModelOption, UserProfile } from "@/lib/types";

export interface MutualFundInvestment {
  date: string;
  amount: number;
  units: number;
  nav: number;
}

export interface TrackedMutualFund {
  scheme_code: number;
  scheme_name: string;
  category: string;
  units: number;
  invested_amount: number;
  average_nav: number;
  latest_nav: number;
  latest_nav_date?: string;
  investments?: MutualFundInvestment[];
  unattributed_invested_amount?: number;
  sip_monthly_amount?: number;
  sip_day?: number;
}

export interface PortfolioHistorySnapshot {
  userId: number;
  date: string;
  currentValue: number;
  investedAmount: number;
  holdings?: Array<{
    ticker: string;
    cmp: number;
    currentValue: number;
    quantity: number;
  }>;
}

interface AppState {
  theme: "dark" | "light";
  toggleTheme: () => void;
  setTheme: (theme: "dark" | "light") => void;

  accessToken: string | null;
  refreshToken: string | null;
  user: UserProfile | null;
  setAuth: (accessToken: string, refreshToken: string, user: UserProfile) => void;
  logout: () => void;
  profileImage: string | null;
  setProfileImage: (profileImage: string | null) => void;

  trackedMutualFunds: TrackedMutualFund[];
  trackedMutualFundsOwnerId: number | null;
  setTrackedMutualFunds: (funds: TrackedMutualFund[]) => void;
  portfolioHistorySnapshots: PortfolioHistorySnapshot[];
  recordPortfolioSnapshot: (snapshot: PortfolioHistorySnapshot) => void;
  setPortfolioHistorySnapshots: (snapshots: PortfolioHistorySnapshot[]) => void;

  selectedModel: AIModelOption;
  setSelectedModel: (model: AIModelOption) => void;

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
        set((state) => ({
          accessToken,
          refreshToken,
          user,
          profileImage: user.profile_image ?? null,
          selectedModel: user.preferred_model || "gemini",
          trackedMutualFunds:
            state.trackedMutualFundsOwnerId === null ||
            state.trackedMutualFundsOwnerId === user.id
              ? state.trackedMutualFunds
              : [],
          trackedMutualFundsOwnerId: user.id,
        })),
      logout: () => set({ accessToken: null, refreshToken: null, user: null, profileImage: null }),
      profileImage: null,
      setProfileImage: (profileImage) => set({ profileImage }),

      trackedMutualFunds: [],
      trackedMutualFundsOwnerId: null,
      setTrackedMutualFunds: (trackedMutualFunds) =>
        set((state) => ({
          trackedMutualFunds,
          trackedMutualFundsOwnerId: state.user?.id ?? state.trackedMutualFundsOwnerId,
        })),
      portfolioHistorySnapshots: [],
      recordPortfolioSnapshot: (snapshot) =>
        set((state) => {
          const otherUsers = state.portfolioHistorySnapshots.filter(
            (entry) => entry.userId !== snapshot.userId
          );
          const thisUsers = state.portfolioHistorySnapshots
            .filter((entry) => entry.userId === snapshot.userId && entry.date !== snapshot.date)
            .concat(snapshot)
            .sort((a, b) => a.date.localeCompare(b.date))
            .slice(-500);
          return { portfolioHistorySnapshots: [...otherUsers, ...thisUsers] };
        }),
      setPortfolioHistorySnapshots: (portfolioHistorySnapshots) =>
        set({ portfolioHistorySnapshots }),

      selectedModel: "gemini",
      setSelectedModel: (selectedModel) => set({ selectedModel }),

      activeTicker: "RELIANCE",
      setActiveTicker: (activeTicker) => set({ activeTicker }),

      hasHydrated: false,
      setHasHydrated: (hasHydrated) => set({ hasHydrated }),
    }),
    {
      name: "marketmitra-store",
      onRehydrateStorage: () => (state) => {
        if (state?.user && state.trackedMutualFundsOwnerId == null) {
          state.setTrackedMutualFunds(state.trackedMutualFunds);
        }
        state?.setHasHydrated(true);
      },
      partialize: (state) => ({
        theme: state.theme,
        accessToken: state.accessToken,
        refreshToken: state.refreshToken,
        user: state.user ? { ...state.user, profile_image: null } : null,
        profileImage: state.profileImage,
        trackedMutualFunds: state.trackedMutualFunds,
        trackedMutualFundsOwnerId: state.trackedMutualFundsOwnerId,
        portfolioHistorySnapshots: state.portfolioHistorySnapshots,
        selectedModel: state.selectedModel,
        activeTicker: state.activeTicker,
      }),
    }
  )
);
