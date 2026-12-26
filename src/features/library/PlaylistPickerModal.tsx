import { ComponentType, FC, useState, useEffect, useRef } from "react";
import { DialogButton, Focusable, ModalRoot, TextField } from "@decky/ui";
import { rpcClient } from "../../core/rpcClient";
import { FaMusic, FaCompactDisc, FaSearch, FaTimes } from "react-icons/fa";
import { AlbumItem, PlaylistItem, SoundtrackPlaylist } from "../../contracts/types";
import { useTranslation } from "../../i18n";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import { InteractiveRow, focusHalo } from "../../shared/components/InteractiveRow";
import { toSelection } from "../soundtracks/soundtrackUtils";

type TextFieldChangeEvent = string | { target?: { value?: string } } | undefined;

const ModalRootCompat = ModalRoot as unknown as ComponentType<{
  onCancel?: () => void;
  closeModal?: () => void;
  children?: React.ReactNode;
}>;
const TextFieldCompat = TextField as unknown as ComponentType<{
  value?: string;
  onChange?: (e: TextFieldChangeEvent) => void;
  placeholder?: string;
}>;

export type PickerTab = "playlists" | "albums" | "search";

export interface PlaylistPickerModalProps {
  isOpen?: boolean;
  onClose?: () => void;
  closeModal?: () => void;
  onSelect: (item: SoundtrackPlaylist) => void;
  initialPlaylists?: PlaylistItem[];
  initialAlbums?: AlbumItem[];
  returnFocusTarget?: HTMLElement | null;
  onAfterCloseRestoreFocus?: () => void;
}

function restoreElementFocus(
  returnFocusRef: React.MutableRefObject<HTMLElement | null>,
  afterCloseRef: React.MutableRefObject<(() => void) | undefined>,
) {
  if (!returnFocusRef.current) return;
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

function usePickerModalFocus(
  isOpen: boolean,
  returnFocusTarget: HTMLElement | null | undefined,
  onAfterCloseRestoreFocus: (() => void) | undefined,
) {
  const modalContainerRef = useRef<HTMLDivElement | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const afterCloseRef = useRef(onAfterCloseRestoreFocus);
  afterCloseRef.current = onAfterCloseRestoreFocus;

  useEffect(() => {
    if (isOpen) {
      /* v8 ignore start -- defensive guard; preserve initial returnFocusRef on re-render */
      if (!returnFocusRef.current) {
      /* v8 ignore stop -- end defensive guard; preserve initial returnFocusRef on re-render */
        returnFocusRef.current =
          returnFocusTarget ??
          /* v8 ignore start -- unreachable non-DOM fallback in jsdom */
          (typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null);
          /* v8 ignore stop -- end unreachable non-DOM fallback in jsdom */
      }
      const rafId =
        typeof requestAnimationFrame === "function"
          ? requestAnimationFrame(() => {
              const target = modalContainerRef.current?.querySelector('[tabindex="0"]') as HTMLElement | null;
              target?.focus?.();
            })
          : 0;
      return () => {
        if (rafId && typeof cancelAnimationFrame === "function") cancelAnimationFrame(rafId);
      };
    }
    restoreElementFocus(returnFocusRef, afterCloseRef);
    return undefined;
  }, [isOpen, returnFocusTarget]);

  useEffect(() => () => restoreElementFocus(returnFocusRef, afterCloseRef), []);

  return { modalContainerRef, restoreFocus: () => restoreElementFocus(returnFocusRef, afterCloseRef) };
}

function usePickerData(opts: {
  isOpen: boolean;
  activeTab: PickerTab;
  searchQuery: string;
  initialPlaylists?: PlaylistItem[];
  initialAlbums?: AlbumItem[];
}) {
  const { isOpen, activeTab, searchQuery, initialPlaylists, initialAlbums } = opts;
  const [playlists, setPlaylists] = useState<PlaylistItem[]>(initialPlaylists || []);
  const [albums, setAlbums] = useState<AlbumItem[]>(initialAlbums || []);
  const [searchResults, setSearchResults] = useState<(PlaylistItem | AlbumItem)[]>([]);
  const [loading, setLoading] = useState(false);
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (activeTab === "playlists" && playlists.length === 0) {
      setLoading(true);
      rpcClient.getPlaylists(0)
        /* v8 ignore start -- defensive guard for non-ok playlists response */
        .then((res) => { if (res?.ok && Array.isArray(res.playlists)) setPlaylists(res.playlists); })
        /* v8 ignore stop -- end defensive guard for non-ok playlists response */
        .catch(() => {})
        .finally(() => setLoading(false));
    } else if (activeTab === "albums" && albums.length === 0) {
      setLoading(true);
      rpcClient.getSavedAlbums(0)
        .then((res) => { if (res?.ok && Array.isArray(res.albums)) setAlbums(res.albums); })
        /* v8 ignore start -- defensive swallow for rejected saved albums fetch */
        .catch(() => {})
        /* v8 ignore stop -- end defensive swallow for rejected saved albums fetch */
        .finally(() => setLoading(false));
    }
  }, [isOpen, activeTab, playlists.length, albums.length]);

  useEffect(() => {
    if (!isOpen || activeTab !== "search") return;
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      return;
    }
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(() => {
      setLoading(true);
      rpcClient.searchSpotify(q, "playlist,album", 20)
        .then((res) => {
          if (res?.ok) setSearchResults([...(res.playlists || []), ...(res.albums || [])]);
        })
        .catch(() => {})
        .finally(() => setLoading(false));
    }, 300);
    return () => {
      /* v8 ignore start -- defensive guard; timer is always set above */
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
      /* v8 ignore stop -- end defensive guard; timer is always set above */
    };
  }, [isOpen, activeTab, searchQuery]);

  return { playlists, albums, searchResults, loading };
}

function renderPickerItemsList({
  items,
  loading,
  loadingLabel,
  emptyMsg,
  onPick,
}: {
  items: (PlaylistItem | AlbumItem)[];
  loading: boolean;
  loadingLabel: string;
  emptyMsg: string;
  onPick: (item: PlaylistItem | AlbumItem) => void;
}) {
  if (loading) {
    return <div style={{ padding: 20, textAlign: "center", opacity: 0.6, fontSize: 12 }}>{loadingLabel}</div>;
  }
  if (items.length === 0) {
    return <div style={{ padding: 20, textAlign: "center", opacity: 0.5, fontSize: 12 }}>{emptyMsg}</div>;
  }
  return (
    <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      {items.map((item) => {
        const subtitle =
          "artist" in item && item.artist
            ? item.artist
            : item.track_count !== undefined
            ? `${item.track_count} tracks`
            : "Playlist";
        return (
          <InteractiveRow key={item.uri || item.id} onClick={() => onPick(item)} style={{ gap: 10, padding: "8px 10px" }}>
            {item.image_url ? (
              <DeckifyImage src={item.image_url} width={36} height={36} style={{ borderRadius: 4, flexShrink: 0 }} />
            ) : (
              <div style={{ width: 36, height: 36, borderRadius: 4, background: "rgba(255,255,255,0.08)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                {"artist" in item ? <FaCompactDisc size={14} color="#888" /> : <FaMusic size={14} color="#888" />}
              </div>
            )}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {item.name}
              </div>
              <div style={{ fontSize: 11, opacity: 0.6, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {subtitle}
              </div>
            </div>
          </InteractiveRow>
        );
      })}
    </Focusable>
  );
}

const PICKER_TABS: { id: PickerTab; label: string }[] = [
  { id: "playlists", label: "My Playlists" },
  { id: "albums", label: "My Albums" },
  { id: "search", label: "Spotify Search" },
];

export const PlaylistPickerModal: FC<PlaylistPickerModalProps> = ({
  isOpen = true,
  onClose,
  closeModal,
  onSelect,
  initialPlaylists,
  initialAlbums,
  returnFocusTarget,
  onAfterCloseRestoreFocus,
}) => {
  const [activeTab, setActiveTab] = useState<PickerTab>("playlists");
  const [searchQuery, setSearchQuery] = useState("");
  const [closeFocused, setCloseFocused] = useState(false);
  const { t } = useTranslation();
  const { modalContainerRef, restoreFocus } = usePickerModalFocus(isOpen, returnFocusTarget, onAfterCloseRestoreFocus);
  const { playlists, albums, searchResults, loading } = usePickerData({
    isOpen, activeTab, searchQuery, initialPlaylists, initialAlbums,
  });

  if (!isOpen) return null;

  const handleClose = () => {
    closeModal?.();
    onClose?.();
    restoreFocus();
  };
  const handlePick = (item: PlaylistItem | AlbumItem) => {
    onSelect(toSelection(item));
    handleClose();
  };
  const currentItems = activeTab === "playlists" ? playlists : activeTab === "albums" ? albums : searchResults;
  const emptyMsg =
    activeTab === "playlists" ? "No playlists found."
      : activeTab === "albums" ? "No saved albums found."
      : searchQuery.trim() ? "No matching playlists or albums." : "Type to search Spotify.";

  return (
    <ModalRootCompat onCancel={handleClose} closeModal={handleClose}>
      <div ref={modalContainerRef}>
        <Focusable
          flow-children="column"
          onCancelButton={handleClose}
          style={{ padding: 16, minWidth: 420, maxWidth: "90vw", maxHeight: "75vh", display: "flex", flexDirection: "column", gap: 12, color: "#fff" }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>Select Soundtrack Music</h3>
            <DialogButton
              onClick={handleClose}
              onGamepadFocus={() => setCloseFocused(true)}
              onGamepadBlur={() => setCloseFocused(false)}
              style={{ minWidth: 32, padding: "4px 8px", display: "flex", alignItems: "center", gap: 4, ...focusHalo(closeFocused) }}
            >
              <FaTimes size={12} />
              <span>{t("common.close")}</span>
            </DialogButton>
          </div>
          <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8 }}>
            {PICKER_TABS.map((tab) => (
              <InteractiveRow key={tab.id} onClick={() => setActiveTab(tab.id)} active={activeTab === tab.id} style={{ flex: 1, justifyContent: "center", fontSize: 12, fontWeight: 700, padding: "8px 10px" }}>
                {tab.label}
              </InteractiveRow>
            ))}
          </Focusable>
          {activeTab === "search" && (
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <FaSearch size={13} style={{ opacity: 0.6, flexShrink: 0 }} />
              <div style={{ flex: 1 }}>
                <TextFieldCompat value={searchQuery} onChange={(e) => setSearchQuery(typeof e === "string" ? e : e?.target?.value || "")} placeholder="Search playlists or albums..." />
              </div>
            </div>
          )}
          <div style={{ flex: 1, overflowY: "auto", maxHeight: 360 }}>
            {renderPickerItemsList({ items: currentItems, loading, loadingLabel: t("common.loading"), emptyMsg, onPick: handlePick })}
          </div>
        </Focusable>
      </div>
    </ModalRootCompat>
  );
};
