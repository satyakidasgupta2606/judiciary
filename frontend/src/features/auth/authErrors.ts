const MESSAGES: Record<string, string> = {
  "auth/email-already-in-use": "An account with this email already exists.",
  "auth/invalid-credential": "Invalid email or password.",
  "auth/invalid-login-credentials": "Invalid email or password.",
  "auth/wrong-password": "Invalid email or password.",
  "auth/user-not-found": "Invalid email or password.",
  "auth/invalid-email": "Enter a valid email address.",
  "auth/weak-password": "Password should be at least 6 characters.",
  "auth/too-many-requests": "Too many attempts. Please try again later.",
  "auth/network-request-failed": "Could not reach the sign-in service. Check your connection.",
  // Project set-up problems (Firebase console), not the user's fault.
  "auth/operation-not-allowed":
    "Email/Password sign-in is not enabled for this Firebase project (Authentication → Sign-in method).",
  "auth/configuration-not-found":
    "Firebase Authentication is not set up for this project (Authentication → Get started, then enable Email/Password).",
  "auth/invalid-api-key": "The Firebase API key in frontend/.env is wrong for this project.",
  "auth/admin-restricted-operation":
    "New accounts can't be created here (Firebase: Authentication → Settings → User actions). Ask an administrator.",
  "auth/password-does-not-meet-requirements": "The password does not meet this project's password policy.",
  "auth/api-key-not-valid.-please-pass-a-valid-api-key.":
    "The Firebase API key in frontend/.env is wrong for this project.",
};

export function getAuthErrorMessage(error: unknown): string {
  const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
  // Unknown codes are shown, so set-up problems can be diagnosed without DevTools.
  return (
    MESSAGES[code] ??
    (code ? `Sign-in failed (${code.replace("auth/", "")}).` : "Sign-in failed. Please try again.")
  );
}
