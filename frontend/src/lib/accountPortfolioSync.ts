import { marketApi } from "@/lib/api";
import type { PortfolioHistorySnapshot } from "@/store/useAppStore";
import { useAppStore } from "@/store/useAppStore";

export async function syncAccountPortfolioHistory(
  userId: number,
  latestSnapshot?: PortfolioHistorySnapshot
): Promise<void> {
  const remoteHistory = await marketApi.getPortfolioHistory(userId);
  const state = useAppStore.getState();
  const historyByDate = new Map<string, PortfolioHistorySnapshot>();
  for (const snapshot of remoteHistory) historyByDate.set(snapshot.date, snapshot);
  for (const snapshot of state.portfolioHistorySnapshots) {
    if (snapshot.userId === userId) historyByDate.set(snapshot.date, snapshot);
  }
  if (latestSnapshot) historyByDate.set(latestSnapshot.date, latestSnapshot);

  const mergedHistory = [...historyByDate.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-500);
  useAppStore.getState().setPortfolioHistorySnapshots([
    ...useAppStore
      .getState()
      .portfolioHistorySnapshots.filter((snapshot) => snapshot.userId !== userId),
    ...mergedHistory,
  ]);
  await marketApi.syncPortfolioHistory(mergedHistory);
}

export async function syncAccountMutualFunds(userId: number): Promise<void> {
  const state = useAppStore.getState();
  const localFunds =
    state.trackedMutualFundsOwnerId === userId ? state.trackedMutualFunds : [];
  const { funds: remoteFunds } = await marketApi.getTrackedMutualFunds();

  if (remoteFunds.length > 0) {
    useAppStore.getState().setTrackedMutualFunds(remoteFunds);
    return;
  }
  if (localFunds.length > 0) {
    await marketApi.syncTrackedMutualFunds(localFunds);
  }
}
