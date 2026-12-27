import { FC, useCallback, useEffect, useState } from "react";
import { Focusable } from "@decky/ui";
import { FaCompactDisc, FaExclamationTriangle, FaSync } from "react-icons/fa";
import { rpcClient } from "../../core/rpcClient";
import { AlbumItem, PinnedPlaylistItem } from "../../contracts/types";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import { DeckifyPillButton, focusHalo } from "../../shared/components/InteractiveRow";
import { useTranslation } from "../../i18n";

export function scrollCardIntoView(e: { currentTarget?: EventTarget | null }): void {
  const target = e?.currentTarget as HTMLElement | null | undefined;
  target?.scrollIntoView?.({
    behavior: "smooth",
    inline: "nearest",
    block: "nearest",
  });
}

export interface DiscoveryCardProps {
  testId: string;
  imageUrl?: string | null;
  title: string;
  subtitle?: string;
  roundArtwork?: boolean;
  onActivate: () => void;
  onCardFocus: () => void;
}

export const DiscoveryCard: FC<DiscoveryCardProps> = ({
  testId,
  imageUrl,
  title,
  subtitle,
  roundArtwork = false,
  onActivate,
  onCardFocus,
}) => {
  const [focused, setFocused] = useState(false);

  const handleFocus = (e: { currentTarget?: EventTarget | null }) => {
    setFocused(true);
    scrollCardIntoView(e);
    onCardFocus();
  };

  return (
    <Focusable
      noFocusRing
      data-testid={testId}
      onClick={onActivate}
      onActivate={onActivate}
      onFocus={handleFocus}
      onBlur={() => setFocused(false)}
      onGamepadFocus={handleFocus}
      onGamepadBlur={() => setFocused(false)}
      style={{
        width: 144, flexShrink: 0, padding: 8, borderRadius: 10, background: "#1C1C1C",
        cursor: "pointer", display: "flex", flexDirection: "column", gap: 8, ...focusHalo(focused),
      }}
    >
      <DeckifyImage
        src={imageUrl}
        width={128}
        height={128}
        style={{ borderRadius: roundArtwork ? "50%" : 8, objectFit: "cover", flexShrink: 0 }}
      />
      <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
        <div
          style={{
            fontSize: 13, fontWeight: 400, lineHeight: 1.5, color: "#fff",
            display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical",
            overflow: "hidden", textOverflow: "ellipsis", minHeight: 39,
          }}
        >
          {title}
        </div>
        {subtitle ? (
          <div
            style={{
              fontSize: 11, fontWeight: 600, lineHeight: 1.3, color: "#fff", opacity: 0.65,
              whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
            }}
          >
            {subtitle}
          </div>
        ) : null}
      </div>
    </Focusable>
  );
};

export const NewDropsHeader: FC<{
  isScanning: boolean;
  checked: number;
  total: number;
  onRefresh: () => void;
}> = ({ isScanning, checked, total, onRefresh }) => {
  const { t } = useTranslation();
  return (
    <Focusable
      flow-children="horizontal"
      style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <div style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.2, color: "#fff" }}>
          {t("newDrops.sectionTitle")}
        </div>
        {isScanning && total > 0 && (
          <span
            data-testid="new-drops-progress"
            style={{
              fontSize: 12,
              fontVariantNumeric: "tabular-nums",
              color: "var(--deckify-text-muted, #B8BCBF)",
              padding: "2px 8px",
              borderRadius: 12,
              background: "var(--deckify-surface, rgba(255,255,255,0.06))",
            }}
          >
            {t("newDrops.progress", { checked, total })}
          </span>
        )}
      </div>
      <DeckifyPillButton
        data-testid="new-drops-refresh-btn"
        disabled={isScanning}
        onClick={onRefresh}
        style={{
          minHeight: 36,
          width: "auto",
          padding: "6px 14px",
          fontSize: 12,
          fontWeight: 600,
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          opacity: isScanning ? 0.6 : 1,
        }}
      >
        <FaSync size={10} />
        <span>{t("newDrops.refreshBtn")}</span>
      </DeckifyPillButton>
    </Focusable>
  );
};

interface NewDropRelease {
  id?: string;
  uri?: string;
  name?: string;
  artist?: string;
  album_type?: string;
  release_date?: string;
  image_url?: string | null;
}

interface NewDropsScanStatus {
  scanning?: boolean;
  checked?: number;
  total?: number;
  rate_limited?: boolean;
}

export function useNewDrops() {
  const [releases, setReleases] = useState<NewDropRelease[]>([]);
  const [status, setStatus] = useState<NewDropsScanStatus>({ scanning: false, checked: 0, total: 0, rate_limited: false });
  const [loading, setLoading] = useState(true);
  const [errorCached, setErrorCached] = useState(false);

  const fetchDrops = useCallback(async (force: boolean) => {
    setLoading(true);
    setErrorCached(false);
    try {
      /* v8 ignore start -- defensive branch for forced vs cached new drops fetch */
      const res = force ? await rpcClient.refreshNewDrops(30) : await rpcClient.getNewDrops(false, 21600, 30);
      const list = Array.isArray(res?.releases) ? (res.releases as NewDropRelease[]) : [];
      /* v8 ignore stop -- end defensive branch for forced vs cached new drops fetch */
      const st = (res?.status && typeof res.status === "object" ? res.status : {}) as NewDropsScanStatus;
      setReleases(list);
      setStatus(st);
      if (st.rate_limited || res?.ok === false) {
        setErrorCached(true);
      }
    } catch {
      setErrorCached(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const call = rpcClient.getNewDrops;
    if (typeof call !== "function") {
      setLoading(false);
      return;
    }
    call(false, 21600, 30)
      .then((res) => {
        if (cancelled) return;
        const list = Array.isArray(res?.releases) ? (res.releases as NewDropRelease[]) : [];
        const st = (res?.status && typeof res.status === "object" ? res.status : {}) as NewDropsScanStatus;
        setReleases(list);
        setStatus(st);
        if (st.rate_limited || res?.ok === false) setErrorCached(true);
      })
      .catch(() => {
        /* v8 ignore start -- defensive guard when unmounted before catch runs */
        if (!cancelled) setErrorCached(true);
        /* v8 ignore stop -- end defensive guard when unmounted before catch runs */
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { releases, status, loading, errorCached, refresh: () => void fetchDrops(true) };
}

export const NewDropsSection: FC<{
  onOpenAlbum: (alb: AlbumItem) => void;
  onFocusCollection: (item: PinnedPlaylistItem | null) => void;
}> = ({ onOpenAlbum, onFocusCollection }) => {
  const { t } = useTranslation();
  const { releases, status, loading, errorCached, refresh } = useNewDrops();
  const isScanning = Boolean(status.scanning) || loading;
  const checked = typeof status.checked === "number" ? status.checked : 0;
  const total = typeof status.total === "number" ? status.total : 0;

  return (
    <div data-testid="discovery-new-drops-section" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <NewDropsHeader isScanning={isScanning} checked={checked} total={total} onRefresh={refresh} />
      {errorCached && (
        <div
          style={{
            fontSize: 12,
            color: "var(--deckify-text-muted, #B8BCBF)",
            display: "flex",
            alignItems: "center",
            gap: 8,
          }}
        >
          <FaExclamationTriangle size={11} style={{ color: "#f59e0b", flexShrink: 0 }} />
          <span>{t("newDrops.errorCached")}</span>
        </div>
      )}
      {!isScanning && releases.length === 0 ? (
        <div
          style={{
            background: "var(--deckify-surface, #1C1C1C)",
            color: "var(--deckify-text-muted, #B8BCBF)",
            borderRadius: 10,
            padding: 16,
            fontSize: 13,
            display: "flex",
            alignItems: "center",
            gap: 10,
          }}
        >
          <FaCompactDisc size={16} style={{ flexShrink: 0, opacity: 0.7 }} />
          <span>{t("newDrops.empty")}</span>
        </div>
      ) : releases.length > 0 ? (
        <Focusable
          flow-children="horizontal"
          data-testid="discovery-carousel-new-drops"
          style={{ display: "flex", gap: 16, overflowX: "auto", padding: "6px 4px 10px" }}
        >
          {releases.map((rel, idx) => {
            const subParts = [rel.artist, rel.album_type, rel.release_date].filter(Boolean);
            return (
              <DiscoveryCard
                key={rel.id || rel.uri || idx}
                testId={`discovery-card-new-drop-${idx}`}
                imageUrl={rel.image_url}
                title={rel.name || "Untitled"}
                subtitle={subParts.join(" · ")}
                onActivate={() =>
                  onOpenAlbum({
                    id: rel.id || "",
                    name: rel.name || "",
                    artist: rel.artist || "",
                    image_url: rel.image_url ?? undefined,
                    uri: rel.uri || "",
                  })
                }
                onCardFocus={() =>
                  onFocusCollection({
                    uri: rel.uri || "",
                    name: rel.name || "",
                    image_url: rel.image_url ?? undefined,
                    type: "album",
                  })
                }
              />
            );
          })}
        </Focusable>
      ) : null}
    </div>
  );
};
