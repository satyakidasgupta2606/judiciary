/**
 * Firebase ID tokens for API calls. The SDK caches and refreshes tokens itself;
 * after a 401 there is ONE forced refresh, shared by all concurrent requests (§3.8).
 */
import { signOut } from "firebase/auth";
import { auth } from "./firebase";

let refreshInFlight: Promise<string | null> | null = null;

export async function getToken(): Promise<string | null> {
  return (await auth.currentUser?.getIdToken()) ?? null;
}

export function refreshTokenOnce(): Promise<string | null> {
  refreshInFlight ??= (async () => {
    try {
      return (await auth.currentUser?.getIdToken(true)) ?? null;
    } catch {
      return null;
    } finally {
      setTimeout(() => (refreshInFlight = null), 0);
    }
  })();
  return refreshInFlight;
}

export function hasSignedInUser(): boolean {
  return auth.currentUser !== null;
}

let handleSignedOut: () => void = () => undefined;

/** Registered by the auth provider: clear cached data; the route guard then shows /login. */
export function setSignedOutHandler(handler: () => void) {
  handleSignedOut = handler;
}

export async function signOutAfterAuthFailure() {
  await signOut(auth);
  handleSignedOut();
}
