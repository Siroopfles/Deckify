import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, renderHook, act, screen } from "@testing-library/react";

vi.mock("@decky/api", () => ({
  callable: () => vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return {
    ...createDeckyUiMock(),
    GamepadButton: {
      DIR_UP: 9,
      DIR_DOWN: 10,
    },
  };
});

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (props: Record<string, unknown>) => (
    <div data-testid="deckify-image" data-src={String(props.src ?? "")} />
  ),
}));

vi.mock("../../shared/components/VirtualList", () => ({
  VirtualList: ({
    items,
    renderItem,
    getItemKey,
    emptyState,
    onGamepadDirection,
  }: {
    items: unknown[];
    renderItem: (item: unknown, idx: number, focused: boolean) => React.ReactNode;
    getItemKey?: (item: unknown, idx: number) => React.Key;
    emptyState?: React.ReactNode;
    onGamepadDirection?: React.DOMAttributes<HTMLDivElement>["onKeyDown"];
  }) => {
    if (!items || items.length === 0) return <>{emptyState ?? null}</>;
    return (
      <div
        data-testid="virtual-list-mock"
        flow-children="column"
        onKeyDown={onGamepadDirection}
      >
        {items.map((item, idx) => (
          <div key={getItemKey ? getItemKey(item, idx) : idx}>{renderItem(item, idx, false)}</div>
        ))}
      </div>
    );
  },
}));

import { QueueTab, escapeCssAttrValue } from "./QueueTab";
import { TrackRowItem } from "../../shared/components/TrackRowItem";
import { useGrabMoveOrder } from "../../shared/hooks/useGrabMoveOrder";
import { TrackItem } from "../../contracts/types";
import { setUiLanguage } from "../../i18n";

const mockQueue: TrackItem[] = [
  { id: "track1", name: "Song One", artist: "Artist A", uri: "spotify:track:track1", duration_ms: 180000, is_liked: false, artwork_url: "https://i.scdn.co/image/1" },
  { id: "track2", name: "Song Two", artist: "Artist B", uri: "spotify:track:track2", duration_ms: 210000, is_liked: true, artwork_url: "https://i.scdn.co/image/2" },
  { id: "track3", name: "Song Three", artist: "Artist C", uri: "spotify:track:track3", duration_ms: 240000, is_liked: false, artwork_url: "https://i.scdn.co/image/3" },
];

describe("QueueTab Component", () => {
  beforeEach(() => {
    setUiLanguage("en");
  });

  it("renders dedicated Now Playing card when currentlyPlaying is supplied (D-02)", () => {
    render(
      <QueueTab
        queueTracks={mockQueue}
        currentlyPlaying={{ id: "now1", name: "Active Hit", artist: "Lead Star", duration_ms: 205000, artwork_url: "https://i.scdn.co/image/now" }}
        isPlaying={true}
        handlePlayTrack={vi.fn()}
        handleToggleLike={vi.fn()}
      />,
    );

    const card = screen.getByTestId("now-playing-card");
    expect(card.textContent).toContain("Active Hit");
    expect(card.textContent).toContain("Lead Star");
    expect(card.textContent).toContain("NOW PLAYING");
    expect(card.textContent).toContain("3:25");
  });

  it("renders CURRENT TRACK badge when currentlyPlaying is paused", () => {
    render(
      <QueueTab
        queueTracks={mockQueue}
        currentlyPlaying={{ id: "now1", name: "Paused Track", artist: "Quiet Artist", duration_ms: 120000 }}
        isPlaying={false}
        handlePlayTrack={vi.fn()}
        handleToggleLike={vi.fn()}
      />,
    );
    expect(screen.getByTestId("now-playing-card").textContent).toContain("CURRENT TRACK");
  });

  it("renders friendly empty state message when queueTracks is empty (D-02)", () => {
    const { container } = render(
      <QueueTab queueTracks={[]} handlePlayTrack={vi.fn()} handleToggleLike={vi.fn()} />,
    );
    expect(container.textContent).toContain("Queue is empty. Add songs from your library or search.");
  });

  it("invokes handlePlayQueueTrack with clicked track and index when provided (D-01, D-03)", () => {
    const handlePlayQueueTrack = vi.fn();
    const handlePlayTrack = vi.fn();
    const { container } = render(
      <QueueTab
        queueTracks={mockQueue}
        handlePlayQueueTrack={handlePlayQueueTrack}
        handlePlayTrack={handlePlayTrack}
        handleToggleLike={vi.fn()}
      />,
    );

    const rows = container.querySelectorAll('[data-deckify-list-item="true"]');
    expect(rows).toHaveLength(3);
    fireEvent.focus(rows[1]);
    fireEvent.click(rows[1]);

    expect(handlePlayQueueTrack).toHaveBeenCalledTimes(1);
    expect(handlePlayQueueTrack).toHaveBeenCalledWith(mockQueue[1], 1);
    expect(handlePlayTrack).not.toHaveBeenCalled();
  });

  it("falls back to handlePlayTrack with sliced remaining URIs when handlePlayQueueTrack is not provided (D-01)", () => {
    const handlePlayTrack = vi.fn();
    const { container } = render(
      <QueueTab queueTracks={mockQueue} handlePlayTrack={handlePlayTrack} handleToggleLike={vi.fn()} />,
    );

    const rows = container.querySelectorAll('[data-deckify-list-item="true"]');
    fireEvent.click(rows[1]);

    expect(handlePlayTrack).toHaveBeenCalledWith(
      "spotify:track:track2",
      undefined,
      ["spotify:track:track2", "spotify:track:track3"],
      0,
    );
  });

  it("calls handleToggleLike on heart click and prevents event propagation (D-06)", () => {
    const handleToggleLike = vi.fn();
    const handlePlayQueueTrack = vi.fn();
    const { container } = render(
      <QueueTab
        queueTracks={mockQueue}
        handlePlayQueueTrack={handlePlayQueueTrack}
        handleToggleLike={handleToggleLike}
      />,
    );

    const rows = container.querySelectorAll('[data-deckify-list-item="true"]');
    const heart = rows[0].querySelector('span[style*="cursor: pointer"]') as HTMLElement;
    expect(heart).not.toBeNull();
    fireEvent.click(heart);
    expect(handleToggleLike).toHaveBeenCalledWith("track1");
    expect(handlePlayQueueTrack).not.toHaveBeenCalled();
  });

  it("renders 100+ upcoming tracks via VirtualList with no 40-item cap (D-01, D-03)", () => {
    const largeQueue: TrackItem[] = Array.from({ length: 120 }, (_, i) => ({
      id: `t_${i}`,
      name: `Track ${i}`,
      artist: `Artist ${i}`,
      uri: `spotify:track:${i}`,
      duration_ms: 180000,
      _rowKey: `q:test:${i}`,
    }));

    const { container } = render(
      <QueueTab queueTracks={largeQueue} handleToggleLike={vi.fn()} />,
    );
    expect(container.querySelectorAll('[data-deckify-list-item="true"]')).toHaveLength(120);
    expect(container.textContent).toContain("Next in Queue (120)");
  });

  it("assigns distinct data-row-key values for duplicate track URIs and renders inline reorder/remove controls", () => {
    const dupQueue: TrackItem[] = [
      { id: "d1", name: "Repeat Song", artist: "Artist", uri: "spotify:track:dup", duration_ms: 120000 },
      { id: "d1", name: "Repeat Song", artist: "Artist", uri: "spotify:track:dup", duration_ms: 120000 },
    ];
    const { container } = render(
      <QueueTab
        queueTracks={dupQueue}
        handleToggleLike={vi.fn()}
        onReorderQueueTrack={vi.fn()}
        onRemoveQueueTrack={vi.fn()}
      />,
    );

    const itemRows = container.querySelectorAll('[data-deckify-list-item="true"]');
    expect(itemRows).toHaveLength(2);
    expect(itemRows[0].getAttribute("data-row-key")).toBeTruthy();
    expect(itemRows[0].getAttribute("data-row-key")).not.toBe(itemRows[1].getAttribute("data-row-key"));
    expect(container.querySelectorAll('[aria-label="Reorder track"]')).toHaveLength(2);
    expect(container.querySelectorAll('[aria-label="Remove track"]')).toHaveLength(2);
  });

  it("invokes onRemoveQueueTrack for the specific row without triggering playback", () => {
    const onRemoveQueueTrack = vi.fn();
    const handlePlayQueueTrack = vi.fn();
    const { container } = render(
      <QueueTab
        queueTracks={mockQueue}
        handlePlayQueueTrack={handlePlayQueueTrack}
        handleToggleLike={vi.fn()}
        onRemoveQueueTrack={onRemoveQueueTrack}
      />,
    );

    const removeBtns = container.querySelectorAll('[aria-label="Remove track"]');
    expect(removeBtns).toHaveLength(3);
    fireEvent.click(removeBtns[1]);
    expect(onRemoveQueueTrack).toHaveBeenCalledWith(mockQueue[1], 1);
    expect(handlePlayQueueTrack).not.toHaveBeenCalled();
  });

  it("requires 2-tap Clear Queue confirmation before invoking onClearQueue", () => {
    const onClearQueue = vi.fn();
    const { container } = render(
      <QueueTab queueTracks={mockQueue} handleToggleLike={vi.fn()} onClearQueue={onClearQueue} />,
    );

    fireEvent.click(container.querySelector('[aria-label="Clear Queue"]') as HTMLElement);
    expect(onClearQueue).not.toHaveBeenCalled();

    const confirmBtn = container.querySelector('[aria-label="Confirm Clear Queue"]') as HTMLElement;
    const cancelBtn = container.querySelector('[aria-label="Cancel Clear Queue"]') as HTMLElement;
    expect(confirmBtn).not.toBeNull();
    expect(cancelBtn).not.toBeNull();
    expect(confirmBtn.style.color).toBe("rgb(255, 85, 85)");

    fireEvent.click(cancelBtn);
    expect(onClearQueue).not.toHaveBeenCalled();

    fireEvent.click(container.querySelector('[aria-label="Clear Queue"]') as HTMLElement);
    fireEvent.click(container.querySelector('[aria-label="Confirm Clear Queue"]') as HTMLElement);
    expect(onClearQueue).toHaveBeenCalledTimes(1);
  });

  it("gates TrackRowItem playback and nested buttons when hasActiveGrab is true", () => {
    const onPlayTrack = vi.fn();
    const onCommitGrab = vi.fn();
    const { container } = render(
      <TrackRowItem
        track={{ ...mockQueue[0], _rowKey: "pl:1:track1" }}
        index={0}
        onPlayTrack={onPlayTrack}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
        isGrabbed={false}
        hasActiveGrab={true}
        onCommitGrab={onCommitGrab}
        canReorder={true}
        canRemove={true}
        onGrabTrack={vi.fn()}
        onRemoveTrack={vi.fn()}
      />,
    );

    const outerRow = container.querySelector('[data-row-key="pl:1:track1"]') as HTMLElement;
    expect(outerRow).not.toBeNull();
    expect(container.querySelectorAll('[aria-label="Reorder track"]')).toHaveLength(0);
    expect(container.querySelectorAll('[aria-label="Remove track"]')).toHaveLength(0);
    fireEvent.click(outerRow);
    expect(onCommitGrab).toHaveBeenCalledTimes(1);
    expect(onPlayTrack).not.toHaveBeenCalled();
  });

  it("invokes onOpenActions from queue row and now-playing card", () => {
    const onOpenActions = vi.fn();
    const currentlyPlaying: TrackItem = { id: "now1", name: "Active Hit", artist: "Lead Star", uri: "spotify:track:now1", duration_ms: 205000 };
    const { container } = render(
      <QueueTab
        queueTracks={mockQueue}
        currentlyPlaying={currentlyPlaying}
        isPlaying={true}
        handleToggleLike={vi.fn()}
        onOpenActions={onOpenActions}
      />,
    );

    const cardBtn = screen.getByTestId("now-playing-card").querySelector('[aria-label="Track Options"]') as HTMLElement;
    fireEvent.click(cardBtn);
    expect(onOpenActions).toHaveBeenCalledWith(currentlyPlaying);

    const rows = container.querySelectorAll('[data-deckify-list-item="true"]');
    const rowBtn = rows[1].querySelector('span[aria-label="Track Options"]') as HTMLElement;
    fireEvent.click(rowBtn);
    expect(onOpenActions).toHaveBeenCalledWith(mockQueue[1]);
  });

  it("enters grab mode when Reorder track is clicked and commits on row click", async () => {
    const onGrabStateChange = vi.fn();
    const onReorderQueueTrack = vi.fn().mockResolvedValue(true);
    const { container } = render(
      <QueueTab
        queueTracks={mockQueue}
        handleToggleLike={vi.fn()}
        onReorderQueueTrack={onReorderQueueTrack}
        onGrabStateChange={onGrabStateChange}
      />,
    );

    const reorderBtns = container.querySelectorAll('[aria-label="Reorder track"]');
    expect(reorderBtns).toHaveLength(3);
    fireEvent.click(reorderBtns[0]);
    expect(onGrabStateChange).toHaveBeenLastCalledWith(true);
    expect(container.querySelectorAll('[aria-label="Reorder track"]')).toHaveLength(0);

    const rows = container.querySelectorAll('[data-deckify-list-item="true"]');
    await act(async () => {
      fireEvent.click(rows[0]);
    });
    expect(onGrabStateChange).toHaveBeenLastCalledWith(false);
  });
});

describe("useGrabMoveOrder hook", () => {
  it("enters grab mode, swaps items, and passes preGrabSnapshot on commitGrab", async () => {
    const keyedQueue: TrackItem[] = [
      { ...mockQueue[0], _rowKey: "q:1:track1", uid: "u1" },
      { ...mockQueue[1], _rowKey: "q:2:track2", uid: "u2" },
    ];
    const onCommit = vi.fn().mockResolvedValue(true);
    const setItems = vi.fn();

    const { result } = renderHook(() =>
      useGrabMoveOrder({ items: keyedQueue, setItems, onCommit }),
    );

    act(() => {
      result.current.enterGrabMode("q:2:track2");
    });
    expect(result.current.grabbedKey).toBe("q:2:track2");

    act(() => {
      result.current.moveGrabbed(-1);
    });
    expect(setItems).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.commitGrab();
    });
    expect(onCommit).toHaveBeenCalledTimes(1);
    const [fromIdx, toIdx, nextItems, preGrabSnapshot] = onCommit.mock.calls[0];
    expect(fromIdx).toBe(1);
    expect(toIdx).toBe(0);
    expect(nextItems.map((t: TrackItem) => t.uid)).toEqual(["u2", "u1"]);
    expect(preGrabSnapshot.map((t: TrackItem) => t.uid)).toEqual(["u1", "u2"]);
  });

  it("exits Grab/Move Mode cleanly when items no longer contains grabbedKey", () => {
    const replacementQueue: TrackItem[] = [
      { ...mockQueue[0], _rowKey: "q:9:other1" },
    ];
    const setItems = vi.fn();
    const { result } = renderHook(() =>
      useGrabMoveOrder({ items: replacementQueue, setItems }),
    );
    act(() => {
      result.current.enterGrabMode("q:missing:track");
    });
    let handled = true;
    act(() => {
      handled = result.current.handleGamepadDirection({
        detail: { button: 9 },
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
      });
    });
    expect(handled).toBe(false);
    expect(setItems).not.toHaveBeenCalled();
  });
});

describe("47-05 FE-FEAT-02 QueueTab CSS.escape selector", () => {
  it("escapes attribute-selector injection in row keys", () => {
    const evil = 'foo"] , body[x="';
    const escaped = escapeCssAttrValue(evil);
    expect(escaped).not.toContain('"]');
    expect(escaped).toContain('\\"');
  });

  it("uses CSS.escape when available", () => {
    const original = (globalThis as Record<string, unknown>).CSS;
    (globalThis as Record<string, unknown>).CSS = { escape: (v: string) => `escaped:${v}` };
    try {
      expect(escapeCssAttrValue("q:1")).toBe("escaped:q:1");
    } finally {
      if (original === undefined) delete (globalThis as Record<string, unknown>).CSS;
      else (globalThis as Record<string, unknown>).CSS = original;
    }
  });
});
