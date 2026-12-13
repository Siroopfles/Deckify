import { FC } from "react";
import type { ChordBindingsMap, StatusResponse } from "../../contracts/types";
import { isFeatureActive } from "../../contracts/types";
import { useTranslation } from "../../i18n";
import type { SettingsEntry } from "./settingsRegistry";
import {
  renderControllerNavCard,
  renderNotificationsChordsCard,
  useSettingsTabController,
} from "./settingsCards";

export interface ControlsChordsCategoryProps {
  status: StatusResponse | null;
  c: ReturnType<typeof useSettingsTabController>;
  t: ReturnType<typeof useTranslation>["t"];
  currentChordBindings: ChordBindingsMap;
  handleSaveChordBindings: (next: ChordBindingsMap) => Promise<boolean>;
  showToast: (msg: string) => void;
  refreshStatus: () => void;
}

export function buildControlsChordsEntries({
  status,
  c,
  t,
  currentChordBindings,
  handleSaveChordBindings,
  showToast,
  refreshStatus,
}: ControlsChordsCategoryProps): SettingsEntry[] {
  const ls = c.localSettings;
  return [
    {
      id: "controls-chords",
      categoryId: "controls_chords",
      title: "Notifications & Chords",
      keywords: "chord shortcut button binding notifications toast gamepad steam qam",
      node: renderNotificationsChordsCard({
        status,
        localSettings: ls,
        chordsActive: isFeatureActive(c.effectiveFeatureStatuses, "input_chords"),
        currentChordBindings,
        handleSaveChordBindings,
        updateSetting: c.updateSetting,
        showToast,
        refreshStatus,
        t,
      }),
    },
    {
      id: "controls-controller-nav",
      categoryId: "controls_chords",
      title: "Controller Navigation",
      keywords: "controller d-pad trigger l2 r2 page size seek seconds navigation",
      node: renderControllerNavCard({
        status,
        localSettings: ls,
        updateSetting: c.updateSetting,
        showToast,
      }),
    },
  ];
}

export const ControlsChordsCategory: FC<ControlsChordsCategoryProps> = (props) => (
  <>
    {buildControlsChordsEntries(props).map((entry) => (
      <div key={entry.id}>{entry.node}</div>
    ))}
  </>
);
