export {
  RpcValidationError,
  invokeOk,
  invokeValidated,
  invokeValidatedWithSignal,
  isStrictValidationEnv,
  isValidationFailureEnvelope,
  setStrictValidationOverride,
  type RpcBackupScope,
  type RpcBackupSource,
  type RpcLayoutKeyDiff,
  type RpcProfileBackupPreviewResult,
  type RpcSafeModeCheck,
  type RpcSafeModeDiagnosticsResult,
  type RpcSafeModeStatusResult,
  type RpcValidationFailureEnvelope,
} from "./base";
export { audioRpc } from "./audio";
export { ecosystemRpc } from "./ecosystem";
export { libraryRpc } from "./library";
export { playbackRpc } from "./playback";
export { settingsRpc } from "./settings";

import { audioRpc } from "./audio";
import { ecosystemRpc } from "./ecosystem";
import { libraryRpc } from "./library";
import { playbackRpc } from "./playback";
import { settingsRpc } from "./settings";

export const rpcClient = {
  ...playbackRpc,
  ...libraryRpc,
  ...settingsRpc,
  ...audioRpc,
  ...ecosystemRpc,
};
