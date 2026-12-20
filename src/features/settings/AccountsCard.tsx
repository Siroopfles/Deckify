import { FC, useCallback, useEffect, useRef, useState } from "react";
import { DropdownItem, Focusable } from "@decky/ui";
import { addEventListener, removeEventListener } from "@decky/api";
import {
  FaEdit,
  FaPlus,
  FaRedo,
  FaSteam,
  FaTrash,
  FaUser,
} from "react-icons/fa";
import { QRCodeSVG } from "qrcode.react";
import { rpcClient } from "../../core/rpcClient";
import { useTranslation } from "../../i18n";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import { DeckifyPillButton } from "../../shared/components/InteractiveRow";
import { CARD_STYLE } from "./StorageDashboardCard";
import { COMPACT_BTN_STYLE, useEscapeAndRestoreFocus } from "./settingsCards";

export interface SpotifyProfileSummary {
  profile_id: string;
  spotify_user_id?: string | null;
  display_name?: string | null;
  nickname?: string | null;
  avatar_url?: string | null;
  linked_steam_id64?: string | null;
  linked_steam_name?: string | null;
}

export interface SteamUserSummary {
  steam_id64: string;
  account_name?: string | null;
  persona_name?: string | null;
  display_name?: string | null;
}

const MAX_PROFILES_FALLBACK = 5;

const DANGER_BTN_STYLE = {
  ...COMPACT_BTN_STYLE,
  borderRadius: 4,
  background: "rgba(229, 72, 77, 0.2)",
  color: "var(--deckify-danger, #E5484D)",
  border: "1px solid rgba(229, 72, 77, 0.5)",
} as const;

function getProfileLabel(profile: SpotifyProfileSummary): string {
  const nick = (profile.nickname || "").trim();
  if (nick) return nick;
  const disp = (profile.display_name || "").trim();
  if (disp) return disp;
  return (profile.spotify_user_id || profile.profile_id || "").trim();
}

function getSteamUserLabel(user: SteamUserSummary): string {
  const persona = (user.persona_name || user.display_name || "").trim();
  const account = (user.account_name || "").trim();
  if (persona && account && persona !== account) {
    return `${persona} (${account})`;
  }
  return persona || account || user.steam_id64;
}

interface RemoveConfirmModalProps {
  profileName: string;
  isBusy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

const RemoveAccountConfirmModal: FC<RemoveConfirmModalProps> = ({
  profileName,
  isBusy,
  onCancel,
  onConfirm,
}) => {
  const { t } = useTranslation();
  const modalRef = useRef<HTMLDivElement | null>(null);
  useEscapeAndRestoreFocus(modalRef, onCancel);

  return (
    <div
      ref={modalRef}
      data-testid="accounts-remove-confirm-modal"
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.85)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 220,
      }}
    >
      <Focusable
        flow-children="column"
        onCancelButton={onCancel}
        {...({ vgp_oncancel: onCancel } as Record<string, unknown>)}
        style={{
          background: "#1C1C1C",
          border: "1px solid rgba(255,255,255,0.15)",
          borderRadius: 14,
          padding: 24,
          width: 440,
          maxWidth: "90%",
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        <h3
          style={{
            margin: 0,
            fontSize: 16,
            fontWeight: 600,
            color: "var(--deckify-danger, #E5484D)",
          }}
        >
          {t("accounts.removeConfirmTitle")}
        </h3>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, opacity: 0.9 }}>
          {t("accounts.removeConfirmBody", { name: profileName })}
        </p>
        <Focusable
          flow-children="horizontal"
          style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}
        >
          {/* Cancel first so it receives default focus */}
          <DeckifyPillButton
            data-testid="accounts-remove-cancel-btn"
            disabled={isBusy}
            onClick={onCancel}
            style={{ ...COMPACT_BTN_STYLE, borderRadius: 4 }}
          >
            {t("common.cancel")}
          </DeckifyPillButton>
          <DeckifyPillButton
            data-testid="accounts-remove-confirm-btn"
            disabled={isBusy}
            onClick={onConfirm}
            style={DANGER_BTN_STYLE}
          >
            {t("accounts.removeBtn")}
          </DeckifyPillButton>
        </Focusable>
      </Focusable>
    </div>
  );
};

interface OAuthQrModalProps {
  landingUrl: string;
  onClose: () => void;
}

const OAuthQrModal: FC<OAuthQrModalProps> = ({ landingUrl, onClose }) => {
  const { t } = useTranslation();
  const modalRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  useEscapeAndRestoreFocus(modalRef, onClose);
  useEffect(() => {
    const el = modalRef.current;
    const handleCancel = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      (e as unknown as { stopImmediatePropagation?: () => void }).stopImmediatePropagation?.();
      onCloseRef.current();
    };
    el?.addEventListener?.("vgp_oncancel", handleCancel);
    return () => {
      el?.removeEventListener?.("vgp_oncancel", handleCancel);
    };
  }, []);

  return (
    <div
      ref={modalRef}
      role="dialog"
      aria-modal="true"
      data-testid="accounts-oauth-qr-modal"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "rgba(0,0,0,0.72)",
      }}
    >
      <Focusable
        onCancelButton={onClose}
        style={{
          width: 340,
          maxWidth: "90vw",
          borderRadius: 10,
          padding: 20,
          background: "var(--deckify-surface, #1C1C1C)",
          border: "1px solid var(--deckify-border, rgba(255,255,255,0.14))",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 14,
        }}
      >
        <h3
          style={{
            margin: 0,
            fontSize: 16,
            fontWeight: 600,
            color: "var(--deckify-accent, #1DB954)",
          }}
        >
          {t("accounts.addAccount")}
        </h3>
        <div
          style={{
            padding: 12,
            borderRadius: 8,
            background: "#FFFFFF",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <QRCodeSVG value={landingUrl} size={180} />
        </div>
        <div
          data-testid="accounts-oauth-qr-url"
          style={{
            fontSize: 11,
            opacity: 0.8,
            wordBreak: "break-all",
            textAlign: "center",
            maxWidth: "100%",
          }}
        >
          {landingUrl}
        </div>
        <Focusable
          flow-children="horizontal"
          style={{ display: "flex", justifyContent: "flex-end", width: "100%", gap: 8 }}
        >
          <DeckifyPillButton
            data-testid="accounts-oauth-qr-close-btn"
            onClick={onClose}
            style={{ ...COMPACT_BTN_STYLE, borderRadius: 4 }}
          >
            {t("common.close")}
          </DeckifyPillButton>
        </Focusable>
      </Focusable>
    </div>
  );
};

export interface AccountsCardProps {
  showToast: (msg: string) => void;
  onStartAddAccount?: () => void;
  onReauthAccount?: (profile: SpotifyProfileSummary) => void;
}

export const AccountsCard: FC<AccountsCardProps> = ({
  showToast,
  onStartAddAccount,
  onReauthAccount,
}) => {
  const { t } = useTranslation();
  const [profiles, setProfiles] = useState<SpotifyProfileSummary[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string | null>(null);
  const [maxProfiles, setMaxProfiles] = useState<number>(MAX_PROFILES_FALLBACK);
  const [steamUsers, setSteamUsers] = useState<SteamUserSummary[]>([]);
  const [isSwitching, setIsSwitching] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [nicknameDraft, setNicknameDraft] = useState("");
  const [removeTarget, setRemoveTarget] = useState<SpotifyProfileSummary | null>(null);
  const [oauthQrUrl, setOauthQrUrl] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [profRes, steamRes] = await Promise.all([
        rpcClient.getProfiles(),
        rpcClient.getSteamUsers().catch(() => ({ ok: true, users: [] })),
      ]);
      if (profRes?.ok !== false) {
        setProfiles(Array.isArray(profRes?.profiles) ? (profRes.profiles as SpotifyProfileSummary[]) : []);
        setActiveProfileId(typeof profRes?.active_profile_id === "string" ? profRes.active_profile_id : null);
        if (typeof profRes?.max_profiles === "number") {
          setMaxProfiles(profRes.max_profiles);
        }
      }
      if (steamRes && Array.isArray((steamRes as { users?: unknown }).users)) {
        setSteamUsers((steamRes as { users: SteamUserSummary[] }).users);
      }
    } catch {
      // keep existing state
    }
  }, []);

  useEffect(() => {
    void loadData();
    const unsub = addEventListener<[Record<string, unknown>]>("profiles_changed", (payload) => {
      if (payload && Array.isArray(payload.profiles)) {
        setProfiles(payload.profiles as SpotifyProfileSummary[]);
      }
      if (payload && typeof payload.active_profile_id === "string") {
        setActiveProfileId(payload.active_profile_id);
      }
      setOauthQrUrl(null);
    });
    return () => {
      removeEventListener("profiles_changed", unsub);
    };
  }, [loadData]);

  const handleSwitch = useCallback(
    async (profile: SpotifyProfileSummary) => {
      setIsSwitching(true);
      try {
        const res = await rpcClient.switchProfile(profile.profile_id);
        if (res?.ok === false) {
          showToast(t("accounts.switchFailedToast"));
          return;
        }
        setActiveProfileId(profile.profile_id);
        showToast(t("accounts.switchedToast", { name: getProfileLabel(profile) }));
        await loadData();
      } catch {
        showToast(t("accounts.switchFailedToast"));
      } finally {
        setIsSwitching(false);
      }
    },
    [loadData, showToast, t],
  );

  const handleSaveNickname = useCallback(
    async (profileId: string) => {
      setIsBusy(true);
      try {
        const res = await rpcClient.renameProfile(profileId, nicknameDraft.trim());
        if (res?.ok !== false) {
          setEditingProfileId(null);
          setNicknameDraft("");
          await loadData();
        }
      } finally {
        setIsBusy(false);
      }
    },
    [loadData, nicknameDraft],
  );

  const handleConfirmRemove = useCallback(async () => {
    if (!removeTarget) return;
    setIsBusy(true);
    try {
      const res = await rpcClient.removeProfile(removeTarget.profile_id);
      if (res?.ok !== false) {
        await loadData();
      } else {
        showToast(String(res.error || t("accounts.switchFailedToast")));
      }
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : t("accounts.switchFailedToast"));
    } finally {
      setIsBusy(false);
      setRemoveTarget(null);
    }
  }, [loadData, removeTarget, showToast, t]);

  const handleLinkSteamUser = useCallback(
    async (profile: SpotifyProfileSummary, nextSteamId64: string) => {
      const cleanId = nextSteamId64.trim() || null;
      const previousOwner = cleanId
        ? profiles.find(
            (p) =>
              p.profile_id !== profile.profile_id &&
              p.linked_steam_id64 === cleanId,
          )
        : undefined;
      setIsBusy(true);
      try {
        const res = await rpcClient.linkProfileToSteamUser(profile.profile_id, cleanId);
        if (res?.ok === false) {
          showToast(String(res.error || t("accounts.switchFailedToast")));
          return;
        }
        if (previousOwner || res?.unlinked_profile_id) {
          const prevLabel = previousOwner
            ? getProfileLabel(previousOwner)
            : String(res?.unlinked_profile_id || "");
          showToast(
            t("accounts.steamLinkMovedToast", {
              name: getProfileLabel(profile),
              previous: prevLabel,
            }),
          );
        }
        await loadData();
      } finally {
        setIsBusy(false);
      }
    },
    [loadData, profiles, showToast, t],
  );

  const startQrOAuthFlow = useCallback(async () => {
    try {
      const res = await rpcClient.startOAuth("qr", "add_account");
      const landingUrl =
        res && typeof res.landing_url === "string" ? res.landing_url.trim() : "";
      if (res?.ok !== false && landingUrl) {
        setOauthQrUrl(landingUrl);
        return;
      }
      showToast(String(res?.error || t("accounts.switchFailedToast")));
    } catch {
      showToast(t("accounts.switchFailedToast"));
    }
  }, [showToast, t]);

  const handleAddAccount = useCallback(async () => {
    if (profiles.length >= maxProfiles) {
      showToast(t("accounts.maxAccountsReached"));
      return;
    }
    if (onStartAddAccount) {
      onStartAddAccount();
      return;
    }
    await startQrOAuthFlow();
  }, [maxProfiles, onStartAddAccount, profiles.length, showToast, startQrOAuthFlow, t]);

  const handleReauth = useCallback(
    async (profile: SpotifyProfileSummary) => {
      if (onReauthAccount) {
        onReauthAccount(profile);
        return;
      }
      await startQrOAuthFlow();
    },
    [onReauthAccount, startQrOAuthFlow],
  );

  const atLimit = profiles.length >= maxProfiles;

  return (
    <div data-testid="accounts-card" style={CARD_STYLE}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          marginBottom: 10,
        }}
      >
        <h3
          style={{
            margin: 0,
            fontSize: 14,
            fontWeight: 700,
            color: "var(--deckify-accent, #1DB954)",
          }}
        >
          {t("accounts.cardTitle")}
        </h3>
        <span
          data-testid="accounts-count-pill"
          style={{
            fontSize: 12,
            fontWeight: 600,
            padding: "2px 8px",
            borderRadius: 10,
            background: "rgba(255,255,255,0.08)",
            color: "var(--deckify-text-muted, #B8BCBF)",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {t("accounts.countPill", { count: profiles.length })}
        </span>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {profiles.map((profile) => {
          const isActive = profile.profile_id === activeProfileId;
          const displayLabel = getProfileLabel(profile);
          const hasNicknameOverride = Boolean(
            profile.nickname &&
              profile.display_name &&
              profile.nickname.trim() !== profile.display_name.trim(),
          );
          const isEditing = editingProfileId === profile.profile_id;

          const steamOptions = [
            { data: "", label: t("accounts.steamUnlinked") },
            ...steamUsers.map((user) => {
              const other = profiles.find(
                (p) =>
                  p.profile_id !== profile.profile_id &&
                  p.linked_steam_id64 === user.steam_id64,
              );
              const baseLabel = getSteamUserLabel(user);
              return {
                data: user.steam_id64,
                label: other
                  ? `${baseLabel} — ${t("accounts.steamMovedFromHint", { otherName: getProfileLabel(other) })}`
                  : baseLabel,
              };
            }),
          ];

          return (
            <div
              key={profile.profile_id}
              data-testid={`account-row-${profile.profile_id}`}
              style={{
                padding: 12,
                borderRadius: 8,
                background: "rgba(255,255,255,0.03)",
                border: isActive
                  ? "1px solid rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.35)"
                  : "1px solid rgba(255,255,255,0.06)",
                display: "flex",
                flexDirection: "column",
                gap: 8,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <DeckifyImage
                  src={profile.avatar_url || null}
                  width={40}
                  height={40}
                  style={{ borderRadius: 20, flexShrink: 0 }}
                  fallback={<FaUser size={16} color="var(--deckify-text-muted, #B8BCBF)" />}
                />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                    <span
                      style={{
                        fontSize: 14,
                        fontWeight: 600,
                        color: "var(--deckify-text, #FFFFFF)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {displayLabel}
                    </span>
                    {isActive ? (
                      <span
                        data-testid="account-active-badge"
                        style={{
                          fontSize: 12,
                          fontWeight: 600,
                          padding: "2px 6px",
                          borderRadius: 4,
                          background: "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.18)",
                          color: "var(--deckify-accent, #1DB954)",
                          flexShrink: 0,
                        }}
                      >
                        {t("accounts.activeBadge")}
                      </span>
                    ) : null}
                  </div>
                  <div
                    style={{
                      fontSize: 12,
                      color: "var(--deckify-text-muted, #B8BCBF)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {hasNicknameOverride
                      ? `${profile.display_name} · ${profile.spotify_user_id || profile.profile_id}`
                      : profile.spotify_user_id || profile.profile_id}
                  </div>
                  {profile.linked_steam_id64 ? (
                    <div
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        marginTop: 4,
                        fontSize: 12,
                        fontWeight: 600,
                        color: "var(--deckify-accent, #1DB954)",
                      }}
                    >
                      <FaSteam size={12} />
                      <span>
                        {t("accounts.steamLinkedBadge", {
                          steamName:
                            profile.linked_steam_name || profile.linked_steam_id64,
                        })}
                      </span>
                    </div>
                  ) : null}
                </div>
              </div>

              {/* Steam User 1:1 Linking Picker (D-28) */}
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <DropdownItem
                  data-testid={`account-steam-picker-${profile.profile_id}`}
                  label={t("accounts.steamLinkLabel")}
                  description={
                    steamUsers.length === 0 ? t("accounts.steamNoUsers") : undefined
                  }
                  disabled={isBusy || isSwitching || steamUsers.length === 0}
                  rgOptions={steamOptions}
                  selectedOption={profile.linked_steam_id64 || ""}
                  onChange={(opt) => void handleLinkSteamUser(profile, String(opt.data ?? ""))}
                />
              </div>

              {isEditing ? (
                <Focusable
                  flow-children="horizontal"
                  style={{ display: "flex", alignItems: "center", gap: 8 }}
                >
                  <input
                    type="text"
                    data-testid={`account-nickname-input-${profile.profile_id}`}
                    value={nicknameDraft}
                    onChange={(e) => setNicknameDraft(e.target.value)}
                    placeholder={t("accounts.nicknamePlaceholder")}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      padding: "6px 10px",
                      borderRadius: 6,
                      border: "1px solid rgba(255,255,255,0.14)",
                      background: "rgba(0,0,0,0.35)",
                      color: "var(--deckify-text, #FFFFFF)",
                      fontSize: 14,
                    }}
                  />
                  <DeckifyPillButton
                    data-testid="account-nickname-save-btn"
                    disabled={isBusy}
                    onClick={() => void handleSaveNickname(profile.profile_id)}
                    style={COMPACT_BTN_STYLE}
                  >
                    {t("accounts.nicknameSave")}
                  </DeckifyPillButton>
                  <DeckifyPillButton
                    onClick={() => {
                      setEditingProfileId(null);
                      setNicknameDraft("");
                    }}
                    style={COMPACT_BTN_STYLE}
                  >
                    {t("common.cancel")}
                  </DeckifyPillButton>
                </Focusable>
              ) : null}

              <Focusable
                flow-children="horizontal"
                style={{ display: "flex", flexWrap: "wrap", gap: 8 }}
              >
                {!isActive ? (
                  <DeckifyPillButton
                    data-testid={`account-switch-btn-${profile.profile_id}`}
                    disabled={isSwitching || isBusy}
                    onClick={() => void handleSwitch(profile)}
                    style={COMPACT_BTN_STYLE}
                  >
                    {isSwitching ? t("accounts.switching") : t("accounts.switchBtn")}
                  </DeckifyPillButton>
                ) : null}
                <DeckifyPillButton
                  data-testid={`account-nickname-btn-${profile.profile_id}`}
                  disabled={isBusy || isSwitching}
                  onClick={() => {
                    setEditingProfileId(profile.profile_id);
                    setNicknameDraft(profile.nickname || "");
                  }}
                  style={{ ...COMPACT_BTN_STYLE, gap: 6 }}
                >
                  <FaEdit size={11} />
                  <span>{t("accounts.editNicknameBtn")}</span>
                </DeckifyPillButton>
                <DeckifyPillButton
                  data-testid={`account-reauth-btn-${profile.profile_id}`}
                  disabled={isBusy || isSwitching}
                  onClick={() => void handleReauth(profile)}
                  style={{ ...COMPACT_BTN_STYLE, gap: 6 }}
                >
                  <FaRedo size={11} />
                  <span>{t("accounts.reauthBtn")}</span>
                </DeckifyPillButton>
                <DeckifyPillButton
                  data-testid={`account-remove-btn-${profile.profile_id}`}
                  disabled={isBusy || isSwitching}
                  onClick={() => setRemoveTarget(profile)}
                  style={{ ...DANGER_BTN_STYLE, gap: 6 }}
                >
                  <FaTrash size={11} />
                  <span>{t("accounts.removeBtn")}</span>
                </DeckifyPillButton>
              </Focusable>
            </div>
          );
        })}
      </div>

      <Focusable
        flow-children="horizontal"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          marginTop: 12,
          flexWrap: "wrap",
        }}
      >
        <DeckifyPillButton
          data-testid="accounts-add-btn"
          disabled={atLimit || isBusy || isSwitching}
          onClick={() => void handleAddAccount()}
          style={{ ...COMPACT_BTN_STYLE, gap: 6 }}
        >
          <FaPlus size={11} />
          <span>{t("accounts.addAccount")}</span>
        </DeckifyPillButton>
        {atLimit ? (
          <span
            data-testid="accounts-limit-hint"
            style={{ fontSize: 12, color: "var(--deckify-text-muted, #B8BCBF)" }}
          >
            {t("accounts.maxAccountsReached")}
          </span>
        ) : null}
      </Focusable>

      {removeTarget ? (
        <RemoveAccountConfirmModal
          profileName={getProfileLabel(removeTarget)}
          isBusy={isBusy}
          onCancel={() => setRemoveTarget(null)}
          onConfirm={() => void handleConfirmRemove()}
        />
      ) : null}

      {oauthQrUrl ? (
        <OAuthQrModal
          landingUrl={oauthQrUrl}
          onClose={() => setOauthQrUrl(null)}
        />
      ) : null}
    </div>
  );
};
