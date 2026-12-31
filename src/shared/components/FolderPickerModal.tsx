import { FC, useEffect, useRef, useState } from "react";
import { Focusable, TextField } from "@decky/ui";
import { FaCheck, FaFolder, FaFolderOpen, FaLock, FaPlus } from "react-icons/fa";
import { rpcClient } from "../../core/rpcClient";
import { useTranslation } from "../../i18n";
import { useVgpOnCancel } from "../hooks/useVgpOnCancel";
import { InteractiveRow } from "./InteractiveRow";

export const MAX_FOLDER_NAME_LENGTH = 64;

export interface PlaylistFolderItem {
  id: string;
  name: string;
  playlist_ids?: string[];
  source?: string;
}

export interface MovePlaylistToFolderParams {
  playlistId: string;
  currentFolderId?: string | null;
  targetFolderId?: string | null;
  newFolderName?: string | null;
  folders?: PlaylistFolderItem[];
}

export interface FolderPickerModalProps {
  playlistId: string;
  playlistName: string;
  folders: PlaylistFolderItem[];
  currentFolderId?: string | null;
  onClose: () => void;
  onSelectMove: (targetFolderId: string | null) => void | Promise<void>;
  onCreateAndMove: (folderName: string) => void | Promise<void>;
}

export function isReadOnlyNativeFolder(folder: PlaylistFolderItem | undefined | null): boolean {
  if (!folder) return false;
  return folder.source === "spotify" || folder.source === "spotify_client";
}

export function normalizeFolderName(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed || trimmed.length > MAX_FOLDER_NAME_LENGTH) return null;
  return trimmed;
}

function validateMoveRequest(params: MovePlaylistToFolderParams):
  | { ok: true; cleanPlaylistId: string; wantsNewFolder: boolean; cleanNewName: string | null }
  | { ok: false; error: string } {
  const { playlistId, targetFolderId, newFolderName, folders = [] } = params;
  /* v8 ignore start -- invariant: defensive fallback for missing playlistId */
  const cleanPlaylistId = (playlistId ?? "").trim();
  /* v8 ignore stop -- end invariant: defensive fallback for missing playlistId */
  if (!cleanPlaylistId) return { ok: false, error: "Missing playlistId" };

  const wantsNewFolder = newFolderName !== undefined && newFolderName !== null;
  const cleanNewName = wantsNewFolder ? normalizeFolderName(newFolderName) : null;
  if (wantsNewFolder && !cleanNewName) {
    return { ok: false, error: "Folder name cannot be empty" };
  }
  if (!wantsNewFolder && targetFolderId) {
    const targetFolder = folders.find((f) => f.id === targetFolderId);
    if (isReadOnlyNativeFolder(targetFolder)) {
      return { ok: false, error: "Native Spotify folders are read-only" };
    }
  }
  return { ok: true, cleanPlaylistId, wantsNewFolder, cleanNewName };
}

export async function movePlaylistToFolder(
  params: MovePlaylistToFolderParams,
): Promise<{ ok: boolean; error?: string | null }> {
  const validated = validateMoveRequest(params);
  if (!validated.ok) return validated;

  const { currentFolderId, targetFolderId, folders = [] } = params;
  const { cleanPlaylistId, wantsNewFolder, cleanNewName } = validated;
  const currentFolder = currentFolderId ? folders.find((f) => f.id === currentFolderId) : undefined;
  const canRemoveFromCurrent = Boolean(currentFolderId) && !isReadOnlyNativeFolder(currentFolder);

  if (canRemoveFromCurrent && (wantsNewFolder || currentFolderId !== targetFolderId)) {
    const removeRes = await rpcClient.managePlaylistFolder(
      "remove_playlist",
      currentFolderId!,
      "",
      cleanPlaylistId,
    );
    if (!removeRes?.ok) {
      return removeRes ?? { ok: false, error: "Failed to remove playlist from folder" };
    }
  }

  if (cleanNewName) {
    return rpcClient.managePlaylistFolder("create", "", cleanNewName, cleanPlaylistId);
  }
  if (targetFolderId && targetFolderId !== currentFolderId) {
    return rpcClient.managePlaylistFolder("add_playlist", targetFolderId, "", cleanPlaylistId);
  }
  return { ok: true };
}

const FolderPickerItemRow: FC<{
  folder: PlaylistFolderItem;
  isCurrent: boolean;
  onSelect: (folder: PlaylistFolderItem) => void;
}> = ({ folder, isCurrent, onSelect }) => {
  const { t } = useTranslation();
  const readOnly = isReadOnlyNativeFolder(folder);
  return (
    <InteractiveRow
      data-testid={`folder-picker-item-${folder.id}`}
      aria-disabled={readOnly ? true : undefined}
      onClick={() => {
        if (!readOnly) onSelect(folder);
      }}
      style={{
        gap: 10,
        opacity: readOnly ? 0.5 : 1,
        cursor: readOnly ? "not-allowed" : "pointer",
        color: isCurrent ? "var(--deckify-accent, #1DB954)" : "#fff",
      }}
    >
      {readOnly ? <FaLock size={11} /> : <FaFolder size={12} />}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {folder.name}
        </div>
        {readOnly && (
          <div data-testid={`folder-picker-readonly-${folder.id}`} style={{ fontSize: 10, opacity: 0.75 }}>
            {t("folderPicker.readOnlyNative")}
          </div>
        )}
      </div>
      {isCurrent && !readOnly && <FaCheck size={11} color="var(--deckify-accent, #1DB954)" />}
    </InteractiveRow>
  );
};

const FolderPickerCreateSection: FC<{
  showNewInput: boolean;
  newFolderName: string;
  nameError: string | null;
  onOpen: () => void;
  onNameChange: (val: string) => void;
  onSubmit: () => void;
}> = ({ showNewInput, newFolderName, nameError, onOpen, onNameChange, onSubmit }) => {
  const { t } = useTranslation();
  if (!showNewInput) {
    return (
      <InteractiveRow
        data-testid="folder-picker-new-toggle"
        onClick={onOpen}
        style={{ gap: 10, color: "var(--deckify-accent, #1DB954)" }}
      >
        <FaPlus size={12} />
        <span>{t("folderPicker.newFolder")}</span>
      </InteractiveRow>
    );
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 4 }}>
      <TextField
        value={newFolderName}
        onChange={(e: { target?: { value?: string } }) =>
          /* v8 ignore start -- invariant: defensive fallback for synthetic event without value */
          onNameChange((e?.target?.value ?? "").slice(0, MAX_FOLDER_NAME_LENGTH))
          /* v8 ignore stop -- end invariant: defensive fallback for synthetic event without value */
        }
        bShowClearAction
        spellCheck={false}
        label={t("folderPicker.newFolderPlaceholder")}
      />
      {nameError && <div style={{ fontSize: 11, color: "#FF6B6B" }}>{nameError}</div>}
      <InteractiveRow
        data-testid="folder-picker-create-submit"
        onClick={onSubmit}
        style={{ justifyContent: "center", gap: 8, color: "var(--deckify-accent, #1DB954)" }}
      >
        <FaPlus size={11} />
        <span>{t("folderPicker.createAndMove")}</span>
      </InteractiveRow>
    </div>
  );
};

const FOLDER_MODAL_BACKDROP_STYLE = {
  position: "absolute" as const,
  top: 0, left: 0, right: 0, bottom: 38,
  background: "rgba(0,0,0,0.85)",
  display: "flex", alignItems: "center", justifyContent: "center", zIndex: 110,
};

const FOLDER_MODAL_PANEL_STYLE = {
  background: "#1c1c1c", border: "1px solid rgba(255,255,255,0.15)", borderRadius: 14,
  padding: 20, width: 400, maxWidth: "90%", maxHeight: "82%", overflowY: "auto" as const,
  display: "flex", flexDirection: "column" as const, gap: 8,
};

function useFolderPickerFocus(panelRef: React.RefObject<HTMLDivElement | null>): void {
  const prevFocusedRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    prevFocusedRef.current =
      typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
    const raf =
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame(() => {
            const rootRow = panelRef.current?.querySelector(
              '[data-testid="folder-picker-root"]',
            ) as HTMLElement | null;
            rootRow?.focus?.();
          })
        : null;
    return () => {
      if (raf !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(raf);
      const prev = prevFocusedRef.current;
      prevFocusedRef.current = null;
      if (prev && prev.isConnected) prev.focus?.();
    };
  }, [panelRef]);
}

export const FolderPickerModal: FC<FolderPickerModalProps> = ({
  playlistName,
  folders,
  currentFolderId,
  onClose,
  onSelectMove,
  onCreateAndMove,
}) => {
  const { t } = useTranslation();
  const [showNewInput, setShowNewInput] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  useVgpOnCancel(panelRef, onClose);
  useFolderPickerFocus(panelRef);

  const handleSelectFolder = (folder: PlaylistFolderItem) => {
    /* v8 ignore start -- invariant: read-only native folders are already blocked by FolderPickerItemRow */
    if (!isReadOnlyNativeFolder(folder)) void onSelectMove(folder.id);
    /* v8 ignore stop -- end invariant: read-only native folders are already blocked by FolderPickerItemRow */
  };

  const handleCreateSubmit = () => {
    const clean = normalizeFolderName(newFolderName);
    if (!clean) { setNameError(t("folderPicker.moveFailedToast")); return; }
    setNameError(null);
    void onCreateAndMove(clean);
  };

  return (
    <div data-testid="folder-picker-modal" style={FOLDER_MODAL_BACKDROP_STYLE}>
      <div ref={panelRef} style={{ display: "contents" }}>
        <Focusable flow-children="column" onCancelButton={onClose} style={FOLDER_MODAL_PANEL_STYLE}>
        <div style={{ marginBottom: 4 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: "#fff" }}>{t("folderPicker.title")}</div>
          <div style={{ fontSize: 12, opacity: 0.65, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {playlistName}
          </div>
        </div>
        <InteractiveRow
          tabIndex={0} data-testid="folder-picker-root"
          onClick={() => void onSelectMove(null)}
          style={{ gap: 10, color: !currentFolderId ? "var(--deckify-accent, #1DB954)" : "#fff" }}
        >
          <FaFolderOpen size={12} />
          <span style={{ flex: 1 }}>{t("folderPicker.rootNoFolder")}</span>
          {!currentFolderId && <FaCheck size={11} color="var(--deckify-accent, #1DB954)" />}
        </InteractiveRow>
        {folders.map((folder) => (
          <FolderPickerItemRow key={folder.id} folder={folder} isCurrent={folder.id === currentFolderId} onSelect={handleSelectFolder} />
        ))}
        <FolderPickerCreateSection
          showNewInput={showNewInput} newFolderName={newFolderName} nameError={nameError}
          onOpen={() => { setShowNewInput(true); setNameError(null); }}
          onNameChange={(val) => { setNewFolderName(val); if (nameError) setNameError(null); }}
          onSubmit={handleCreateSubmit}
        />
        <InteractiveRow onClick={onClose} style={{ justifyContent: "center", marginTop: 4 }}>
          <span>{`${t("common.close")} (B)`}</span>
        </InteractiveRow>
        </Focusable>
      </div>
    </div>
  );
};
