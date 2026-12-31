export {
  type ExternalStore,
  type StoreListener,
  createExternalStore,
  createStoreHook,
  shallowEqual,
} from "./storeFactory";

export {
  type PlaybackStoreState,
  INITIAL_PLAYBACK_STATE,
  playbackStore,
  resetPlaybackStoreForTest,
  setPlaybackDevices,
  setPlaybackStatus,
  setPlaybackVolume,
  updatePlaybackState,
  usePlaybackStore,
} from "./playbackStore";

export {
  type SettingsStoreState,
  INITIAL_SETTINGS_STATE,
  patchSettings,
  resetSettingsStoreForTest,
  setSettingsError,
  setSettingsSaving,
  setSettingsSnapshot,
  settingsStore,
  useSettingsStore,
} from "./settingsStore";

export {
  type AuthStatus,
  type AuthStoreState,
  INITIAL_AUTH_STATE,
  authStore,
  markAuthenticated,
  markUnauthenticated,
  resetAuthStoreForTest,
  setAuthState,
  useAuthStore,
} from "./authStore";

export {
  type ModalNavStoreState,
  INITIAL_MODAL_NAV_STATE,
  modalNavStore,
  navigateModalBack,
  navigateModalMode,
  resetModalNavStoreForTest,
  setModalSearchFocused,
  setModalTvLayout,
  useModalNavStore,
} from "./modalNavStore";

export {
  POLL_IDLE_MS,
  POLL_PLAYING_MS,
  acquireStatusSync,
  refreshStatusNow,
  resetStatusSyncForTest,
  setStatusFetcher,
  shouldAcceptStatusSeq,
  subscribeStatusPollTick,
  useStatusSync,
} from "./statusSync";
