import { FC, ReactNode, useEffect, useRef, useState } from "react";
import { DialogButton, Focusable, ModalRoot, NavEntryPositionPreferences } from "@decky/ui";
import { rpcClient } from "../../core/rpcClient";
import { FaSlidersH, FaTimes, FaUndo } from "react-icons/fa";
import { EqualizerPreset } from "../../contracts/types";
import { useTranslation } from "../../i18n";
import { focusHalo, InteractiveRow } from "../../shared/components/InteractiveRow";
import {
  EQ_PRESET_CURVES,
  normalizeEqBands,
  renderEqBandFaders,
} from "../../shared/components/EqBandFaders";

type ModalRootPropsLike = {
  onCancel?: () => void;
  closeModal?: () => void;
  children?: ReactNode;
};

const ModalRootCompat = ModalRoot as unknown as FC<ModalRootPropsLike>;

const PREVIEW_ERROR_MESSAGE =
  "Equalizer preview unavailable — audio routed directly to hardware output. Check PipeWire status in Settings.";

type SeedPresetKey = "global" | Exclude<EqualizerPreset, "custom">;

type SeedBarItem =
  | { kind: "preset"; key: SeedPresetKey; label: string }
  | { kind: "reset"; label: string };

const SEED_PRESET_ROWS: SeedBarItem[][] = [
  [
    { kind: "preset", key: "global", label: "Global" },
    { kind: "preset", key: "flat", label: "Flat" },
    { kind: "preset", key: "bass", label: "Bass Boost" },
    { kind: "preset", key: "vocal", label: "Vocal Clarity" },
  ],
  [
    { kind: "preset", key: "gaming", label: "Gaming Balance" },
    { kind: "preset", key: "deck_speakers", label: "Deck Speakers" },
    { kind: "preset", key: "tv_soundbar", label: "TV / Soundbar" },
    { kind: "preset", key: "late_night", label: "Late Night" },
    { kind: "reset", label: "Reset to Flat" },
  ],
];

export type GameEqSaveResult = { ok?: boolean; error?: string | null } | void;

export interface GameEqModalProps {
  isOpen?: boolean;
  gameName: string;
  initialBands?: number[] | null;
  seedBands?: number[];
  isRunningGame?: boolean;
  hasAcp5x?: boolean;
  autoMuteOverlayOverride?: boolean | null;
  onAutoMuteOverlayOverrideChange?: (val: boolean | null) => void;
  showToast?: (msg: string) => void;
  onSave: (bands: number[]) => GameEqSaveResult | Promise<GameEqSaveResult>;
  onClose?: () => void;
  closeModal?: () => void;
  returnFocusTarget?: HTMLElement | null;
  onAfterCloseRestoreFocus?: () => void;
}

export function resolveInitialModalBands(
  initialBands?: number[] | null,
  seedBands?: number[]
): number[] {
  if (Array.isArray(initialBands) && initialBands.length === 10) {
    return normalizeEqBands(initialBands);
  }
  if (Array.isArray(seedBands) && seedBands.length === 10) {
    return normalizeEqBands(seedBands);
  }
  return [...EQ_PRESET_CURVES.flat];
}

function formatPreampReadout(bands: number[]): { text: string; isBypass: boolean } {
  if (bands.every((b) => b === 0)) {
    return { text: "Bypass (0.0 dB)", isBypass: true };
  }
  const maxBoost = Math.max(0, ...bands);
  const preampDb = maxBoost > 0 ? -maxBoost : 0;
  return { text: `Preamp: ${preampDb.toFixed(1)} dB`, isBypass: false };
}

type BtnFocusHandlers = {
  focusedBtnKey: string | null;
  onFocusBtn: (key: string) => void;
  onBlurBtn: (key: string) => void;
};

function renderModalHeader(opts: {
  gameName: string;
  bands: number[];
  onDiscard: () => void;
  focus: BtnFocusHandlers;
  closeLabel: string;
}) {
  const { gameName, bands, onDiscard, focus, closeLabel } = opts;
  const preamp = formatPreampReadout(bands);
  return (
    <Focusable
      flow-children="horizontal"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
        width: "100%",
        minWidth: 0,
      }}
    >
      <h3
        style={{
          margin: 0,
          flex: 1,
          minWidth: 0,
          fontSize: 16,
          fontWeight: 700,
          lineHeight: 1.2,
          display: "flex",
          alignItems: "center",
          gap: 8,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        <FaSlidersH size={14} color="var(--deckify-accent, #1DB954)" style={{ flexShrink: 0 }} />
        <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {`${gameName} — Custom Game EQ`}
        </span>
      </h3>
      <span
        style={{
          fontSize: 12,
          fontWeight: 700,
          lineHeight: 1.3,
          flexShrink: 0,
          whiteSpace: "nowrap",
          color: preamp.isBypass ? "rgba(255,255,255,0.6)" : "var(--deckify-accent, #1DB954)",
        }}
      >
        {preamp.text}
      </span>
      <DialogButton
        onClick={onDiscard}
        aria-label="Close"
        onGamepadFocus={() => focus.onFocusBtn("close")}
        onGamepadBlur={() => focus.onBlurBtn("close")}
        style={{
          width: "auto",
          minWidth: "auto",
          minHeight: 32,
          padding: "4px 10px",
          fontSize: 12,
          fontWeight: 700,
          display: "flex",
          alignItems: "center",
          gap: 4,
          whiteSpace: "nowrap",
          ...focusHalo(focus.focusedBtnKey === "close"),
        }}
      >
        <FaTimes size={12} />
        <span>{closeLabel}</span>
      </DialogButton>
    </Focusable>
  );
}

function renderStatusCaption(bands: number[], previewError: string | null) {
  if (previewError) {
    return (
      <div
        role="alert"
        style={{
          fontSize: 14,
          fontWeight: 400,
          lineHeight: 1.5,
          color: "#E53935",
        }}
      >
        {previewError}
      </div>
    );
  }
  const isAllFlat = bands.every((b) => b === 0);
  return (
    <div
      style={{
        fontSize: 14,
        fontWeight: 400,
        lineHeight: 1.5,
        opacity: 0.78,
      }}
    >
      {isAllFlat
        ? "Flat Curve (0.0 dB) — Adjust any band slider or choose Copy from Preset to sculpt this game's EQ."
        : "Live PipeWire audio preview active"}
    </div>
  );
}

function renderSeedBarItem({
  item,
  activeSeedKey,
  onCopyPreset,
  onResetFlat,
  focus,
}: {
  item: SeedBarItem;
  activeSeedKey: string | null;
  onCopyPreset: (key: SeedPresetKey) => void;
  onResetFlat: () => void;
  focus: BtnFocusHandlers;
}) {
  if (item.kind === "reset") {
    return (
      <DialogButton
        key="reset-flat"
        onClick={onResetFlat}
        onGamepadFocus={() => focus.onFocusBtn("reset-flat")}
        onGamepadBlur={() => focus.onBlurBtn("reset-flat")}
        style={{
          width: "auto",
          minWidth: 0,
          flex: 1,
          minHeight: 44,
          padding: "6px 8px",
          fontSize: 12,
          fontWeight: 700,
          lineHeight: 1.3,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 6,
          ...focusHalo(focus.focusedBtnKey === "reset-flat"),
        }}
      >
        <FaUndo size={11} />
        <span>{item.label}</span>
      </DialogButton>
    );
  }
  return (
    <InteractiveRow
      key={item.key}
      active={activeSeedKey === item.key}
      onClick={() => onCopyPreset(item.key)}
      style={{
        flex: 1,
        minWidth: 0,
        minHeight: 44,
        padding: "6px 8px",
        fontSize: 12,
        fontWeight: 700,
        lineHeight: 1.3,
        justifyContent: "center",
      }}
    >
      {item.label}
    </InteractiveRow>
  );
}

function renderPresetSeedBar({
  activeSeedKey,
  onCopyPreset,
  onResetFlat,
  focus,
  hasAcp5x,
}: {
  activeSeedKey: string | null;
  onCopyPreset: (key: SeedPresetKey) => void;
  onResetFlat: () => void;
  focus: BtnFocusHandlers;
  hasAcp5x?: boolean;
}) {
  const rows = SEED_PRESET_ROWS.map((row) =>
    row.filter((item) => !(hasAcp5x === false && item.kind === "preset" && item.key === "deck_speakers")),
  );
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ fontSize: 12, fontWeight: 700, lineHeight: 1.3, opacity: 0.85 }}>
        Copy from Preset
      </div>
      {rows.map((row, rowIdx) => (
        <Focusable
          key={rowIdx}
          flow-children="horizontal"
          preferredFocus={rowIdx === 0 ? true : undefined}
          navEntryPreferPosition={NavEntryPositionPreferences.MAINTAIN_X}
          style={{ display: "flex", gap: 8, alignItems: "stretch" }}
        >
          {row.map((item) =>
            renderSeedBarItem({ item, activeSeedKey, onCopyPreset, onResetFlat, focus })
          )}
        </Focusable>
      ))}
    </div>
  );
}

function renderModalFooter(
  onDiscard: () => void,
  onSave: () => void,
  focus: BtnFocusHandlers
) {
  return (
    <Focusable
      flow-children="horizontal"
      navEntryPreferPosition={NavEntryPositionPreferences.MAINTAIN_X}
      style={{ display: "flex", justifyContent: "space-between", gap: 8, marginTop: 4 }}
    >
      <DialogButton
        onClick={onDiscard}
        onGamepadFocus={() => focus.onFocusBtn("discard")}
        onGamepadBlur={() => focus.onBlurBtn("discard")}
        style={{
          width: "auto",
          flex: 1,
          minWidth: 0,
          minHeight: 44,
          padding: "8px 16px",
          fontSize: 12,
          fontWeight: 700,
          ...focusHalo(focus.focusedBtnKey === "discard"),
        }}
      >
        Discard Changes
      </DialogButton>
      <DialogButton
        onClick={onSave}
        onGamepadFocus={() => focus.onFocusBtn("save")}
        onGamepadBlur={() => focus.onBlurBtn("save")}
        style={{
          width: "auto",
          flex: 1,
          minWidth: 0,
          minHeight: 44,
          padding: "8px 16px",
          fontSize: 12,
          fontWeight: 700,
          background: "var(--deckify-accent, #1DB954)",
          color: "#000",
          ...focusHalo(focus.focusedBtnKey === "save"),
        }}
      >
        Save Game EQ
      </DialogButton>
    </Focusable>
  );
}

function sendPreviewRequest(
  nextBands: number[],
  setPreviewError: (msg: string | null) => void,
  showToast?: (msg: string) => void
) {
  setPreviewError(null);
  return rpcClient.previewEqBands(nextBands)
    .then((res) => {
      if (res && res.ok === false) {
        setPreviewError(PREVIEW_ERROR_MESSAGE);
        showToast?.(PREVIEW_ERROR_MESSAGE);
      }
    })
    .catch(() => {
      setPreviewError(PREVIEW_ERROR_MESSAGE);
      showToast?.(PREVIEW_ERROR_MESSAGE);
    });
}

function invokeSaveWithClear(opts: {
  onSave: GameEqModalProps["onSave"];
  bands: number[];
  isRunningRef: { current: boolean };
  clearedRef: { current: boolean };
  closeModal?: () => void;
  onClose?: () => void;
}) {
  const { onSave, bands, isRunningRef, clearedRef, closeModal, onClose } = opts;
  const finish = (saveRes?: GameEqSaveResult) => {
    const failed = Boolean(saveRes && saveRes.ok === false);
    if ((!isRunningRef.current || failed) && !clearedRef.current) {
      clearedRef.current = true;
      rpcClient.clearEqPreview().catch(() => {});
    }
    closeModal?.();
    onClose?.();
  };
  let result: unknown;
  try {
    result = onSave(bands);
  } catch {
    finish({ ok: false });
    return Promise.resolve();
  }
  if (result && typeof (result as PromiseLike<unknown>).then === "function") {
    return Promise.resolve(result as PromiseLike<GameEqSaveResult>).then(
      (res) => finish(res),
      () => finish({ ok: false })
    );
  }
  finish(result as GameEqSaveResult);
  return undefined;
}

function useGameEqState({
  initialBands,
  seedBands,
  isRunningGame,
  showToast,
  onSave,
  onClose,
  closeModal,
}: Omit<GameEqModalProps, "isOpen" | "gameName">) {
  const [bands, setBands] = useState<number[]>(() =>
    resolveInitialModalBands(initialBands, seedBands)
  );
  const [activeSeedKey, setActiveSeedKey] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const savedRef = useRef(false);
  const clearedRef = useRef(false);
  const isRunningRef = useRef(Boolean(isRunningGame));
  isRunningRef.current = Boolean(isRunningGame);
  const bandsRef = useRef<number[]>(bands);
  bandsRef.current = bands;

  useEffect(
    () => () => {
      if (!clearedRef.current && !(isRunningRef.current && savedRef.current)) {
        clearedRef.current = true;
        rpcClient.clearEqPreview().catch(() => {});
      }
    },
    []
  );

  const commitBandsPreview = (nextBands: number[], seedKey: string | null) => {
    bandsRef.current = nextBands;
    clearedRef.current = false;
    setActiveSeedKey(seedKey);
    setBands(nextBands);
    return sendPreviewRequest(nextBands, setPreviewError, showToast);
  };

  const handleBandChange = (idx: number, rawGain: number) => {
    const nextBands = normalizeEqBands(
      bandsRef.current.map((b, i) => (i === idx ? rawGain : b))
    );
    return commitBandsPreview(nextBands, null);
  };

  const handleCopyPreset = (presetKey: SeedPresetKey) => {
    const nextBands =
      presetKey === "global"
        ? normalizeEqBands(seedBands)
        : [...EQ_PRESET_CURVES[presetKey]];
    return commitBandsPreview(nextBands, presetKey);
  };

  const handleDiscard = () => {
    if (!clearedRef.current) {
      clearedRef.current = true;
      rpcClient.clearEqPreview().catch(() => {});
    }
    closeModal?.();
    onClose?.();
  };

  const handleSave = () => {
    savedRef.current = true;
    return invokeSaveWithClear({
      onSave,
      bands: bandsRef.current,
      isRunningRef,
      clearedRef,
      closeModal,
      onClose,
    });
  };

  return {
    bands,
    activeSeedKey,
    previewError,
    handleBandChange,
    handleCopyPreset,
    handleResetFlat: () => handleCopyPreset("flat"),
    handleDiscard,
    handleSave,
  };
}

function useBodyInitialFocus(
  isOpen: boolean,
  returnFocusTarget?: HTMLElement | null,
  onAfterCloseRestoreFocus?: () => void,
) {
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const afterCloseRef = useRef(onAfterCloseRestoreFocus);
  afterCloseRef.current = onAfterCloseRestoreFocus;

  useEffect(() => {
    if (isOpen) {
      /* v8 ignore start -- invariant: returnFocusRef already captured while modal remains open */
      if (!returnFocusRef.current) {
      /* v8 ignore stop -- end invariant: returnFocusRef already captured while modal remains open */
        returnFocusRef.current =
          returnFocusTarget ??
          /* v8 ignore start -- SSR/non-browser guard */
          (typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null);
          /* v8 ignore stop -- end SSR/non-browser guard */
      }
      if (typeof requestAnimationFrame !== "function") return;
      const frameId = requestAnimationFrame(() => {
        const target = bodyRef.current?.querySelector?.('[tabindex="0"]') as HTMLElement | null;
        target?.focus?.();
      });
      return () => {
        /* v8 ignore start -- non-browser guard without cancelAnimationFrame */
        if (typeof cancelAnimationFrame === "function") {
        /* v8 ignore stop -- end non-browser guard without cancelAnimationFrame */
          cancelAnimationFrame(frameId);
        }
      };
    } else if (returnFocusRef.current) {
      const target = returnFocusRef.current;
      returnFocusRef.current = null;
      const run = () => {
        target?.focus?.();
        afterCloseRef.current?.();
      };
      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(run);
      } else {
        run();
      }
    }
    return undefined;
  }, [isOpen, returnFocusTarget]);

  useEffect(() => {
    return () => {
      if (returnFocusRef.current) {
        const target = returnFocusRef.current;
        returnFocusRef.current = null;
        const run = () => {
          target?.focus?.();
          afterCloseRef.current?.();
        };
        if (typeof requestAnimationFrame === "function") {
          requestAnimationFrame(run);
        } else {
          run();
        }
      }
    };
  }, []);

  return bodyRef;
}

function useBtnFocus(): BtnFocusHandlers {
  const [focusedBtnKey, setFocusedBtnKey] = useState<string | null>(null);
  return {
    focusedBtnKey,
    onFocusBtn: (key: string) => setFocusedBtnKey(key),
    onBlurBtn: (key: string) => setFocusedBtnKey((prev) => (prev === key ? null : prev)),
  };
}

const OverlayAutoMuteOverrideBar: FC<{
  value: boolean | null | undefined;
  onChange: (next: boolean | null) => void;
}> = ({ value, onChange }) => {
  const { t } = useTranslation();
  return (
    <div data-testid="game-eq-overlay-auto-mute-override" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ fontSize: 12, fontWeight: 700, lineHeight: 1.3, opacity: 0.85 }}>
        {t("audioDsp.overlayAutoMuteGameOverride")}
      </div>
      <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8 }}>
        {[
          { value: null as boolean | null, label: t("audioDsp.overlayAutoMuteDefault") },
          { value: true as boolean | null, label: t("audioDsp.overlayAutoMuteOn") },
          { value: false as boolean | null, label: t("audioDsp.overlayAutoMuteOff") },
        ].map((opt) => (
          <InteractiveRow
            key={String(opt.value)}
            active={value === opt.value}
            onClick={() => onChange(opt.value)}
            style={{ flex: 1, minHeight: 38, justifyContent: "center", fontSize: 12, fontWeight: 700 }}
          >
            {opt.label}
          </InteractiveRow>
        ))}
      </Focusable>
    </div>
  );
};

const GameEqModalBody: FC<{
  bodyRef: React.RefObject<HTMLDivElement | null>;
  bands: number[];
  activeSeedKey: string | null;
  previewError: string | null;
  hasAcp5x?: boolean;
  autoMuteOverlayOverride: boolean | null;
  onAutoMuteOverlayOverrideChange?: (next: boolean | null) => void;
  onCopyPreset: (key: SeedPresetKey) => void;
  onResetFlat: () => void;
  onBandChange: (idx: number, val: number) => void;
  onDiscard: () => void;
  onSave: () => void;
  btnFocus: ReturnType<typeof useBtnFocus>;
}> = ({
  bodyRef,
  bands,
  activeSeedKey,
  previewError,
  hasAcp5x,
  autoMuteOverlayOverride,
  onAutoMuteOverlayOverrideChange,
  onCopyPreset,
  onResetFlat,
  onBandChange,
  onDiscard,
  onSave,
  btnFocus,
}) => (
  <div ref={bodyRef} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
    {renderStatusCaption(bands, previewError)}
    {renderPresetSeedBar({ activeSeedKey, onCopyPreset, onResetFlat, focus: btnFocus, hasAcp5x })}
    {renderEqBandFaders({ bands, onBandChange })}
    {onAutoMuteOverlayOverrideChange && (
      <OverlayAutoMuteOverrideBar
        value={autoMuteOverlayOverride}
        onChange={onAutoMuteOverlayOverrideChange}
      />
    )}
    {renderModalFooter(onDiscard, onSave, btnFocus)}
  </div>
);

export const GameEqModal: FC<GameEqModalProps> = ({
  isOpen = true,
  gameName,
  initialBands,
  seedBands,
  isRunningGame = false,
  hasAcp5x,
  autoMuteOverlayOverride = null,
  onAutoMuteOverlayOverrideChange,
  showToast,
  onSave,
  onClose,
  closeModal,
  returnFocusTarget,
  onAfterCloseRestoreFocus,
}) => {
  const { t } = useTranslation();
  const state = useGameEqState({ initialBands, seedBands, isRunningGame, showToast, onSave, onClose, closeModal });
  const btnFocus = useBtnFocus();
  const bodyRef = useBodyInitialFocus(isOpen, returnFocusTarget, onAfterCloseRestoreFocus);

  if (!isOpen) return null;

  return (
    <ModalRootCompat onCancel={state.handleDiscard} closeModal={state.handleDiscard}>
      <Focusable
        flow-children="column"
        onCancelButton={state.handleDiscard}
        style={{
          width: "100%",
          maxWidth: "min(680px, 88vw)",
          maxHeight: "82vh",
          overflowY: "auto",
          overflowX: "hidden",
          boxSizing: "border-box",
          padding: 12,
          color: "#fff",
          display: "flex",
          flexDirection: "column",
          gap: 12,
        }}
      >
        {renderModalHeader({
          gameName,
          bands: state.bands,
          onDiscard: state.handleDiscard,
          focus: btnFocus,
          closeLabel: t("common.close"),
        })}
        <GameEqModalBody
          bodyRef={bodyRef}
          bands={state.bands}
          activeSeedKey={state.activeSeedKey}
          previewError={state.previewError}
          hasAcp5x={hasAcp5x}
          autoMuteOverlayOverride={autoMuteOverlayOverride}
          onAutoMuteOverlayOverrideChange={onAutoMuteOverlayOverrideChange}
          onCopyPreset={state.handleCopyPreset}
          onResetFlat={state.handleResetFlat}
          onBandChange={state.handleBandChange}
          onDiscard={state.handleDiscard}
          onSave={state.handleSave}
          btnFocus={btnFocus}
        />
      </Focusable>
    </ModalRootCompat>
  );
};
