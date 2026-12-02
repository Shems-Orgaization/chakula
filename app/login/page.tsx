"use client";

import { FormEvent, useEffect, useState, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { MESSAGES } from "@/lib/messages";
import { Loader2 } from "lucide-react";
import {
  AuthShell,
  FormMessage,
  GoogleButton,
  PasswordField,
  SubmitButton,
  TextField,
} from "@/components/auth-shell";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextRoute = searchParams.get("next") || "/dashboard";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const confirmed = searchParams.get("confirmed");
    const reason = searchParams.get("reason");
    const errorParam = searchParams.get("error");

    if (confirmed === "1") {
      setNotice("Email confirmed successfully. You can now sign in.");
    } else if (reason === "idle") {
      setNotice(MESSAGES.auth.signOutIdle);
    } else if (errorParam === "auth") {
      setNotice(MESSAGES.auth.linkExpired);
    } else if (reason === "expired") {
      setNotice(MESSAGES.auth.sessionExpired);
    }
  }, [searchParams]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setNotice("");
    setLoading(true);

    const { error } = await createClient().auth.signInWithPassword({
      email,
      password,
    });

    setLoading(false);

    if (error) {
      if (error.message.toLowerCase().includes("confirm")) {
        setError("Please confirm your email before signing in.");
      } else {
        setError(MESSAGES.auth.invalidCredentials);
      }
      return;
    }

    router.replace(nextRoute);
    router.refresh();
  }

  return (
    <>
      <h1 className="text-center font-serif text-4xl tracking-tight">Welcome back.</h1>
      <p className="mt-3 text-center text-sm leading-6 text-muted-foreground">
        Sign in to keep your meals, pantry, planner and preferences synced.
      </p>

      <form onSubmit={submit} className="mt-6 grid gap-4">
        {notice && (
          <FormMessage kind={notice.includes("confirmed") ? "success" : "info"}>
            {notice}
          </FormMessage>
        )}

        <GoogleButton label="Continue with Google" onError={() => setError(MESSAGES.network.generic)} />

        <div className="relative">
          <div className="absolute inset-0 flex items-center">
            <span className="w-full border-t border-border" />
          </div>
          <div className="relative flex justify-center text-xs uppercase">
            <span className="bg-background px-2 text-muted-foreground">Or continue with email</span>
          </div>
        </div>

        <TextField
          id="email"
          label="Email"
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          placeholder="you@example.com"
        />
        <div>
          <PasswordField
            id="password"
            label="Password"
            value={password}
            onChange={setPassword}
            autoComplete="current-password"
          />
          <div className="mt-2 text-right">
            <Link
              href="/forgot-password"
              className="rounded text-sm font-semibold text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              Forgot password?
            </Link>
          </div>
        </div>

        {error && <FormMessage kind="error">{error}</FormMessage>}

        <SubmitButton loading={loading} loadingText="Signing in…">
          Sign in
        </SubmitButton>
      </form>

      <p className="mt-6 text-center text-sm text-muted-foreground">
        Don&apos;t have an account?{" "}
        <Link
          href="/signup"
          className="rounded font-semibold text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          Create account
        </Link>
      </p>
    </>
  );
}

export default function LoginPage() {
  return (
    <AuthShell
      variant="login"
      headline="Welcome back to your kitchen."
      text="Sign in to pick up your meals, pantry and plans right where you left off."
    >
      <Suspense
        fallback={
          <div className="flex h-64 items-center justify-center">
            <Loader2 className="size-8 animate-spin text-accent" />
          </div>
        }
      >
        <LoginForm />
      </Suspense>
    </AuthShell>
  );
}