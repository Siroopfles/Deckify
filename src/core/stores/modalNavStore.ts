import type { ViewMode } from "../../contracts/types";
import { createExternalStore, createStoreHook } from "./storeFactory";

export interface ModalNavStoreState {
  activeMode: ViewMode;
  previousMode: ViewMode | null;
  history: ViewMode[];
  isTvLayout: boolean;
  isSearchFocused: boolean;
}

export const INITIAL_MODAL_NAV_STATE: ModalNavStoreState = {
  activeMode: "now_playing",
  previousMode: null,
  history: [],
  isTvLayout: false,
  isSearchFocused: false,
};

const MAX_NAV_HISTORY = 12;

export const modalNavStore = createExternalStore<ModalNavStoreState>(INITIAL_MODAL_NAV_STATE);

export const useModalNavStore = createStoreHook(modalNavStore);

export function navigateModalMode(mode: ViewMode): void {
  modalNavStore.setState((prev) => {
    if (prev.activeMode === mode) return {};
    const nextHistory = [...prev.history, prev.activeMode].slice(-MAX_NAV_HISTORY);
    return {
      activeMode: mode,
      previousMode: prev.activeMode,
      history: nextHistory,
    };
  });
}

export function navigateModalBack(): ViewMode {
  let target: ViewMode = modalNavStore.getSnapshot().activeMode;
  modalNavStore.setState((prev) => {
    if (prev.history.length === 0) {
      target = prev.activeMode;
      return {};
    }
    const nextHistory = prev.history.slice(0, -1);
    target = prev.history[prev.history.length - 1];
    return {
      activeMode: target,
      previousMode: nextHistory.length > 0 ? nextHistory[nextHistory.length - 1] : null,
      history: nextHistory,
    };
  });
  return target;
}

export function setModalTvLayout(isTvLayout: boolean): void {
  modalNavStore.setState({ isTvLayout });
}

export function setModalSearchFocused(isSearchFocused: boolean): void {
  modalNavStore.setState({ isSearchFocused });
}

export function resetModalNavStoreForTest(): void {
  modalNavStore.reset();
}
