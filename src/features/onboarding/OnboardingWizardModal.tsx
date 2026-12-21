import { FC, useEffect, useRef, useState } from "react";
import { addEventListener, removeEventListener } from "@decky/api";
import { Focusable } from "@decky/ui";
import { FaCheck, FaHeadphones, FaMusic, FaSpotify, FaVolumeUp } from "react-icons/fa";
import { rpcClient } from "../../core/rpcClient";
import { SUPPORTED_LOCALES, SupportedLocale, useTranslation } from "../../i18n";
import { DeckifyPillButton } from "../../shared/components/InteractiveRow";

export interface OnboardingFlatpakStatus {
  state?: string;
  step?: string | null;
  percent?: number;
  speed?: string | null;
  error?: string | null;
  installed?: boolean;
  scope?: string;
  flatpak_available?: boolean;
  running?: boolean;
}

const FLATPAK_PROGRESS_EVENT = "flatpak_install_progress";

export type OnboardingStep = 1 | 2 | 3 | 4;
export type OnboardingEngine = "librespot" | "spotify_client";
export type OnboardingAudioQuality = "96" | "160" | "320" | "lossless";

const TOTAL_STEPS = 4;
const AUDIO_QUALITY_OPTIONS: readonly OnboardingAudioQuality[] = ["96", "160", "320", "lossless"];

const LOCALE_LABELS: Record<SupportedLocale, string> = {
  en: "English",
  nl: "Nederlands",
  de: "Deutsch",
  fr: "Français",
  es: "Español",
  ja: "日本語",
  "zh-CN": "简体中文",
  ko: "한국어",
  "pt-BR": "Português",
};

export interface OnboardingWizardModalProps {
  isAuthenticated: boolean;
  initialEngine?: OnboardingEngine;
  initialDynamicGlow?: boolean;
  initialVolume?: number;
  initialAudioQuality?: OnboardingAudioQuality;
  initialAutoDucking?: boolean;
  onStartLogin?: () => void | Promise<void>;
  onClose: () => void;
  onCompleted?: () => void | Promise<void>;
  showToast?: (msg: string) => void;
}

export async function persistOnboardingCompleted(): Promise<boolean> {
  try {
    const res = await rpcClient.setSetting("onboarding_completed", true);
    return Boolean(res?.ok !== false);
  } catch {
    return false;
  }
}

export function clampVolumePercent(val: number): number {
  if (!Number.isFinite(val)) return 70;
  return Math.max(0, Math.min(100, Math.round(val)));
}

function useOnboardingFocusRestore(
  containerRef: React.RefObject<HTMLDivElement | null>,
  onClose: () => void,
): void {
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const latestOnCloseRef = useRef(onClose);
  latestOnCloseRef.current = onClose;

  useEffect(() => {
    previousFocusRef.current =
      typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
    const el = containerRef.current;
    const handleCancel = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      (e as unknown as { stopImmediatePropagation?: () => void }).stopImmediatePropagation?.();
      latestOnCloseRef.current();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        latestOnCloseRef.current();
      }
    };
    el?.addEventListener?.("vgp_oncancel", handleCancel);
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("keydown", handleKeyDown);
    }
    const focusInitial = () => {
      const target = containerRef.current?.querySelector?.(
        'button, [tabindex="0"], [data-testid="onboarding-locale-en"], [data-testid="onboarding-next-btn"]',
      ) as HTMLElement | null;
      target?.focus?.();
    };
    const rafId =
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame(focusInitial)
        : 0;
    if (!rafId) {
      focusInitial();
    }
    return () => {
      el?.removeEventListener?.("vgp_oncancel", handleCancel);
      if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
        window.removeEventListener("keydown", handleKeyDown);
      }
      if (rafId && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rafId);
      }
      const target = previousFocusRef.current;
      previousFocusRef.current = null;
      target?.focus?.();
    };
  }, [containerRef]);
}

function useOnboardingFlatpakInstaller(
  showToast: OnboardingWizardModalProps["showToast"],
  t: ReturnType<typeof useTranslation>["t"],
) {
  const [flatpakStatus, setFlatpakStatus] = useState<OnboardingFlatpakStatus | null>(null);
  const [flatpakBusy, setFlatpakBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    rpcClient
      .getSpotifyFlatpakStatus(false)
      .then((res) => {
        if (!cancelled && res && typeof res === "object") {
          setFlatpakStatus(res as OnboardingFlatpakStatus);
        }
      })
      .catch(() => undefined);

    const listener = addEventListener(FLATPAK_PROGRESS_EVENT, (payload: unknown) => {
      if (cancelled || !payload || typeof payload !== "object") return;
      const next = payload as OnboardingFlatpakStatus;
      setFlatpakStatus((prev) => ({ ...(prev ?? {}), ...next }));
      if (next.state === "completed") {
        void rpcClient
          .getSpotifyFlatpakStatus(true)
          .then((res) => {
            if (!cancelled && res && typeof res === "object") {
              setFlatpakStatus(res as OnboardingFlatpakStatus);
            }
          })
          .catch(() => undefined);
      }
    });

    return () => {
      cancelled = true;
      removeEventListener(FLATPAK_PROGRESS_EVENT, listener);
    };
  }, []);

  const handleInstallFlatpak = async () => {
    setFlatpakBusy(true);
    try {
      const res = await rpcClient.startSpotifyFlatpakInstall();
      if (!res?.ok) {
        showToast?.(String(res?.error || t("flatpakInstaller.stateError", { error: "failed" })));
      }
    } catch (err) {
      showToast?.(t("flatpakInstaller.stateError", { error: err instanceof Error ? err.message : String(err) }));
    } finally {
      setFlatpakBusy(false);
    }
  };

  const handleCancelFlatpak = async () => {
    setFlatpakBusy(true);
    try {
      await rpcClient.cancelSpotifyFlatpakInstall();
    } finally {
      setFlatpakBusy(false);
    }
  };

  const showFlatpakInstaller =
    flatpakStatus !== null &&
    flatpakStatus.installed === false &&
    flatpakStatus.flatpak_available !== false;
  const flatpakInstalling = Boolean(
    flatpakStatus?.running ||
      flatpakStatus?.state === "installing" ||
      flatpakStatus?.state === "checking",
  );
  const rawFlatpakPercent = Number(flatpakStatus?.percent ?? 0);
  const flatpakPercent = Number.isFinite(rawFlatpakPercent)
    ? Math.max(0, Math.min(100, Math.round(rawFlatpakPercent)))
    : 0;

  return {
    flatpakStatus,
    flatpakBusy,
    showFlatpakInstaller,
    flatpakInstalling,
    flatpakPercent,
    handleInstallFlatpak,
    handleCancelFlatpak,
  };
}

export const OnboardingWizardModal: FC<OnboardingWizardModalProps> = ({
  isAuthenticated,
  initialEngine = "librespot",
  initialDynamicGlow = true,
  initialVolume = 70,
  initialAudioQuality = "320",
  initialAutoDucking = true,
  onStartLogin,
  onClose,
  onCompleted,
  showToast,
}) => {
  const { t, locale, setUiLanguage } = useTranslation();
  const containerRef = useRef<HTMLDivElement | null>(null);
  useOnboardingFocusRestore(containerRef, onClose);
  const [step, setStep] = useState<OnboardingStep>(1);
  const [dynamicGlow, setDynamicGlow] = useState<boolean>(initialDynamicGlow);
  const [engine, setEngine] = useState<OnboardingEngine>(initialEngine);
  const [volume, setVolume] = useState<number>(clampVolumePercent(initialVolume));
  const [audioQuality, setAudioQuality] = useState<OnboardingAudioQuality>(initialAudioQuality);
  const [autoDucking, setAutoDucking] = useState<boolean>(initialAutoDucking);
  const [saving, setSaving] = useState(false);
  const {
    flatpakStatus,
    flatpakBusy,
    showFlatpakInstaller,
    flatpakInstalling,
    flatpakPercent,
    handleInstallFlatpak,
    handleCancelFlatpak,
  } = useOnboardingFlatpakInstaller(showToast, t);

  const handleSelectLocale = (nextLocale: SupportedLocale) => {
    setUiLanguage(nextLocale);
    void rpcClient.setSetting("ui_language", nextLocale).catch(() => undefined);
  };

  const handleToggleDynamicGlow = () => {
    const next = !dynamicGlow;
    setDynamicGlow(next);
    void rpcClient
      .setSetting("accent_theme", next ? "dynamic" : "spotify")
      .catch(() => undefined);
  };

  const handleSelectEngine = (nextEngine: OnboardingEngine) => {
    setEngine(nextEngine);
    void rpcClient.setSetting("audio_backend", nextEngine).catch(() => undefined);
  };

  const handleVolumeDelta = (delta: number) => {
    const next = clampVolumePercent(volume + delta);
    setVolume(next);
    void rpcClient.setVolume(next).catch(() => undefined);
  };

  const handleSelectQuality = (nextQuality: OnboardingAudioQuality) => {
    setAudioQuality(nextQuality);
    void rpcClient.setSetting("audio_quality", nextQuality).catch(() => undefined);
  };

  const handleToggleDucking = () => {
    const next = !autoDucking;
    setAutoDucking(next);
    void rpcClient.setSetting("auto_ducking", next).catch(() => undefined);
  };

  const handleLoginClick = () => {
    if (onStartLogin) {
      void onStartLogin();
      return;
    }
    void rpcClient.startOAuth("qr").catch(() => undefined);
  };

  const handleSkip = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await persistOnboardingCompleted();
      await onCompleted?.();
    } finally {
      setSaving(false);
      onClose();
    }
  };

  const handleFinish = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await rpcClient.setSetting("audio_backend", engine).catch(() => undefined);
      await rpcClient.setSetting("audio_quality", audioQuality).catch(() => undefined);
      await rpcClient.setSetting("auto_ducking", autoDucking).catch(() => undefined);
      await rpcClient.setVolume(volume).catch(() => undefined);
      await persistOnboardingCompleted();
      showToast?.(t("onboarding.doneSummary"));
      await onCompleted?.();
    } finally {
      setSaving(false);
      onClose();
    }
  };

  const handleBack = () => {
    setStep((prev) => (prev > 1 ? ((prev - 1) as OnboardingStep) : 1));
  };

  const handleNext = () => {
    setStep((prev) => (prev < TOTAL_STEPS ? ((prev + 1) as OnboardingStep) : TOTAL_STEPS));
  };

  const stepTitleKey =
    step === 1
      ? "onboarding.stepLanguageTheme"
      : step === 2
      ? "onboarding.stepLogin"
      : step === 3
      ? "onboarding.stepEngine"
      : "onboarding.stepAudioDefaults";

  return (
    <div
      ref={containerRef}
      data-testid="onboarding-wizard-backdrop"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 10020,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "rgba(0, 0, 0, 0.78)",
        padding: 20,
      }}
    >
      <Focusable
        data-testid="onboarding-wizard-card"
        onCancelButton={onClose}
        style={{
          width: "100%",
          maxWidth: 640,
          borderRadius: 16,
          background: "#161616",
          border: "1px solid rgba(255, 255, 255, 0.14)",
          boxShadow: "0 18px 48px rgba(0, 0, 0, 0.65)",
          padding: 22,
          color: "#FFFFFF",
          display: "flex",
          flexDirection: "column",
          gap: 16,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <div>
            <div style={{ fontSize: 20, fontWeight: 800, color: "#FFFFFF" }}>
              {t("onboarding.title")}
            </div>
            <div
              data-testid="onboarding-step-label"
              style={{ fontSize: 13, color: "rgba(255, 255, 255, 0.72)", marginTop: 2 }}
            >
              {t("onboarding.stepOf", { current: step, total: TOTAL_STEPS })} · {t(stepTitleKey)}
            </div>
          </div>
          <div
            data-testid="onboarding-step-indicator"
            style={{ display: "flex", alignItems: "center", gap: 6 }}
          >
            {([1, 2, 3, 4] as const).map((idx) => (
              <div
                key={idx}
                style={{
                  width: idx === step ? 24 : 8,
                  height: 8,
                  borderRadius: 999,
                  background:
                    idx <= step
                      ? "var(--deckify-accent, #1DB954)"
                      : "rgba(255, 255, 255, 0.2)",
                  transition: "width 160ms ease, background 160ms ease",
                }}
              />
            ))}
          </div>
        </div>

        <div
          style={{
            minHeight: 196,
            padding: 16,
            borderRadius: 12,
            background: "rgba(255, 255, 255, 0.04)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            display: "flex",
            flexDirection: "column",
            gap: 14,
          }}
        >
          {step === 1 && (
            <>
              <div style={{ fontSize: 14, fontWeight: 700, color: "rgba(255,255,255,0.88)" }}>
                {t("settings.uiLanguage")}
              </div>
              <Focusable
                flow-children="horizontal"
                style={{ display: "flex", flexWrap: "wrap", gap: 8 }}
              >
                {SUPPORTED_LOCALES.map((code) => (
                  <DeckifyPillButton
                    key={code}
                    data-testid={`onboarding-locale-${code}`}
                    active={locale === code}
                    onClick={() => handleSelectLocale(code)}
                  >
                    {LOCALE_LABELS[code]}
                  </DeckifyPillButton>
                ))}
              </Focusable>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  paddingTop: 8,
                  borderTop: "1px solid rgba(255, 255, 255, 0.08)",
                }}
              >
                <span style={{ fontSize: 14, fontWeight: 700 }}>
                  {t("onboarding.dynamicAlbumGlow")}
                </span>
                <DeckifyPillButton
                  data-testid="onboarding-dynamic-glow-toggle"
                  active={dynamicGlow}
                  onClick={handleToggleDynamicGlow}
                >
                  {dynamicGlow ? <FaCheck size={12} /> : null}
                  {dynamicGlow ? "ON" : "OFF"}
                </DeckifyPillButton>
              </div>
            </>
          )}

          {step === 2 && (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 14,
                flex: 1,
                textAlign: "center",
                padding: "8px 12px",
              }}
            >
              <FaSpotify
                size={40}
                style={{ color: "var(--deckify-accent, #1DB954)" }}
              />
              <div style={{ fontSize: 15, fontWeight: 600, maxWidth: 420 }}>
                {isAuthenticated
                  ? t("onboarding.loggedInReady")
                  : t("onboarding.loginDescription")}
              </div>
              {!isAuthenticated ? (
                <DeckifyPillButton
                  data-testid="onboarding-login-btn"
                  active
                  onClick={handleLoginClick}
                >
                  <FaSpotify size={14} />
                  {t("onboarding.stepLogin")}
                </DeckifyPillButton>
              ) : (
                <div
                  data-testid="onboarding-authenticated-badge"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "6px 14px",
                    borderRadius: 999,
                    background: "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.18)",
                    color: "var(--deckify-accent, #1DB954)",
                    fontSize: 13,
                    fontWeight: 700,
                  }}
                >
                  <FaCheck size={12} />
                  {t("onboarding.loggedInReady")}
                </div>
              )}
            </div>
          )}

          {step === 3 && (
            <>
              <Focusable
                flow-children="horizontal"
                style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "stretch" }}
              >
                <DeckifyPillButton
                  data-testid="onboarding-engine-librespot"
                  active={engine === "librespot"}
                  onClick={() => handleSelectEngine("librespot")}
                  style={{
                    flex: "1 1 220px",
                    minHeight: 96,
                    borderRadius: 12,
                    padding: "14px 16px",
                    flexDirection: "column",
                    textAlign: "center",
                  }}
                >
                  <FaHeadphones size={22} />
                  <span>{t("onboarding.engineLibrespot")}</span>
                </DeckifyPillButton>
                <DeckifyPillButton
                  data-testid="onboarding-engine-spotify_client"
                  active={engine === "spotify_client"}
                  onClick={() => handleSelectEngine("spotify_client")}
                  style={{
                    flex: "1 1 220px",
                    minHeight: 96,
                    borderRadius: 12,
                    padding: "14px 16px",
                    flexDirection: "column",
                    textAlign: "center",
                  }}
                >
                  <FaMusic size={22} />
                  <span>{t("onboarding.engineSpotifyClient")}</span>
                </DeckifyPillButton>
              </Focusable>

              {showFlatpakInstaller && (
                <div
                  data-testid="onboarding-flatpak-installer"
                  style={{
                    padding: 12,
                    borderRadius: 10,
                    background: "rgba(255, 255, 255, 0.05)",
                    border: "1px solid rgba(255, 255, 255, 0.1)",
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                  }}
                >
                  <div style={{ fontSize: 13, fontWeight: 700 }}>
                    {t("flatpakInstaller.title")} · {t("flatpakInstaller.statusMissing")}
                  </div>
                  {flatpakInstalling && (
                    <div
                      data-testid="onboarding-flatpak-progress"
                      style={{ display: "flex", flexDirection: "column", gap: 4 }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, opacity: 0.85 }}>
                        <span data-testid="onboarding-flatpak-progress-step">
                          {flatpakStatus?.step || t("flatpakInstaller.stateInstalling")}
                        </span>
                        <span data-testid="onboarding-flatpak-progress-meta">
                          {`${flatpakPercent}%${flatpakStatus?.speed ? ` · ${flatpakStatus.speed}` : ""}`}
                        </span>
                      </div>
                      <div
                        style={{
                          width: "100%",
                          height: 6,
                          borderRadius: 999,
                          background: "rgba(255,255,255,0.14)",
                          overflow: "hidden",
                        }}
                      >
                        <div
                          style={{
                            width: `${flatpakPercent}%`,
                            height: "100%",
                            background: "var(--deckify-accent, #1DB954)",
                            transition: "width 180ms ease",
                          }}
                        />
                      </div>
                    </div>
                  )}
                  <Focusable
                    flow-children="horizontal"
                    style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}
                  >
                    {!flatpakInstalling ? (
                      <DeckifyPillButton
                        data-testid="onboarding-flatpak-install-btn"
                        active
                        disabled={flatpakBusy}
                        onClick={() => void handleInstallFlatpak()}
                        style={{ width: "auto", minWidth: "auto", minHeight: 34, padding: "0 14px", fontSize: 12 }}
                      >
                        {t("flatpakInstaller.installButton")}
                      </DeckifyPillButton>
                    ) : (
                      <DeckifyPillButton
                        data-testid="onboarding-flatpak-cancel-btn"
                        disabled={flatpakBusy}
                        onClick={() => void handleCancelFlatpak()}
                        style={{
                          width: "auto",
                          minWidth: "auto",
                          minHeight: 34,
                          padding: "0 14px",
                          fontSize: 12,
                          background: "rgba(255,85,85,0.16)",
                          color: "#FF7777",
                        }}
                      >
                        {t("flatpakInstaller.cancelButton")}
                      </DeckifyPillButton>
                    )}
                  </Focusable>
                </div>
              )}
            </>
          )}

          {step === 4 && (
            <>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 14, fontWeight: 700 }}>
                  <FaVolumeUp size={14} />
                  {t("onboarding.defaultVolume")}
                </span>
                <Focusable
                  flow-children="horizontal"
                  style={{ display: "flex", alignItems: "center", gap: 8 }}
                >
                  <DeckifyPillButton
                    data-testid="onboarding-volume-down"
                    onClick={() => handleVolumeDelta(-10)}
                  >
                    -10%
                  </DeckifyPillButton>
                  <span
                    data-testid="onboarding-volume-value"
                    style={{ minWidth: 46, textAlign: "center", fontWeight: 800, fontSize: 15 }}
                  >
                    {volume}%
                  </span>
                  <DeckifyPillButton
                    data-testid="onboarding-volume-up"
                    onClick={() => handleVolumeDelta(10)}
                  >
                    +10%
                  </DeckifyPillButton>
                </Focusable>
              </div>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  flexWrap: "wrap",
                }}
              >
                <span style={{ fontSize: 14, fontWeight: 700 }}>
                  {t("onboarding.audioQuality")}
                </span>
                <Focusable
                  flow-children="horizontal"
                  style={{ display: "flex", gap: 6, flexWrap: "wrap" }}
                >
                  {AUDIO_QUALITY_OPTIONS.map((q) => (
                    <DeckifyPillButton
                      key={q}
                      data-testid={`onboarding-quality-${q}`}
                      active={audioQuality === q}
                      onClick={() => handleSelectQuality(q)}
                    >
                      {q === "lossless" ? "Lossless" : `${q}k`}
                    </DeckifyPillButton>
                  ))}
                </Focusable>
              </div>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                }}
              >
                <span style={{ fontSize: 14, fontWeight: 700 }}>
                  {t("onboarding.autoDucking")}
                </span>
                <DeckifyPillButton
                  data-testid="onboarding-ducking-toggle"
                  active={autoDucking}
                  onClick={handleToggleDucking}
                >
                  {autoDucking ? "ON" : "OFF"}
                </DeckifyPillButton>
              </div>

              <div
                data-testid="onboarding-done-summary"
                style={{
                  marginTop: 4,
                  padding: "10px 12px",
                  borderRadius: 10,
                  background: "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.12)",
                  fontSize: 12,
                  color: "rgba(255, 255, 255, 0.9)",
                }}
              >
                {t("onboarding.doneSummary")} ({engine} · {audioQuality} · {volume}%)
              </div>
            </>
          )}
        </div>

        <Focusable
          flow-children="horizontal"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
          }}
        >
          <DeckifyPillButton
            data-testid="onboarding-skip-btn"
            disabled={saving}
            onClick={() => void handleSkip()}
            style={{ background: "transparent" }}
          >
            {t("onboarding.skipForNow")}
          </DeckifyPillButton>

          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {step > 1 && (
              <DeckifyPillButton
                data-testid="onboarding-back-btn"
                disabled={saving}
                onClick={handleBack}
              >
                {t("onboarding.back")}
              </DeckifyPillButton>
            )}
            {step < TOTAL_STEPS ? (
              <DeckifyPillButton
                data-testid="onboarding-next-btn"
                active
                disabled={saving}
                onClick={handleNext}
              >
                {t("onboarding.next")}
              </DeckifyPillButton>
            ) : (
              <DeckifyPillButton
                data-testid="onboarding-finish-btn"
                active
                disabled={saving}
                onClick={() => void handleFinish()}
              >
                {t("onboarding.finish")}
              </DeckifyPillButton>
            )}
          </div>
        </Focusable>
      </Focusable>
    </div>
  );
};
