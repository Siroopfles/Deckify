import { dispatchNotification } from "./notifications";
import { rpcClient } from "./rpcClient";

export const handleOfflineOutboxReady = (payload: unknown): void => {
  if (!payload || typeof payload !== "object") return;
  const ev = payload as { pending_count?: unknown };
  const pendingCount =
    typeof ev.pending_count === "number" && Number.isFinite(ev.pending_count)
      ? Math.max(0, Math.floor(ev.pending_count))
      : 0;
  if (pendingCount <= 0) return;

  const promptText = `${pendingCount} offline changes ready to sync?`;
  const triggerSync = () => {
    void rpcClient.replayOfflineMutations().catch(() => {});
  };

  // FE-CORE-19 (D-13): route strictly through ONE channel (never both banner and toast)
  dispatchNotification({
    type: "offline_sync",
    key: "offline_sync_prompt",
    title: "Deckify",
    text: promptText,
    secondaryText: "Sync",
    tone: "accent",
    priority: "normal",
    replace: true,
    duration: 5000,
    onClick: triggerSync,
    action: {
      label: "Sync",
      onAction: triggerSync,
    },
  });
};
