import { createExternalStore, createStoreHook } from "./storeFactory";

export type AuthStatus = "unknown" | "authenticated" | "unauthenticated" | "authorizing" | "error";

export interface AuthStoreState {
  status: AuthStatus;
  accountId: string | null;
  displayName: string | null;
  hasSpotifyCredentials: boolean;
  isPremium: boolean | null;
  error: string | null;
}

export const INITIAL_AUTH_STATE: AuthStoreState = {
  status: "unknown",
  accountId: null,
  displayName: null,
  hasSpotifyCredentials: false,
  isPremium: null,
  error: null,
};

export const authStore = createExternalStore<AuthStoreState>(INITIAL_AUTH_STATE);

export const useAuthStore = createStoreHook(authStore);

export function setAuthState(patch: Partial<AuthStoreState>): void {
  authStore.setState(patch);
}

export function markAuthenticated(accountId: string | null, displayName?: string | null, isPremium?: boolean | null): void {
  authStore.setState({
    status: "authenticated",
    accountId,
    displayName: displayName ?? null,
    hasSpotifyCredentials: true,
    isPremium: isPremium ?? null,
    error: null,
  });
}

export function markUnauthenticated(error: string | null = null): void {
  authStore.setState({
    status: error ? "error" : "unauthenticated",
    accountId: null,
    displayName: null,
    isPremium: null,
    error,
  });
}

export function resetAuthStoreForTest(): void {
  authStore.reset();
}
