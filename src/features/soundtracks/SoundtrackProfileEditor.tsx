import { Focusable, DialogButton, DropdownItem, SliderField, ToggleField } from "@decky/ui";
import { FaPlus, FaTimes, FaTrash, FaMusic, FaSlidersH } from "react-icons/fa";
import { EqualizerPreset, InstalledGame, SoundtrackMode, SoundtrackProfile } from "../../contracts/types";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import { focusHalo } from "../../shared/components/InteractiveRow";
import { EQ_OVERRIDE_OPTIONS, MODE_OPTIONS, RESUME_OPTIONS, EXIT_OPTIONS, removePlaylist, setMode, setEqPreset, setVolumeOverride, setDuckingOverride, setDuckingLevelOverride } from "./soundtrackUtils";

import { PersistFn, renderGameHeader } from "./SoundtracksTab";

export type BtnFocusHandlers = {
  focusedBtnKey: string | null;
  onFocusBtn: (key: string) => void;
  onBlurBtn: (key: string) => void;
};

function renderPlaylistSection(opts: {
  game: InstalledGame;
  profile: SoundtrackProfile;
  onPersist: PersistFn;
  onOpenPicker: (game: InstalledGame) => void;
  btnFocus: BtnFocusHandlers;
}) {
  const { game, profile, onPersist, onOpenPicker, btnFocus } = opts;
  return (
    <Focusable
      flow-children="horizontal"
      style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}
    >
      {profile.playlists.map((pl) => (
        <Focusable
          key={pl.uri}
          flow-children="horizontal"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            background: "rgba(255,255,255,0.08)",
            borderRadius: 6,
            padding: "4px 8px",
          }}
        >
          {pl.image ? (
            <DeckifyImage src={pl.image} width={22} height={22} style={{ borderRadius: 3 }} />
          ) : (
            <FaMusic size={12} color="var(--deckify-accent, #1DB954)" />
          )}
          <span style={{ fontSize: 12, fontWeight: 700 }}>{pl.name}</span>
          <DialogButton
            onClick={() => onPersist(game.app_id, removePlaylist(profile, pl.uri))}
            aria-label={`Remove ${pl.name}`}
            onGamepadFocus={() => btnFocus.onFocusBtn(`remove-${game.app_id}-${pl.uri}`)}
            onGamepadBlur={() => btnFocus.onBlurBtn(`remove-${game.app_id}-${pl.uri}`)}
            style={{
              width: "auto",
              minWidth: 24,
              flexShrink: 0,
              padding: "2px 6px",
              fontSize: 12,
              background: "transparent",
              ...focusHalo(btnFocus.focusedBtnKey === `remove-${game.app_id}-${pl.uri}`),
            }}
          >
            <FaTimes size={10} />
          </DialogButton>
        </Focusable>
      ))}

      <DialogButton
        onClick={() => onOpenPicker(game)}
        onGamepadFocus={() => btnFocus.onFocusBtn(`add-picker-${game.app_id}`)}
        onGamepadBlur={() => btnFocus.onBlurBtn(`add-picker-${game.app_id}`)}
        style={{
          width: "auto",
          minWidth: "auto",
          display: "flex",
          alignItems: "center",
          gap: 6,
          minHeight: 44,
          padding: "6px 12px",
          fontSize: 12,
          fontWeight: 700,
          ...focusHalo(btnFocus.focusedBtnKey === `add-picker-${game.app_id}`),
        }}
      >
        <FaPlus size={11} />
        <span>Add Playlist / Album</span>
      </DialogButton>
    </Focusable>
  );
}

function renderPlaybackDropdowns(opts: {
  game: InstalledGame;
  profile: SoundtrackProfile;
  onPersist: PersistFn;
}) {
  const { game, profile, onPersist } = opts;
  return (
    <Focusable
      flow-children="horizontal"
      style={{ display: "flex", gap: 8, flexWrap: "wrap" }}
    >
      <div style={{ flex: "1 1 180px", minWidth: 0 }}>
        <DropdownItem
          label="Playback Mode"
          rgOptions={MODE_OPTIONS}
          selectedOption={profile.mode}
          onChange={(opt: { data: SoundtrackMode }) =>
            onPersist(game.app_id, setMode(profile, opt.data))
          }
        />
      </div>
      <div style={{ flex: "1 1 180px", minWidth: 0 }}>
        <DropdownItem
          label="Resume Mode"
          rgOptions={RESUME_OPTIONS}
          selectedOption={profile.resume_mode}
          onChange={(opt: { data: "remember_position" | "fresh_start" }) =>
            onPersist(game.app_id, { ...profile, resume_mode: opt.data })
          }
        />
      </div>
      <div style={{ flex: "1 1 180px", minWidth: 0 }}>
        <DropdownItem
          label="On Game Exit"
          rgOptions={EXIT_OPTIONS}
          selectedOption={profile.exit_policy}
          onChange={(opt: { data: "restore_snapshot" | "pause" | "keep_playing" }) =>
            onPersist(game.app_id, { ...profile, exit_policy: opt.data })
          }
        />
      </div>
    </Focusable>
  );
}

function renderEqPresetRow(opts: {
  game: InstalledGame;
  profile: SoundtrackProfile;
  isRunning: boolean;
  onPersist: PersistFn;
  onOpenEqModal: (game: InstalledGame, profile: SoundtrackProfile, isRunning: boolean) => void;
  btnFocus: BtnFocusHandlers;
}) {
  const { game, profile, isRunning, onPersist, onOpenEqModal, btnFocus } = opts;
  return (
    <Focusable
      flow-children="horizontal"
      style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}
    >
      <div style={{ flex: "1 1 220px", minWidth: 0 }}>
        <DropdownItem
          label="EQ Preset Override"
          rgOptions={EQ_OVERRIDE_OPTIONS}
          selectedOption={profile.eq_preset ?? "global"}
          onChange={(opt: { data: "global" | EqualizerPreset }) =>
            onPersist(game.app_id, setEqPreset(profile, opt.data), isRunning)
          }
        />
      </div>
      {profile.eq_preset === "custom" && (
        <DialogButton
          onClick={() => onOpenEqModal(game, profile, isRunning)}
          onGamepadFocus={() => btnFocus.onFocusBtn(`edit-eq-${game.app_id}`)}
          onGamepadBlur={() => btnFocus.onBlurBtn(`edit-eq-${game.app_id}`)}
          style={{
            width: "auto",
            minWidth: "auto",
            minHeight: 44,
            padding: "8px 12px",
            fontSize: 12,
            fontWeight: 700,
            display: "flex",
            alignItems: "center",
            gap: 6,
            flexShrink: 0,
            ...focusHalo(btnFocus.focusedBtnKey === `edit-eq-${game.app_id}`),
          }}
        >
          <FaSlidersH size={12} />
          <span>Edit Game EQ</span>
        </DialogButton>
      )}
    </Focusable>
  );
}

function renderAutoAndDuckTogglesRow(opts: {
  game: InstalledGame;
  profile: SoundtrackProfile;
  isRunning: boolean;
  onPersist: PersistFn;
}) {
  const { game, profile, isRunning, onPersist } = opts;
  return (
    <Focusable
      flow-children="horizontal"
      style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}
    >
      <div style={{ flex: "1 1 220px", minWidth: 0 }}>
        <ToggleField
          label="Always auto-start soundtrack"
          checked={profile.always_auto_start}
          onChange={(val: boolean) =>
            onPersist(game.app_id, { ...profile, always_auto_start: val })
          }
        />
      </div>
      <div style={{ flex: "1 1 220px", minWidth: 0 }}>
        <ToggleField
          label="Ducking Override (Skip game ducking when off)"
          checked={profile.ducking_override !== false}
          onChange={(val: boolean) =>
            onPersist(game.app_id, setDuckingOverride(profile, val), isRunning)
          }
        />
      </div>
    </Focusable>
  );
}

function renderVolumeOverrideRow(opts: {
  game: InstalledGame;
  profile: SoundtrackProfile;
  isRunning: boolean;
  onPersist: PersistFn;
}) {
  const { game, profile, isRunning, onPersist } = opts;
  const volumeEnabled = profile.volume_override != null;
  return (
    <Focusable
      flow-children="column"
      style={{ display: "flex", flexDirection: "column", gap: 4 }}
    >
      <ToggleField
        label="Volume Override"
        description={
          volumeEnabled
            ? `Capped at ${profile.volume_override}% relative to global volume`
            : "Disabled — using global volume"
        }
        checked={volumeEnabled}
        onChange={(enabled: boolean) =>
          onPersist(game.app_id, setVolumeOverride(profile, enabled ? 80 : null), isRunning)
        }
      />
      {volumeEnabled && profile.volume_override != null && (
        <SliderField
          label={`Volume Override (${profile.volume_override}%)`}
          value={profile.volume_override}
          min={0}
          max={100}
          step={5}
          showValue
          onChange={(val: number) =>
            onPersist(game.app_id, setVolumeOverride(profile, val), isRunning)
          }
        />
      )}
    </Focusable>
  );
}

function renderDuckingOverrideRow(opts: {
  game: InstalledGame;
  profile: SoundtrackProfile;
  isRunning: boolean;
  globalDuckingPct: number;
  onPersist: PersistFn;
}) {
  const { game, profile, isRunning, globalDuckingPct, onPersist } = opts;
  const fallbackDucking = Math.min(95, Math.max(0, globalDuckingPct));
  const duckingDisabled = profile.ducking_override === false;
  const customDuckingEnabled = profile.ducking_level_override != null;
  const description = duckingDisabled
    ? "Game ducking disabled above"
    : customDuckingEnabled
      ? `Duck by ${profile.ducking_level_override}% during gameplay`
      : `Using global ducking (${fallbackDucking}%)`;
  return (
    <Focusable
      flow-children="column"
      style={{ display: "flex", flexDirection: "column", gap: 4 }}
    >
      <ToggleField
        label="Custom Ducking Level"
        description={description}
        checked={customDuckingEnabled}
        disabled={duckingDisabled}
        onChange={(enabled: boolean) =>
          onPersist(
            game.app_id,
            setDuckingLevelOverride(profile, enabled ? fallbackDucking : null),
            isRunning
          )
        }
      />
      {customDuckingEnabled && profile.ducking_level_override != null && (
        <SliderField
          label={`Ducking Attenuation Override (${profile.ducking_level_override}%)`}
          value={profile.ducking_level_override}
          min={0}
          max={95}
          step={5}
          showValue
          disabled={duckingDisabled}
          onChange={(val: number) =>
            onPersist(game.app_id, setDuckingLevelOverride(profile, val), isRunning)
          }
        />
      )}
    </Focusable>
  );
}

function renderConfirmDeleteButtons(opts: {
  appId: number;
  onCancelConfirm: () => void;
  onConfirmDelete: (appId: number) => void;
  btnFocus: BtnFocusHandlers;
}) {
  const { appId, onCancelConfirm, onConfirmDelete, btnFocus } = opts;
  return (
    <Focusable
      flow-children="horizontal"
      style={{ display: "flex", justifyContent: "flex-end", gap: 8, alignItems: "center" }}
    >
      <DialogButton
        onClick={onCancelConfirm}
        onGamepadFocus={() => btnFocus.onFocusBtn(`keep-${appId}`)}
        onGamepadBlur={() => btnFocus.onBlurBtn(`keep-${appId}`)}
        style={{
          width: "auto",
          minWidth: "auto",
          minHeight: 44,
          padding: "6px 12px",
          fontSize: 12,
          fontWeight: 700,
          ...focusHalo(btnFocus.focusedBtnKey === `keep-${appId}`),
        }}
      >
        Keep Profile
      </DialogButton>
      <DialogButton
        onClick={() => onConfirmDelete(appId)}
        onGamepadFocus={() => btnFocus.onFocusBtn(`confirm-delete-${appId}`)}
        onGamepadBlur={() => btnFocus.onBlurBtn(`confirm-delete-${appId}`)}
        style={{
          width: "auto",
          minWidth: "auto",
          minHeight: 44,
          padding: "6px 12px",
          fontSize: 12,
          fontWeight: 700,
          background: "#E53935",
          color: "#fff",
          border: "1px solid #E53935",
          display: "flex",
          alignItems: "center",
          gap: 6,
          ...focusHalo(btnFocus.focusedBtnKey === `confirm-delete-${appId}`),
        }}
      >
        <FaTrash size={11} />
        <span>Confirm Delete</span>
      </DialogButton>
    </Focusable>
  );
}

function renderProfileDeleteActions(opts: {
  appId: number;
  isConfirming: boolean;
  onStartConfirm: (appId: number) => void;
  onCancelConfirm: () => void;
  onConfirmDelete: (appId: number) => void;
  btnFocus: BtnFocusHandlers;
}) {
  const { appId, isConfirming, onStartConfirm, onCancelConfirm, onConfirmDelete, btnFocus } = opts;
  if (isConfirming) {
    return renderConfirmDeleteButtons({ appId, onCancelConfirm, onConfirmDelete, btnFocus });
  }
  return (
    <Focusable
      flow-children="horizontal"
      style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}
    >
      <DialogButton
        onClick={() => onStartConfirm(appId)}
        onGamepadFocus={() => btnFocus.onFocusBtn(`delete-${appId}`)}
        onGamepadBlur={() => btnFocus.onBlurBtn(`delete-${appId}`)}
        style={{
          width: "auto",
          minWidth: "auto",
          minHeight: 44,
          padding: "6px 12px",
          fontSize: 12,
          fontWeight: 700,
          color: "#E53935",
          border: "1px solid rgba(229, 57, 53, 0.45)",
          display: "flex",
          alignItems: "center",
          gap: 6,
          ...focusHalo(btnFocus.focusedBtnKey === `delete-${appId}`),
        }}
      >
        <FaTrash size={11} />
        <span>Delete Game Profile</span>
      </DialogButton>
    </Focusable>
  );
}

function renderGameCardBody(opts: GameCardOpts) {
  const {
    game, existingProfile, profile, isRunning, isConfirmingDelete, globalDuckingPct,
    onPersist, onOpenPicker, onOpenEqModal, onStartConfirmDelete, onCancelConfirmDelete,
    onConfirmDelete, btnFocus,
  } = opts;
  return (
    <Focusable
      flow-children="column"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 12,
        paddingTop: 8,
        borderTop: "1px solid rgba(255,255,255,0.07)",
      }}
    >
      {renderPlaylistSection({ game, profile, onPersist, onOpenPicker, btnFocus })}
      {renderPlaybackDropdowns({ game, profile, onPersist })}
      {renderEqPresetRow({ game, profile, isRunning, onPersist, onOpenEqModal, btnFocus })}
      {renderAutoAndDuckTogglesRow({ game, profile, isRunning, onPersist })}
      {renderVolumeOverrideRow({ game, profile, isRunning, onPersist })}
      {renderDuckingOverrideRow({ game, profile, isRunning, globalDuckingPct, onPersist })}
      {existingProfile &&
        renderProfileDeleteActions({
          appId: game.app_id,
          isConfirming: isConfirmingDelete,
          onStartConfirm: onStartConfirmDelete,
          onCancelConfirm: onCancelConfirmDelete,
          onConfirmDelete,
          btnFocus,
        })}
    </Focusable>
  );
}

type GameCardOpts = {
  game: InstalledGame;
  existingProfile: SoundtrackProfile | undefined;
  profile: SoundtrackProfile;
  isRunning: boolean;
  isExpanded: boolean;
  isConfirmingDelete: boolean;
  globalDuckingPct: number;
  onToggleExpand: () => void;
  onPersist: PersistFn;
  onOpenPicker: (game: InstalledGame) => void;
  onOpenEqModal: (game: InstalledGame, profile: SoundtrackProfile, isRunning: boolean) => void;
  onStartConfirmDelete: (appId: number) => void;
  onCancelConfirmDelete: (appId?: number) => void;
  onConfirmDelete: (appId: number) => void;
  btnFocus: BtnFocusHandlers;
};

export function renderGameCard(opts: GameCardOpts) {
  const { game, profile, isRunning, isExpanded, onToggleExpand } = opts;
  return (
    <Focusable
      key={game.app_id}
      flow-children="column"
      style={{
        background: isRunning ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.08)" : "rgba(255,255,255,0.04)",
        border: isRunning ? "1px solid rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.35)" : "1px solid rgba(255,255,255,0.08)",
        borderRadius: 10,
        padding: 12,
        display: "flex",
        flexDirection: "column",
        gap: 12,
        minWidth: 0,
        maxWidth: "100%",
        boxSizing: "border-box",
      }}
    >
      {renderGameHeader({ game, profile, isRunning, onToggle: onToggleExpand })}
      {isExpanded && renderGameCardBody(opts)}
    </Focusable>
  );
}
