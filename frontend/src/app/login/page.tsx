"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Eye, EyeOff, Loader2, LogIn } from "lucide-react";

import { AuthLayout } from "@/components/auth/auth-layout";
import { FadeIn } from "@/components/motion/fade-in";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiErrorMessage } from "@/lib/apiError";
import { login } from "@/lib/auth";
import { useStore } from "@/store/useStore";

/**
 * TARIS sign-in. The authentication contract is unchanged: the same
 * `login()` call (`POST /auth/login`, cookie session), the same store
 * update (`setAuth`) and the same redirect home. This surface only
 * changes presentation and failure reporting:
 *
 * - credential rejection (401) maps to a non-sensitive message,
 * - transport failure (backend unreachable) is reported distinctly,
 * - a 422 validation error is flattened to a readable sentence,
 * - the submit button reflects the real in-flight request and cannot
 *   be double-pressed.
 */
export default function LoginPage() {
  const router = useRouter();
  const setAuth = useStore((s) => s.setAuth);
  const user = useStore((s) => s.user);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (user) router.replace("/");
  }, [user, router]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submittingRef.current) return;
    submittingRef.current = true;
    setError("");
    setLoading(true);

    let result: { user: Awaited<ReturnType<typeof login>>["user"]; error?: string };
    try {
      result = await login(username, password);
    } catch {
      result = { user: null, error: apiErrorMessage(0, null, "Sign-in failed.") };
    }

    if (result.user) {
      // Keep the pending state until the redirect lands so the form
      // cannot be re-submitted while navigation is in flight.
      setAuth(result.user);
      router.replace("/");
      return;
    }

    submittingRef.current = false;
    setLoading(false);
    setError(result.error || "Invalid username or password.");
  };

  return (
    <AuthLayout>
      <FadeIn>
        <Card className="p-6 sm:p-8">
          <div className="mb-6">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-primary">
              TARIS Workstation
            </p>
            <h2 className="mt-1.5 text-xl font-semibold text-text-primary">Sign in</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-text-secondary">
              Use your TARIS account to open the scoring console.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="username">Username</Label>
              <Input
                id="username"
                name="username"
                autoComplete="username"
                autoFocus
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  if (error) setError("");
                }}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? "login-error" : undefined}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="password">Password</Label>
              <div className="relative">
                <Input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  className="pr-10"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError("");
                  }}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? "login-error" : undefined}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  className="absolute right-1 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-text-disabled transition-colors hover:text-text-primary cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            {error && (
              <Alert variant="destructive" id="login-error">
                <AlertTitle>Sign-in failed</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}

            <Button type="submit" size="lg" className="w-full" disabled={loading}>
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Signing in…
                </>
              ) : (
                <>
                  <LogIn className="h-4 w-4" aria-hidden="true" />
                  Sign in
                </>
              )}
            </Button>
          </form>

          <p className="mt-6 text-center text-xs text-text-disabled">
            Need an account?{" "}
            <Link href="/signup" className="font-semibold text-primary hover:underline">
              Request access
            </Link>
          </p>
        </Card>
      </FadeIn>
    </AuthLayout>
  );
}
