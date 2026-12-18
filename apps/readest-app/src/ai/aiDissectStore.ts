import { create } from 'zustand';

interface AiDissectState {
  isAiPanelVisible: boolean;
  /** Book key the panel is bound to (matches readerStore's bookKey). */
  aiPanelBookKey: string;
  setAiPanelVisible: (visible: boolean) => void;
  setAiPanelBookKey: (bookKey: string) => void;
  toggleAiPanel: () => void;
}

export const useAiDissectStore = create<AiDissectState>((set, get) => ({
  isAiPanelVisible: false,
  aiPanelBookKey: '',
  setAiPanelVisible: (visible) => set({ isAiPanelVisible: visible }),
  setAiPanelBookKey: (bookKey) => set({ aiPanelBookKey: bookKey }),
  toggleAiPanel: () => set((state) => ({ isAiPanelVisible: !state.isAiPanelVisible })),
}));
