"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Eye, EyeOff, Loader2, UserPlus } from "lucide-react";

import { AuthLayout } from "@/components/auth/auth-layout";
import { FadeIn } from "@/components/motion/fade-in";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiErrorMessage, validatePassword, validateUsername } from "@/lib/apiError";
import { signup } from "@/lib/auth";
import { useStore } from "@/store/useStore";

/**
 * TARIS access request. Registration semantics are unchanged: the same
 * `POST /auth/signup` payload, the same requested-role set (shooter,
 * instructor, technician — the public signup roles), the same
 * approval-before-sign-in workflow. Client-side checks mirror the
 * backend `SignupRequest` rules exactly (they never replace the
 * server-side validation), and duplicate/refused requests surface the
 * backend's deliberately generic message — no account enumeration.
 */

const ROLES = [
  { value: "shooter", label: "Shooter" },
  { value: "instructor", label: "Instructor" },
  { value: "technician", label: "Technician" },
];

export default function SignupPage() {
  const router = useRouter();
  const user = useStore((s) => s.user);
  const [username, setUsername] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [requestedRole, setRequestedRole] = useState("shooter");
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ username?: string; password?: string }>({});
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (user) router.replace("/");
  }, [user, router]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setMessage("");
    setError("");

    // Mirror the backend SignupRequest rules before spending a request.
    const usernameError = validateUsername(username);
    const passwordError = validatePassword(password);
    if (usernameError || passwordError) {
      setFieldErrors({
        username: usernameError ?? undefined,
        password: passwordError ?? undefined,
      });
      return;
    }

    setFieldErrors({});
    submittingRef.current = true;
    setLoading(true);

    let result: { ok: boolean; error?: string };
    try {
      result = await signup({
        username,
        password,
        full_name: fullName || undefined,
        requested_role: requestedRole,
      });
    } catch {
      result = { ok: false, error: apiErrorMessage(0, null, "Signup failed.") };
    }

    submittingRef.current = false;
    setLoading(false);

    if (result.ok) {
      setMessage(
        "Account request submitted. A developer will approve your access before you can sign in."
      );
      setUsername("");
      setFullName("");
      setPassword("");
    } else {
      setError(result.error || "Signup failed.");
    }
  };

  const usernameDescribedBy = [fieldErrors.username ? "signup-username-error" : null, "signup-username-help"]
    .filter(Boolean)
    .join(" ");
  const passwordDescribedBy = [fieldErrors.password ? "signup-password-error" : null, "signup-password-help"]
    .filter(Boolean)
    .join(" ");

  return (
    <AuthLayout>
      <FadeIn>
        <Card className="p-6 sm:p-8">
          <div className="mb-6">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-primary">
              Access Request
            </p>
            <h2 className="mt-1.5 text-xl font-semibold text-text-primary">
              Request access
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-text-secondary">
              Submit an account request — an administrator approves access before the first
              sign-in.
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
                  const value = e.target.value;
                  setUsername(value);
                  if (fieldErrors.username) {
                    setFieldErrors((prev) => ({
                      ...prev,
                      username: validateUsername(value) ?? undefined,
                    }));
                  }
                }}
                aria-invalid={fieldErrors.username ? true : undefined}
                aria-describedby={usernameDescribedBy}
                required
              />
              {fieldErrors.username ? (
                <p id="signup-username-error" className="text-xs text-error-val">
                  {fieldErrors.username}
                </p>
              ) : (
                <p id="signup-username-help" className="text-xs text-text-disabled">
                  3–64 characters: letters, numbers, dot, dash and underscore.
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="fullName">Full name (optional)</Label>
              <Input
                id="fullName"
                name="fullName"
                autoComplete="name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="role">Requested role</Label>
              <select
                id="role"
                name="role"
                value={requestedRole}
                onChange={(e) => setRequestedRole(e.target.value)}
                className="flex h-9 w-full cursor-pointer rounded-md border border-border-custom bg-surface px-3 py-1 text-sm text-text-primary transition-colors disabled:cursor-not-allowed disabled:opacity-50"
              >
                {ROLES.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="password">Password</Label>
              <div className="relative">
                <Input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  className="pr-10"
                  value={password}
                  onChange={(e) => {
                    const value = e.target.value;
                    setPassword(value);
                    if (fieldErrors.password) {
                      setFieldErrors((prev) => ({
                        ...prev,
                        password: validatePassword(value) ?? undefined,
                      }));
                    }
                  }}
                  aria-invalid={fieldErrors.password ? true : undefined}
                  aria-describedby={passwordDescribedBy}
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
              {fieldErrors.password ? (
                <p id="signup-password-error" className="text-xs text-error-val">
                  {fieldErrors.password}
                </p>
              ) : (
                <p id="signup-password-help" className="text-xs text-text-disabled">
                  At least 8 characters, mixing letters and numbers.
                </p>
              )}
            </div>

            {message && (
              <Alert variant="success" id="signup-success">
                <AlertTitle>Request submitted</AlertTitle>
                <AlertDescription>{message}</AlertDescription>
              </Alert>
            )}
            {error && (
              <Alert variant="destructive" id="signup-error">
                <AlertTitle>Request failed</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}

            <Button type="submit" size="lg" className="w-full" disabled={loading}>
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Submitting…
                </>
              ) : (
                <>
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                  Submit request
                </>
              )}
            </Button>
          </form>

          <p className="mt-6 text-center text-xs text-text-disabled">
            Already have access?{" "}
            <Link href="/login" className="font-semibold text-primary hover:underline">
              Sign in
            </Link>
          </p>
        </Card>
      </FadeIn>
    </AuthLayout>
  );
}
