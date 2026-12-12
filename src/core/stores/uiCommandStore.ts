// ============================================================================
// CISCO AUTOMATED v2.37.0 - ATOMIC ZUSTAND UI & WORKER STORE
// Aísla el estado de alta frecuencia (Command Palette Ctrl+K, progreso Excel
// Worker, presencia en tiempo real y filtros BI) fuera de CiscoAutomatedProvider
// para evitar re-renders masivos del árbol principal.
// ============================================================================

import { create } from 'zustand';

export interface ActivePresencePeer {
  sessionId: string;
  username: string;
  fullName: string;
  estimateId: string;
  mode: 'viewing' | 'editing';
  updatedAt: number;
}

export interface ExcelWorkerProgressState {
  active: boolean;
  label: string;
  percent: number;
  engine: 'worker' | 'main-thread';
}

export interface BiCrossFilterState {
  selectedPartner: string | null;
  selectedMonth: string | null;
}

interface UiCommandStoreState {
  isCommandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;
  toggleCommandPalette: () => void;

  excelWorkerProgress: ExcelWorkerProgressState;
  setExcelWorkerProgress: (progress: Partial<ExcelWorkerProgressState>) => void;
  resetExcelWorkerProgress: () => void;

  activePeers: ActivePresencePeer[];
  setActivePeers: (peers: ActivePresencePeer[]) => void;

  biFilter: BiCrossFilterState;
  setBiPartnerFilter: (partner: string | null) => void;
  setBiMonthFilter: (month: string | null) => void;
  clearBiFilters: () => void;
}

const IDLE_WORKER_PROGRESS: ExcelWorkerProgressState = {
  active: false,
  label: '',
  percent: 0,
  engine: 'worker',
};

export const useUiCommandStore = create<UiCommandStoreState>((set) => ({
  isCommandPaletteOpen: false,
  setCommandPaletteOpen: (open) => set({ isCommandPaletteOpen: open }),
  toggleCommandPalette: () => set((s) => ({ isCommandPaletteOpen: !s.isCommandPaletteOpen })),

  excelWorkerProgress: IDLE_WORKER_PROGRESS,
  setExcelWorkerProgress: (progress) =>
    set((s) => ({
      excelWorkerProgress: { ...s.excelWorkerProgress, ...progress },
    })),
  resetExcelWorkerProgress: () => set({ excelWorkerProgress: IDLE_WORKER_PROGRESS }),

  activePeers: [],
  setActivePeers: (peers) => set({ activePeers: peers }),

  biFilter: { selectedPartner: null, selectedMonth: null },
  setBiPartnerFilter: (selectedPartner) =>
    set((s) => ({
      biFilter: {
        ...s.biFilter,
        selectedPartner: s.biFilter.selectedPartner === selectedPartner ? null : selectedPartner,
      },
    })),
  setBiMonthFilter: (selectedMonth) =>
    set((s) => ({
      biFilter: {
        ...s.biFilter,
        selectedMonth: s.biFilter.selectedMonth === selectedMonth ? null : selectedMonth,
      },
    })),
  clearBiFilters: () => set({ biFilter: { selectedPartner: null, selectedMonth: null } }),
}));
