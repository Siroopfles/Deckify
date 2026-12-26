import { type FC } from "react";
import {
  SEEK_ACCUMULATION_WINDOW_MS,
  executeToggleLikeRequest,
  resolveTvModeActive,
  shouldAutoShowOnboarding,
} from "./modalDataHelpers";
import { ModalRootAny } from "./modalOverlays";
import {
  useModalAttachNav,
  useModalCoreRefs,
  useModalLyricsHandlers,
  useModalOfflineAndTravelHandlers,
  useModalOfflineSync,
  useModalOpenArtistAndShowHandlers,
  useModalOpenCollectionHandlers,
  useModalPlaybackCore,
  useModalTriggerWiring,
} from "./modalCoreHooks";
import { useModalNavRuntime } from "./modalChordHandlers";
import { useModalActionsRuntime, useModalDataRuntime, useModalLyricsTvRuntime } from "./modalDrilldowns";
import { renderDeckifyModalBundle, useModalCoreState } from "./modalTabRenderer";

// Backward-compatible re-exports
export {
  ModalRootAny,
  SEEK_ACCUMULATION_WINDOW_MS,
  executeToggleLikeRequest,
  resolveTvModeActive,
  shouldAutoShowOnboarding,
  useModalAttachNav,
  useModalCoreRefs,
  useModalLyricsHandlers,
  useModalOfflineAndTravelHandlers,
  useModalOfflineSync,
  useModalOpenArtistAndShowHandlers,
  useModalOpenCollectionHandlers,
  useModalPlaybackCore,
  useModalTriggerWiring,
};
export { DeckifyImage } from "../../shared/components/DeckifyImage";
export { InteractiveRow } from "../../shared/components/InteractiveRow";

export const DeckifyExpandedModal: FC<{ closeModal?: () => void }> = ({ closeModal }) => {
  const core = useModalCoreState();
  const data = useModalDataRuntime(core);
  const lyrTv = useModalLyricsTvRuntime(core, data);
  const act = useModalActionsRuntime(core, data);
  const navRt = useModalNavRuntime(core, data, lyrTv, act);
  return renderDeckifyModalBundle({ closeModal, core, data, lyrTv, act, navRt });
};
