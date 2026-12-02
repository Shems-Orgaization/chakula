
"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { CheckCircle2, Loader2, Mail, X } from "lucide-react";

type Status = "idle" | "loading" | "success" | "error";

export function ExpiredConfirmationModal() {
  const [isOpen, setIsOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const currentUrl = new URL(window.location.href);

    const queryParams = currentUrl.searchParams;
    const hashParams = new URLSearchParams(
      currentUrl.hash.replace(/^#/, "")
    );

    const error =
      queryParams.get("error") ??
      hashParams.get("error");

    const errorCode =
      queryParams.get("error_code") ??
      hashParams.get("error_code");

    const errorDescription =
      queryParams.get("error_description") ??
      hashParams.get("error_description") ??
      "";

    const normalizedDescription = errorDescription.toLowerCase();

    const isExpiredConfirmationLink =
      error === "access_denied" &&
      (
        errorCode === "otp_expired" ||
        normalizedDescription.includes("expired") ||
        normalizedDescription.includes("invalid")
      );

    if (!isExpiredConfirmationLink) {
      return;
    }

    setIsOpen(true);

    // Remove the authentication error from the URL so it
    // doesn't reopen the modal after the user dismisses it.
    const authParams = [
      "error",
      "error_code",
      "error_description",
    ];

    authParams.forEach((param) => {
      currentUrl.searchParams.delete(param);
      hashParams.delete(param);
    });

    currentUrl.hash = hashParams.toString()
      ? `#${hashParams.toString()}`
      : "";

    window.history.replaceState(
      {},
      "",
      `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`
    );
  }, []);

  function closeModal() {
    if (status === "loading") return;

    setIsOpen(false);
    setMessage("");
    setStatus("idle");
  }

  async function handleResend() {
    const normalizedEmail = email.trim().toLowerCase();

    if (!normalizedEmail) {
      setStatus("error");
      setMessage("Please enter your email address.");
      return;
    }

    setStatus("loading");
    setMessage("");

    try {
      const supabase = createClient();

      const callbackUrl = new URL(
        "/auth/callback",
        window.location.origin
      );

      callbackUrl.searchParams.set(
        "next",
        "/login?confirmed=1"
      );

      const { error } = await supabase.auth.resend({
        type: "signup",
        email: normalizedEmail,
        options: {
          emailRedirectTo: callbackUrl.toString(),
        },
      });

      if (error) {
        setStatus("error");

        if (error.message.toLowerCase().includes("rate")) {
          setMessage(
            "You've requested confirmation emails too frequently. Please wait a little before trying again."
          );
        } else {
          setMessage(
            "We couldn't resend the confirmation email. Please check your email address and try again."
          );
        }

        return;
      }

      setStatus("success");
      setMessage(
        "If an account with this email address needs confirmation, a new confirmation link has been sent. Please check your inbox and spam folder."
      );
    } catch {
      setStatus("error");
      setMessage(
        "Something went wrong while sending the email. Please check your internet connection and try again."
      );
    }
  }

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      role="presentation"
      onClick={closeModal}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="expired-link-title"
        aria-describedby="expired-link-description"
        className="relative w-full max-w-md rounded-3xl border border-border bg-background p-6 shadow-2xl sm:p-8"
        onClick={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          onClick={closeModal}
          disabled={status === "loading"}
          aria-label="Close dialog"
          className="absolute right-4 top-4 flex size-9 items-center justify-center rounded-full text-muted-foreground transition hover:bg-secondary hover:text-foreground disabled:opacity-50"
        >
          <X className="size-4" />
        </button>

        <div className="flex size-14 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
          <Mail className="size-6" />
        </div>

        <h2
          id="expired-link-title"
          className="mt-5 text-2xl font-bold tracking-tight"
        >
          Confirmation link expired
        </h2>

        <p
          id="expired-link-description"
          className="mt-3 text-sm leading-6 text-muted-foreground"
        >
          This email confirmation link is invalid or has expired.
          Enter your email address below and we'll send you a
          new confirmation link.
        </p>

        {status === "success" ? (
          <div
            role="status"
            className="mt-6 rounded-2xl border border-primary/20 bg-primary/5 p-4"
          >
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-primary" />

              <p className="text-sm leading-6 text-foreground">
                {message}
              </p>
            </div>

            <button
              type="button"
              onClick={closeModal}
              className="mt-4 inline-flex h-11 w-full items-center justify-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground transition hover:opacity-90"
            >
              Got it
            </button>
          </div>
        ) : (
          <form
            className="mt-6 space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              void handleResend();
            }}
          >
            <div>
              <label
                htmlFor="confirmation-email"
                className="mb-2 block text-sm font-medium"
              >
                Email address
              </label>

              <input
                id="confirmation-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  if (status === "error") {
                    setStatus("idle");
                    setMessage("");
                  }
                }}
                placeholder="you@example.com"
                disabled={status === "loading"}
                className="h-12 w-full rounded-xl border border-input bg-background px-4 text-sm outline-none transition placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
              />
            </div>

            {status === "error" && message && (
              <p
                role="alert"
                className="rounded-xl bg-destructive/10 px-4 py-3 text-sm leading-5 text-destructive"
              >
                {message}
              </p>
            )}

            <button
              type="submit"
              disabled={status === "loading"}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {status === "loading" ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Sending confirmation email...
                </>
              ) : (
                "Resend confirmation email"
              )}
            </button>

            <button
              type="button"
              onClick={closeModal}
              disabled={status === "loading"}
              className="h-11 w-full rounded-full text-sm font-medium text-muted-foreground transition hover:bg-secondary hover:text-foreground disabled:opacity-50"
            >
              Close
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
