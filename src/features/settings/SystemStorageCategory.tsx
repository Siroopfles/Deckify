import { FC } from "react";
import type { StatusResponse } from "../../contracts/types";
import { isFeatureActive } from "../../contracts/types";
import { useTranslation } from "../../i18n";
import { BackupManagerCard } from "./BackupManagerCard";
import { PrivacyDiagnosticsCard } from "./PrivacyDiagnosticsCard";
import { StorageDashboardCard } from "./StorageDashboardCard";
import { DeckyHealthRow } from "./DeckyHealthRow";
import type { SettingsEntry } from "./settingsRegistry";
import {
  OfflineTravelSection,
  SettingsMap,
  SettingsTabProps,
  firstDefined,
  renderDevDeprecationBanner,
  renderModulesAdvancedCard,
  renderResilienceSettingsCard,
  resolveOfflineProps,
  useSettingsTabController,
} from "./settingsCards";

export interface SystemStorageCategoryProps {
  props: SettingsTabProps;
  status: StatusResponse | null;
  c: ReturnType<typeof useSettingsTabController>;
  t: ReturnType<typeof useTranslation>["t"];
  showToast: (msg: string) => void;
  refreshStatus: () => void;
}

export function buildSystemStorageEntries({
  props,
  status,
  c,
  t,
  showToast,
  refreshStatus,
}: SystemStorageCategoryProps): SettingsEntry[] {
  const rs = status?.settings as SettingsMap | undefined;
  const ls = c.localSettings;
  const offline = resolveOfflineProps(props, ls, rs);

  const entries: SettingsEntry[] = [];

  if (c.isDevMode && c.deprecationWarnings.length > 0) {
    entries.push({
      id: "system-dev-deprecation",
      categoryId: "system_storage",
      title: "Deprecation Warnings",
      keywords: "dev mode deprecation warning migration",
      node: renderDevDeprecationBanner({ warnings: c.deprecationWarnings }),
    });
  }

  entries.push(
    {
      id: "system-storage-dashboard",
      categoryId: "system_storage",
      title: t("storageDashboard.title"),
      keywords: "storage cache disk usage image lyrics spotify offline clear free space",
      node: <StorageDashboardCard showToast={showToast} />,
    },
    {
      id: "system-decky-health",
      categoryId: "system_storage",
      title: t("deckyHealth.title"),
      keywords: "decky loader health runtime cef debugger 9229 version status",
      node: <DeckyHealthRow />,
    },
    {
      id: "system-offline-travel",
      categoryId: "system_storage",
      title: "Offline & Travel Mode",
      keywords: "offline travel mode downloads quota path outbox sync",
      node: (
        <OfflineTravelSection
          {...offline}
          onToggleTravelMode={props.onToggleTravelMode}
          onUpdateSetting={c.updateSetting}
          onReloadOfflineDownloads={props.onReloadOfflineDownloads}
          showToast={showToast}
          refreshStatus={refreshStatus}
        />
      ),
    },
    {
      id: "system-resilience",
      categoryId: "system_storage",
      title: "Resilience & Auto-Recovery",
      keywords: "resilience recovery bookmark reconnect watchdog restart suspend",
      node: renderResilienceSettingsCard({
        status,
        localSettings: ls,
        resilienceStatus: firstDefined([c.liveResilienceStatus, status?.resilience_status], null),
        setLiveResilienceStatus: c.setLiveResilienceStatus,
        updateSetting: c.updateSetting,
        showToast,
        refreshStatus,
        t,
      }),
    },
  );

  if (isFeatureActive(c.effectiveFeatureStatuses, "backup")) {
    entries.push({
      id: "system-backup",
      categoryId: "system_storage",
      title: "Backup & Restore",
      keywords: "backup restore export import profile json",
      node: <BackupManagerCard refreshStatus={refreshStatus} showToast={showToast} />,
    });
  }

  entries.push(
    {
      id: "system-privacy-diagnostics",
      categoryId: "system_storage",
      title: "Privacy & Diagnostics",
      keywords: "privacy diagnostics logs telemetry export bug report clear",
      node: <PrivacyDiagnosticsCard refreshStatus={refreshStatus} showToast={showToast} />,
    },
    {
      id: "system-modules-advanced",
      categoryId: "system_storage",
      title: "Modules & Advanced",
      keywords: "modules features optional quarantine advanced toggle",
      node: renderModulesAdvancedCard({
        featureStatuses: c.effectiveFeatureStatuses,
        onToggleFeature: (id, en) => void c.handleToggleFeature(id, en),
      }),
    },
  );

  return entries;
}

export const SystemStorageCategory: FC<SystemStorageCategoryProps> = (props) => (
  <>
    {buildSystemStorageEntries(props).map((entry) => (
      <div key={entry.id}>{entry.node}</div>
    ))}
  </>
);
