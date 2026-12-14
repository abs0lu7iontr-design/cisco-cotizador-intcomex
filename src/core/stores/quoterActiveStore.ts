// ============================================================================
// CISCO AUTOMATED - ZUSTAND 5 ACTIVE QUOTER SLICE STORE
// Selectores atómicos (isClientMode, isProcessing, activeTotals) para evitar
// re-renders en cascada de componentes visuales sin tocar el contexto maestro.
// ============================================================================

import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';

export interface ActiveQuoterTotals {
  estimateId: string;
  dealId: string;
  itemsCount: number;
  originalProductTotal: number;
  finalTotalPrice: number;
  preserveSavedPrices: boolean;
}

const EMPTY_TOTALS: ActiveQuoterTotals = {
  estimateId: '',
  dealId: '',
  itemsCount: 0,
  originalProductTotal: 0,
  finalTotalPrice: 0,
  preserveSavedPrices: false,
};

interface QuoterActiveStoreState {
  isClientMode: boolean;
  isProcessing: boolean;
  activeTotals: ActiveQuoterTotals;
  syncQuoterSnapshot: (snapshot: {
    isClientMode: boolean;
    isProcessing: boolean;
    activeTotals: ActiveQuoterTotals;
  }) => void;
}

export const useQuoterActiveStore = create<QuoterActiveStoreState>((set) => ({
  isClientMode: false,
  isProcessing: false,
  activeTotals: EMPTY_TOTALS,
  syncQuoterSnapshot: (snapshot) =>
    set((prev) => {
      const sameMode = prev.isClientMode === snapshot.isClientMode;
      const sameProc = prev.isProcessing === snapshot.isProcessing;
      const a = prev.activeTotals;
      const b = snapshot.activeTotals;
      const sameTotals =
        a.estimateId === b.estimateId &&
        a.dealId === b.dealId &&
        a.itemsCount === b.itemsCount &&
        a.originalProductTotal === b.originalProductTotal &&
        a.finalTotalPrice === b.finalTotalPrice &&
        a.preserveSavedPrices === b.preserveSavedPrices;
      if (sameMode && sameProc && sameTotals) return prev;
      return {
        isClientMode: snapshot.isClientMode,
        isProcessing: snapshot.isProcessing,
        activeTotals: snapshot.activeTotals,
      };
    }),
}));

export const useIsClientMode = (): boolean => useQuoterActiveStore((s) => s.isClientMode);
export const useQuoterProcessing = (): boolean => useQuoterActiveStore((s) => s.isProcessing);
export const useQuoterTotals = (): ActiveQuoterTotals =>
  useQuoterActiveStore(useShallow((s) => s.activeTotals));
