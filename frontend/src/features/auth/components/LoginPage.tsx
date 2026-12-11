import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithEmailAndPassword,
} from "firebase/auth";
import { useState, type SyntheticEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";
import { Button } from "@/shared/components/Button";
import { Card } from "@/shared/components/Card";
import { Icon } from "@/shared/components/Icon";
import { Notice } from "@/shared/components/Notice";
import { TextField } from "@/shared/components/TextField";
import { cn } from "@/shared/lib/cn";
import { auth } from "@/shared/lib/firebase";
import { getFormText } from "@/shared/lib/form";
import { usersApi } from "@/features/users/api";
import { getAuthErrorMessage } from "../authErrors";
import { useAuth } from "../hooks";

type Mode = "login" | "signup";

export function LoginPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = (location.state as { from?: string } | null)?.from ?? "/";
  const [mode, setMode] = useState<Mode>("login");
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  if (user && !isBusy) return <Navigate to={redirectTo} replace />;

  async function handleLogin(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = getFormText(form, "email");
    const password = getFormText(form, "password");
    if (!email || !password) return setError("Please enter both email and password.");
    setIsBusy(true);
    setError(null);
    try {
      await signInWithEmailAndPassword(auth, email, password);
      void navigate(redirectTo, { replace: true });
    } catch (signInError) {
      setError(getAuthErrorMessage(signInError));
    } finally {
      setIsBusy(false);
    }
  }

  async function handleSignup(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const fullName = getFormText(form, "full_name");
    const email = getFormText(form, "email");
    const password = getFormText(form, "password");
    const confirmation = getFormText(form, "confirmation");
    if (!fullName || !email || !password) return setError("Please fill in all fields.");
    if (password !== confirmation) return setError("Passwords do not match.");
    if (password.length < 6) return setError("Password should be at least 6 characters.");
    setIsBusy(true);
    setError(null);
    try {
      const credential = await createUserWithEmailAndPassword(auth, email, password);
      try {
        // Hearings let judges and advocates in by email, so it must be proved theirs.
        await sendEmailVerification(credential.user);
      } catch {
        // They can ask for it again from the hearing page.
      }
      try {
        await usersApi.updateProfile({ full_name: fullName });
      } catch {
        // The account exists; the profile can be saved later. Access may still be
        // pending if the email is not on the court's allowlist.
      }
      void navigate(redirectTo, { replace: true }); // e.g. back to a hearing's link
    } catch (signupError) {
      setError(getAuthErrorMessage(signupError));
    } finally {
      setIsBusy(false);
    }
  }

  const renderTab = (tabMode: Mode, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={mode === tabMode}
      onClick={() => {
        setMode(tabMode);
        setError(null);
      }}
      className={cn(
        "state-layer relative h-12 flex-1 text-title-small",
        "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
        "after:absolute after:inset-x-6 after:bottom-0 after:h-0.75 after:rounded-t-full",
        mode === tabMode ? "text-primary after:bg-primary" : "text-on-surface-variant",
      )}
    >
      {label}
    </button>
  );

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-4 py-10">
      <header className="flex flex-col items-center gap-2 text-center">
        <Icon name="balance" className="size-10 text-primary" />
        <h1 className="text-headline-small">Assistance to Judges/Lawyers</h1>
        <p className="text-body-medium text-on-surface-variant">Log in or create an account to continue.</p>
      </header>
      <Card variant="outlined" className="p-0">
        <div role="tablist" aria-label="Account" className="flex border-b border-outline-variant">
          {renderTab("login", "Log in")}
          {renderTab("signup", "Sign up")}
        </div>
        <div className="flex flex-col gap-4 p-6">
          {error ? <Notice tone="error" title={error} /> : null}
          {mode === "login" ? (
            <form className="flex flex-col gap-4" onSubmit={(event) => void handleLogin(event)} noValidate>
              <TextField label="Email" name="email" type="email" autoComplete="username" required />
              <TextField
                label="Password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
              <Button type="submit" isLoading={isBusy}>
                Log in
              </Button>
            </form>
          ) : (
            <form className="flex flex-col gap-4" onSubmit={(event) => void handleSignup(event)} noValidate>
              <TextField label="Full name" name="full_name" autoComplete="name" required />
              <TextField label="Email" name="email" type="email" autoComplete="username" required />
              <TextField
                label="Password"
                name="password"
                type="password"
                autoComplete="new-password"
                minLength={6}
                required
                supportingText="At least 6 characters."
              />
              <TextField
                label="Confirm password"
                name="confirmation"
                type="password"
                autoComplete="new-password"
                required
              />
              <Button type="submit" isLoading={isBusy}>
                Create account
              </Button>
            </form>
          )}
        </div>
      </Card>
    </main>
  );
}
