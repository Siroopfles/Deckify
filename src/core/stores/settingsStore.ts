import type { EngineSettings } from "../../contracts/types";
import { createExternalStore, createStoreHook } from "./storeFactory";

export interface SettingsStoreState {
  settings: Partial<EngineSettings> | null;
  loaded: boolean;
  saving: boolean;
  error: string | null;
}

export const INITIAL_SETTINGS_STATE: SettingsStoreState = {
  settings: null,
  loaded: false,
  saving: false,
  error: null,
};

export const settingsStore = createExternalStore<SettingsStoreState>(INITIAL_SETTINGS_STATE);

export const useSettingsStore = createStoreHook(settingsStore);

export function setSettingsSnapshot(settings: Partial<EngineSettings> | null): void {
  settingsStore.setState({
    settings,
    loaded: settings !== null,
    error: null,
  });
}

export function patchSettings(patch: Partial<EngineSettings>): void {
  settingsStore.setState((prev) => {
    if (prev.settings !== null && prev.loaded && prev.error === null) {
      const keys = Object.keys(patch) as Array<keyof EngineSettings>;
      if (keys.every((k) => Object.is(prev.settings![k], patch[k]))) {
        return {};
      }
    }
    return {
      settings: { ...(prev.settings ?? {}), ...patch },
      loaded: true,
      error: null,
    };
  });
}

export function setSettingsSaving(saving: boolean): void {
  settingsStore.setState({ saving });
}

export function setSettingsError(error: string | null): void {
  settingsStore.setState({ error, saving: false });
}

export function resetSettingsStoreForTest(): void {
  settingsStore.reset();
}
