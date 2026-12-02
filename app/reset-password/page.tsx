"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { MESSAGES, authErrorMessage } from "@/lib/messages";
import type { AuthChangeEvent } from "@supabase/supabase-js";
import { AuthShell, PasswordField, FormMessage, SubmitButton } from "@/components/auth-shell";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const supabase = createClient();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event: AuthChangeEvent) => {
      if (event === "PASSWORD_RECOVERY" || event === "SIGNED_IN") {
        setReady(true);
      }
    });

    // Also check current session in case the event already fired
    void supabase.auth.getSession().then((result: { data: { session: unknown } }) => {
      if (result.data.session) setReady(true);
    });

    return () => subscription.unsubscribe();
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setMessage("");

    if (password.length < 8) {
      return setError(MESSAGES.auth?.passwordTooShort ?? "Password must be at least 8 characters.");
    }
    if (password !== confirm) {
      return setError(MESSAGES.auth?.passwordMismatch ?? "Passwords do not match.");
    }

    setLoading(true);
    const { error } = await createClient().auth.updateUser({ password });
    setLoading(false);

    if (error) {
      return setError(authErrorMessage(error));
    }

    setMessage("Password updated. Taking you to your dashboard…");
    setTimeout(() => {
      router.replace("/dashboard");
    }, 900);
  }

  return (
    <AuthShell
      variant="login"
      headline="Choose a new password"
      text="Pick something strong and unique. You’ll be signed in right after."
    >
      <form onSubmit={submit} className="space-y-5">
        <div className="text-center">
          <p className="text-xs font-semibold uppercase tracking-wider text-accent">Account recovery</p>
          <h1 className="mt-2 font-serif text-3xl tracking-tight sm:text-4xl">Set a new password</h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Use at least 8 characters. A mix of letters, numbers and symbols is best.
          </p>
        </div>

        {ready ? (
          <>
            <PasswordField
              id="password"
              label="New password"
              value={password}
              onChange={setPassword}
              autoComplete="new-password"
              hint="Minimum 8 characters"
            />
            <PasswordField
              id="confirm"
              label="Confirm new password"
              value={confirm}
              onChange={setConfirm}
              autoComplete="new-password"
            />

            {error && <FormMessage kind="error">{error}</FormMessage>}
            {message && <FormMessage kind="success">{message}</FormMessage>}

            <SubmitButton loading={loading} loadingText="Updating…">
              Update password
            </SubmitButton>
          </>
        ) : (
          <FormMessage kind="info">
            Open the reset link from your email to continue. If the link has expired, request a new one.
          </FormMessage>
        )}

        <p className="text-center text-sm">
          <Link href="/login" className="font-semibold text-accent hover:underline">
            Back to sign in
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}