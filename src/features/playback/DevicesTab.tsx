import { FC, useState, useEffect, useCallback, useRef } from "react";
import { Focusable, SliderField } from "@decky/ui";
import { rpcClient } from "../../core/rpcClient";
import {
  FaCar,
  FaDesktop,
  FaGamepad,
  FaMobileAlt,
  FaQrcode,
  FaSpotify,
  FaSyncAlt,
  FaTabletAlt,
  FaTv,
  FaVolumeMute,
  FaVolumeUp,
} from "react-icons/fa";
import { DevicesResponse, JamSessionStatus, SpotifyDevice } from "../../contracts/types";
import { DeckifyPillButton, InteractiveRow } from "../../shared/components/InteractiveRow";
import { SkeletonList } from "../../shared/components/SkeletonLoader";
import { useTranslation } from "../../i18n";
import {
  WolDevicesSection,
  useWolHosts,
  type WolHostEntry,
} from "./DevicesWolHostRow";

export {
  isValidWolIpv4,
  isValidWolMac,
  isValidWolPort,
  parseWolHosts,
  type WolHostEntry,
} from "./DevicesWolHostRow";

export interface DevicesTabProps {
  showToast: (msg: string) => void;
  jamSession?: JamSessionStatus | null;
  onOpenJamModal?: () => void;
  onEndJam?: () => void;
  wolHosts?: WolHostEntry[];
}

export function getDeviceTypeIcon(type: string, isLocal: boolean) {
  if (isLocal || type === "GameConsole") return <FaGamepad size={18} />;
  if (type === "Computer") return <FaDesktop size={18} />;
  if (type === "Smartphone") return <FaMobileAlt size={18} />;
  if (type === "Tablet") return <FaTabletAlt size={18} />;
  if (type === "Speaker" || type === "AVR" || type === "CastAudio" || type === "AudioDongle") {
    return <FaVolumeUp size={18} />;
  }
  if (type === "TV" || type === "STB" || type === "CastVideo") return <FaTv size={18} />;
  if (type === "Automobile") return <FaCar size={18} />;
  return <FaSpotify size={18} />;
}

export function getEngineBadgeLabel(audioBackend?: string): string {
  if (audioBackend === "spotify_client") return "Spotify Client";
  if (audioBackend === "spotifyd") return "spotifyd";
  return "librespot";
}

export function isLocalDevice(device: SpotifyDevice, localName: string, localHostname?: string): boolean {
  const norm = (device.name ?? "").trim().toLowerCase();
  if (!norm) return false;
  const target = (localName ?? "").trim().toLowerCase();
  const host = (localHostname ?? "").trim().toLowerCase();
  return (target.length > 0 && norm === target) || (host.length > 0 && norm === host) || norm === "deckify";
}

export function canControlVolume(device: SpotifyDevice): boolean {
  return device.volume_percent !== null && !device.is_restricted && device.supports_volume !== false;
}

interface LocalDeckStatusCardProps {
  localDeviceName: string;
  hardwareLabel: string;
  engineLabel: string;
  engineStatus: "Active" | "Ready" | "Sleeping" | "Stopped";
  showPullCta: boolean;
  isPulling: boolean;
  onPullPlayback: () => void;
}

const LocalDeckStatusCard: FC<LocalDeckStatusCardProps> = ({
  localDeviceName,
  hardwareLabel,
  engineLabel,
  engineStatus,
  showPullCta,
  isPulling,
  onPullPlayback,
}) => {
  const statusColor = engineStatus === "Active" ? "var(--deckify-accent, #1DB954)" : "rgba(255,255,255,0.72)";
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        padding: "12px 16px",
        borderRadius: 10,
        background: "rgba(255,255,255,0.06)",
        marginBottom: 12,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0, flex: 1 }}>
        <FaGamepad size={18} style={{ flexShrink: 0, color: statusColor }} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            <span
              style={{
                fontSize: 14,
                fontWeight: 700,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {localDeviceName}
            </span>
            <span
              style={{
                fontSize: 11,
                fontWeight: 600,
                padding: "2px 8px",
                borderRadius: 999,
                background: "rgba(255,255,255,0.12)",
                flexShrink: 0,
              }}
            >
              {engineLabel}
            </span>
          </div>
          <div style={{ fontSize: 12, opacity: 0.65 }}>
            {`${hardwareLabel} Engine`} · <span style={{ color: statusColor, fontWeight: 600, whiteSpace: "nowrap" }}>{engineStatus}</span>
          </div>
        </div>
      </div>
      {showPullCta && (
        <DeckifyPillButton
          disabled={isPulling}
          onClick={onPullPlayback}
          style={{ width: "auto", minWidth: "auto", minHeight: 44, padding: "0 14px", flexShrink: 0 }}
        >
          {isPulling ? "Pulling..." : `Pull Playback to ${hardwareLabel}`}
        </DeckifyPillButton>
      )}
    </div>
  );
};

interface RemoteVolumeSectionProps {
  device: SpotifyDevice;
  volumeValue: number;
  onVolumeChange: (val: number) => void;
}

const RemoteVolumeSection: FC<RemoteVolumeSectionProps> = ({ device, volumeValue, onVolumeChange }) => {
  if (!canControlVolume(device)) {
    return (
      <div
        style={{
          marginTop: 12,
          padding: "12px 16px",
          borderRadius: 10,
          background: "rgba(255,255,255,0.04)",
          display: "flex",
          alignItems: "center",
          gap: 10,
          minWidth: 0,
          maxWidth: "100%",
          boxSizing: "border-box",
        }}
      >
        <FaVolumeMute size={16} style={{ flexShrink: 0, opacity: 0.7 }} />
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 700, whiteSpace: "nowrap" }}>Fixed Volume</div>
          <div style={{ fontSize: 12, opacity: 0.65 }}>This device does not support remote volume control.</div>
        </div>
      </div>
    );
  }
  return (
    <div style={{ marginTop: 12, padding: "8px 16px", borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
      <SliderField
        label={`Remote Volume — ${device.name}`}
        min={0}
        max={100}
        step={1}
        value={volumeValue}
        showValue
        valueSuffix="%"
        onChange={onVolumeChange}
      />
    </div>
  );
};

interface EmptyDevicesCardProps {
  hardwareLabel: string;
  isLoading: boolean;
  onWakeEngine: () => void;
  onRefresh: () => void;
}

const EmptyDevicesCard: FC<EmptyDevicesCardProps> = ({ hardwareLabel, isLoading, onWakeEngine, onRefresh }) => (
  <div style={{ padding: 16, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
    <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>No Spotify Connect Devices Found</div>
    <div style={{ fontSize: 14, opacity: 0.75, marginBottom: 12 }}>
      Make sure your {hardwareLabel} engine is awake or another Spotify Connect device is online, then select Wake Local
      Engine or Refresh.
    </div>
    <Focusable flow-children="horizontal" style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <DeckifyPillButton
        disabled={isLoading}
        onClick={onWakeEngine}
        style={{ width: "auto", minWidth: "auto", minHeight: 44, padding: "0 14px" }}
      >
        Wake Local Engine
      </DeckifyPillButton>
      <DeckifyPillButton
        disabled={isLoading}
        onClick={onRefresh}
        style={{ width: "auto", minWidth: "auto", minHeight: 44, padding: "0 14px" }}
      >
        Refresh
      </DeckifyPillButton>
    </Focusable>
  </div>
);

interface DeviceRowProps {
  device: SpotifyDevice;
  isLocal: boolean;
  hardwareLabel: string;
  engineLabel: string;
  onSelect: () => void;
}

const DeviceRow: FC<DeviceRowProps> = ({ device, isLocal, hardwareLabel, engineLabel, onSelect }) => {
  const fixedVolume = !canControlVolume(device);
  return (
    <InteractiveRow
      onClick={onSelect}
      active={device.is_active}
      style={{ justifyContent: "space-between", padding: "12px 16px", minHeight: 44, gap: 12 }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0, flex: 1 }}>
        <span style={{ flexShrink: 0, color: device.is_active ? "var(--deckify-accent, #1DB954)" : "#fff" }}>
          {getDeviceTypeIcon(device.type, isLocal)}
        </span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            <span
              style={{
                fontSize: 14,
                fontWeight: 700,
                color: device.is_active ? "var(--deckify-accent, #1DB954)" : "#fff",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {device.name}
            </span>
            {/* v8 ignore start -- unreachable: DeviceRow is only rendered for remoteDevices (isLocal={false}) */}
            {isLocal && (
              /* v8 ignore stop -- end unreachable local device badge */
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  padding: "2px 8px",
                  borderRadius: 999,
                  background: "rgba(255,255,255,0.12)",
                  flexShrink: 0,
                }}
              >
                {engineLabel}
              </span>
            )}
          </div>
          <div style={{ fontSize: 12, opacity: 0.65 }}>
            {device.type}
            {/* v8 ignore start -- unreachable: DeviceRow is only rendered for remoteDevices (isLocal={false}) */}
            {isLocal ? ` · ${hardwareLabel}` : ""}
            {/* v8 ignore stop -- end unreachable hardware label suffix */}
            {device.is_active ? " · Active" : ""}
          </div>
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
        {fixedVolume && (
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              fontSize: 11,
              padding: "2px 8px",
              borderRadius: 999,
              background: "rgba(255,255,255,0.1)",
              whiteSpace: "nowrap",
            }}
          >
            <FaVolumeMute size={11} /> Fixed Volume
          </span>
        )}
        {device.is_active && (
          <span style={{ fontSize: 12, color: "var(--deckify-accent, #1DB954)", fontWeight: 700, whiteSpace: "nowrap" }}>
            Active
          </span>
        )}
      </div>
    </InteractiveRow>
  );
};

function computeEngineStatus(
  localActive: boolean,
  engineRunning: boolean,
  engineSleeping: boolean,
): "Active" | "Ready" | "Sleeping" | "Stopped" {
  if (localActive) return "Active";
  if (engineSleeping) return "Sleeping";
  return engineRunning ? "Ready" : "Stopped";
}

function useDebouncedDeviceVolume(showToast: (msg: string) => void) {
  const [optimisticVolumes, setOptimisticVolumes] = useState<Record<string, number>>({});
  const volumeTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  useEffect(() => {
    const timers = volumeTimersRef.current;
    return () => {
      Object.values(timers).forEach(clearTimeout);
    };
  }, []);

  const handleVolumeChange = (device: SpotifyDevice, val: number) => {
    const fallbackVol = device.volume_percent ?? 50;
    setOptimisticVolumes((cur) => ({ ...cur, [device.id]: val }));
    const existingTimer = volumeTimersRef.current[device.id];
    if (existingTimer) clearTimeout(existingTimer);
    volumeTimersRef.current[device.id] = setTimeout(async () => {
      delete volumeTimersRef.current[device.id];
      try {
        const res = await rpcClient.setDeviceVolume(device.id, val);
        if (!res.ok) {
          setOptimisticVolumes((cur) => ({ ...cur, [device.id]: fallbackVol }));
          showToast("Failed to adjust device volume — the device may be offline or restricted.");
        }
      } catch {
        setOptimisticVolumes((cur) => ({ ...cur, [device.id]: fallbackVol }));
        showToast("Failed to adjust device volume — the device may be offline or restricted.");
      }
    }, 300);
  };

  const clearOptimisticVolumes = useCallback(() => {
    setOptimisticVolumes({});
  }, []);

  return { optimisticVolumes, handleVolumeChange, clearOptimisticVolumes };
}

const DEVICES_LOAD_ERROR = "Could not load Spotify Connect devices — check your network and press Refresh.";

function useDevicesHub(showToast: (msg: string) => void) {
  const [devices, setDevices] = useState<SpotifyDevice[]>([]);
  const [localDeviceName, setLocalDeviceName] = useState("Deckify");
  const [localHostname, setLocalHostname] = useState("");
  const [localHardwareLabel, setLocalHardwareLabel] = useState("Local Device");
  const [audioBackend, setAudioBackend] = useState("librespot");
  const [engineRunning, setEngineRunning] = useState(false);
  const [engineSleeping, setEngineSleeping] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isPulling, setIsPulling] = useState(false);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const { optimisticVolumes, handleVolumeChange, clearOptimisticVolumes } = useDebouncedDeviceVolume(showToast);
  const loadSeqRef = useRef(0);

  const loadDevices = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setIsLoading(true);
    try {
      const res = (await rpcClient.getDevices()) as unknown as DevicesResponse;
      if (seq !== loadSeqRef.current) return;
      if (res.ok) {
        setDevices(res.devices ?? []);
        clearOptimisticVolumes();
        if (res.local_device_name) setLocalDeviceName(res.local_device_name);
        if (res.local_hostname !== undefined) setLocalHostname(res.local_hostname);
        setLocalHardwareLabel(res.local_hardware_label || "Local Device");
        if (res.audio_backend) setAudioBackend(res.audio_backend);
        setEngineRunning(Boolean(res.engine_running));
        setEngineSleeping(Boolean(res.engine_sleeping));
      } else {
        showToast(DEVICES_LOAD_ERROR);
      }
    } catch {
      if (seq === loadSeqRef.current) showToast(DEVICES_LOAD_ERROR);
    } finally {
      if (seq === loadSeqRef.current) setIsLoading(false);
    }
  }, [showToast, clearOptimisticVolumes]);

  useEffect(() => {
    loadDevices();
  }, [loadDevices]);

  const handlePullPlayback = async () => {
    setIsPulling(true);
    const failMsg = `Could not pull playback to ${localHardwareLabel} — ensure the local engine is running and try again.`;
    try {
      const res = await rpcClient.pullPlaybackToDeck();
      showToast(res.ok ? `Playback pulled to ${localHardwareLabel}` : failMsg);
      await loadDevices();
    } catch {
      showToast(failMsg);
    } finally {
      setIsPulling(false);
    }
  };

  const handleWakeEngine = async () => {
    try {
      const res = audioBackend === "spotify_client" ? await rpcClient.startSpotifyClient() : await rpcClient.startLibrespot();
      /* v8 ignore start -- ast-v8-to-istanbul@1.0.8 counts [4,-2] on if(!res.ok); both branches tested in playbackR12Gap50B.test.tsx */
      if (!res.ok) showToast(res.error || "Failed to wake local engine");
      /* v8 ignore stop -- end ast-v8-to-istanbul@1.0.8 negative branch count workaround */
      await loadDevices();
    } catch {
      showToast("Failed to wake local engine");
    }
  };

  const handleSelectDevice = async (device: SpotifyDevice) => {
    setSelectedDeviceId(device.id);
    try {
      const res = await rpcClient.transferPlayback(device.id);
      showToast(res.ok ? `Transferred to ${device.name}` : res.error || `Failed to transfer to ${device.name}`);
      loadDevices();
    } catch {
      showToast(`Failed to transfer to ${device.name}`);
    }
  };

  return {
    devices, localDeviceName, localHostname, localHardwareLabel, audioBackend, engineRunning, engineSleeping,
    isLoading, isPulling, selectedDeviceId,
    optimisticVolumes, loadDevices, handlePullPlayback, handleWakeEngine, handleVolumeChange, handleSelectDevice,
  };
}

const DEVICES_JAM_BTN_STYLE = {
  width: "auto",
  minWidth: "auto",
  flexShrink: 0,
  minHeight: 36,
  padding: "6px 14px",
  borderRadius: 999,
  fontSize: 12,
  fontWeight: 700,
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
} as const;

function renderDevicesJamBar({
  jamSession,
  onOpenJamModal,
  onEndJam,
}: {
  jamSession?: JamSessionStatus | null;
  onOpenJamModal?: () => void;
  onEndJam?: () => void;
}) {
  const isActive = Boolean(jamSession?.active);
  const guestCount = typeof jamSession?.guest_count === "number" ? jamSession.guest_count : 0;
  const activeLabel = guestCount > 0 ? `Jam Active · ${guestCount}` : "Jam Active";

  return (
    <Focusable
      flow-children="horizontal"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
        padding: "10px 14px",
        borderRadius: 10,
        background: "rgba(255,255,255,0.04)",
        marginBottom: 12,
        flexWrap: "wrap",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
        <FaQrcode size={14} color="var(--deckify-accent, #1DB954)" />
        <span style={{ fontSize: 13, fontWeight: 700 }}>Living Room Spotify Jam</span>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
        {isActive && (
          <DeckifyPillButton
            data-testid="devices-jam-pill"
            onClick={() => onOpenJamModal?.()}
            style={{ ...DEVICES_JAM_BTN_STYLE, background: "var(--deckify-accent, #1DB954)", color: "#000000" }}
          >
            <FaQrcode size={12} />
            <span>{activeLabel}</span>
          </DeckifyPillButton>
        )}
        {isActive && jamSession?.is_host && onEndJam && (
          <DeckifyPillButton
            data-testid="devices-end-jam-btn"
            onClick={() => onEndJam()}
            style={{
              ...DEVICES_JAM_BTN_STYLE,
              background: "rgba(255, 85, 85, 0.16)",
              color: "#FF5555",
              border: "1px solid rgba(255, 85, 85, 0.4)",
            }}
          >
            End Jam
          </DeckifyPillButton>
        )}
        {!isActive && (
          <DeckifyPillButton data-testid="devices-start-jam-btn" onClick={() => onOpenJamModal?.()} style={DEVICES_JAM_BTN_STYLE}>
            <FaQrcode size={12} />
            <span>Start / Share Spotify Jam</span>
          </DeckifyPillButton>
        )}
      </div>
    </Focusable>
  );
}

function DevicesListSection({
  isLoading,
  devicesCount,
  remoteDevices,
  localHardwareLabel,
  engineLabel,
  onWakeEngine,
  onRefresh,
  onSelectDevice,
}: {
  isLoading: boolean;
  devicesCount: number;
  remoteDevices: SpotifyDevice[];
  localHardwareLabel: string;
  engineLabel: string;
  onWakeEngine: () => void;
  onRefresh: () => void;
  onSelectDevice: (d: SpotifyDevice) => void;
}) {
  if (isLoading && devicesCount === 0) return <SkeletonList count={4} />;
  if (!isLoading && devicesCount === 0) {
    return (
      <EmptyDevicesCard
        hardwareLabel={localHardwareLabel}
        isLoading={isLoading}
        onWakeEngine={onWakeEngine}
        onRefresh={onRefresh}
      />
    );
  }
  if (!isLoading && remoteDevices.length === 0) {
    return (
      <div
        data-testid="no-remote-devices-message"
        style={{
          padding: "12px 14px",
          borderRadius: 10,
          background: "rgba(255,255,255,0.04)",
          border: "1px solid rgba(255,255,255,0.08)",
          fontSize: 12,
          opacity: 0.72,
          lineHeight: 1.4,
        }}
      >
        No other Spotify Connect devices found. Open Spotify on another device on your network to transfer playback.
      </div>
    );
  }
  return (
    <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0, maxWidth: "100%" }}>
      {remoteDevices.map((d) => (
        <DeviceRow
          key={d.id}
          device={d}
          isLocal={false}
          hardwareLabel={localHardwareLabel}
          engineLabel={engineLabel}
          onSelect={() => onSelectDevice(d)}
        />
      ))}
    </Focusable>
  );
}

export const DevicesTab: FC<DevicesTabProps> = ({ showToast, jamSession, onOpenJamModal, onEndJam, wolHosts }) => {
  const hub = useDevicesHub(showToast);
  const wol = useWolHosts(wolHosts, showToast);
  const { t } = useTranslation();

  const engineLabel = getEngineBadgeLabel(hub.audioBackend);
  const localDevice = hub.devices.find((d) => isLocalDevice(d, hub.localDeviceName, hub.localHostname));
  const remoteDevices = hub.devices.filter((d) => !isLocalDevice(d, hub.localDeviceName, hub.localHostname));
  const engineStatus = computeEngineStatus(Boolean(localDevice?.is_active), hub.engineRunning, hub.engineSleeping);
  const showPullCta = !localDevice?.is_active && (hub.devices.some((d) => d.is_active) || !hub.engineRunning || hub.engineSleeping);
  const selectedDevice = hub.devices.find((d) => d.id === hub.selectedDeviceId) ?? hub.devices.find((d) => d.is_active) ?? hub.devices[0];

  return (
    <div
      aria-label={t("tabs.devices")}
      style={{ minWidth: 0, maxWidth: "100%", width: "100%", boxSizing: "border-box", overflowX: "hidden" }}
    >
      <Focusable
        flow-children="horizontal"
        style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16, gap: 12, flexWrap: "wrap", minWidth: 0 }}
      >
        <h2 style={{ fontSize: 20, fontWeight: 700, margin: 0 }}>Spotify Connect Devices</h2>
        <DeckifyPillButton
          disabled={hub.isLoading}
          onClick={hub.loadDevices}
          style={{ width: "auto", minWidth: "auto", minHeight: 44, padding: "0 14px", display: "inline-flex", alignItems: "center", gap: 8 }}
        >
          <FaSyncAlt size={13} /> {hub.isLoading ? "Refreshing..." : "Refresh"}
        </DeckifyPillButton>
      </Focusable>

      <LocalDeckStatusCard
        localDeviceName={hub.localDeviceName}
        hardwareLabel={hub.localHardwareLabel}
        engineLabel={engineLabel}
        engineStatus={engineStatus}
        showPullCta={showPullCta}
        isPulling={hub.isPulling}
        onPullPlayback={hub.handlePullPlayback}
      />

      {renderDevicesJamBar({ jamSession, onOpenJamModal, onEndJam })}

      <DevicesListSection
        isLoading={hub.isLoading}
        devicesCount={hub.devices.length}
        remoteDevices={remoteDevices}
        localHardwareLabel={hub.localHardwareLabel}
        engineLabel={engineLabel}
        onWakeEngine={hub.handleWakeEngine}
        onRefresh={hub.loadDevices}
        onSelectDevice={hub.handleSelectDevice}
      />

      {selectedDevice && (
        <RemoteVolumeSection
          device={selectedDevice}
          volumeValue={hub.optimisticVolumes[selectedDevice.id] ?? selectedDevice.volume_percent ?? 50}
          onVolumeChange={(val) => hub.handleVolumeChange(selectedDevice, val)}
        />
      )}

      <WolDevicesSection
        hosts={wol.hosts}
        wakingKey={wol.wakingKey}
        checkingKey={wol.checkingKey}
        statuses={wol.statuses}
        onWake={(host, key) => void wol.handleWake(host, key)}
        onCheck={(host, key) => void wol.handleCheck(host, key)}
      />
    </div>
  );
};
