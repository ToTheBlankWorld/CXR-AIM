import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { AuthUser } from "@/store/useStore";
import { useStore } from "@/store/useStore";

import LoginPage from "./page";

/**
 * Sign-in regression coverage. These tests pin the real authentication
 * contract (same POST /auth/login call, same store update, same
 * redirect) and the failure-reporting rules:
 *
 * - 401 is a rejected credential, reported with the backend's
 *   non-sensitive message — never as an expired session;
 * - an unreachable backend is reported distinctly;
 * - the form cannot double-submit and reflects the true in-flight state.
 */

const { replaceMock } = vi.hoisted(() => ({ replaceMock: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock, push: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
}));

const INSTRUCTOR: AuthUser = {
  id: "u-1",
  username: "alice",
  role: "instructor",
  is_active: true,
  created_at: "2026-01-01T00:00:00Z",
};

const ok = (data: unknown) => ({ ok: true, status: 200, json: async () => data }) as Response;
const fail = (status: number, body: unknown) =>
  ({ ok: false, status, json: async () => body }) as Response;

function fillForm(username: string, password: string) {
  fireEvent.change(screen.getByLabelText("Username"), { target: { value: username } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: password } });
}

function submit() {
  fireEvent.click(screen.getByRole("button", { name: /^sign in$/i }));
}

describe("LoginPage", () => {
  beforeEach(() => {
    useStore.getState().reset();
    replaceMock.mockClear();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("posts the real credentials, stores the session user and redirects home", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      void input;
      void init;
      return ok({ user: INSTRUCTOR });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<LoginPage />);
    fillForm("alice", "AuditPass1");
    submit();

    await waitFor(() => expect(useStore.getState().user).toEqual(INSTRUCTOR));
    expect(useStore.getState().isAuthenticated).toBe(true);
    expect(replaceMock).toHaveBeenCalledWith("/");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain("/auth/login");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({ username: "alice", password: "AuditPass1" });
  });

  it("reports rejected credentials with the backend's non-sensitive message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => fail(401, { detail: "Invalid username or password" }))
    );

    render(<LoginPage />);
    fillForm("alice", "wrongpass1");
    submit();

    expect(await screen.findByText("Invalid username or password")).toBeTruthy();
    expect(useStore.getState().user).toBeNull();
    expect(replaceMock).not.toHaveBeenCalled();
    // The attempt finished: the button is usable again, not stuck pending.
    expect(
      (screen.getByRole("button", { name: /^sign in$/i }) as HTMLButtonElement).disabled
    ).toBe(false);
  });

  it("distinguishes an unreachable backend from rejected credentials", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      })
    );

    render(<LoginPage />);
    fillForm("alice", "AuditPass1");
    submit();

    expect(await screen.findByText("Could not reach the TARIS workstation.")).toBeTruthy();
    expect(screen.queryByText(/Invalid username or password/)).toBeNull();
    expect(useStore.getState().user).toBeNull();
  });

  it("flattens a 422 validation response into a readable sentence", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        fail(422, {
          detail: [
            {
              loc: ["body", "password"],
              msg: "String should have at least 8 characters",
              type: "string_too_short",
            },
          ],
        })
      )
    );

    render(<LoginPage />);
    fillForm("alice", "short");
    submit();

    expect(await screen.findByText("Password must be at least 8 characters.")).toBeTruthy();
  });

  it("sends exactly one request while the first submission is in flight", async () => {
    const pending: { resolve: ((response: Response) => void) | null } = { resolve: null };
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          pending.resolve = resolve;
        })
    );
    vi.stubGlobal("fetch", fetchMock);

    render(<LoginPage />);
    fillForm("alice", "AuditPass1");
    const button = screen.getByRole("button", { name: /^sign in$/i });
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(
      (screen.getByRole("button", { name: /signing in/i }) as HTMLButtonElement).disabled
    ).toBe(true);

    pending.resolve?.(ok({ user: INSTRUCTOR }));
    await waitFor(() => expect(useStore.getState().user).toEqual(INSTRUCTOR));
  });

  it("toggles password visibility without touching the value", () => {
    render(<LoginPage />);
    const input = screen.getByLabelText("Password") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "AuditPass1" } });
    expect(input.type).toBe("password");

    fireEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(input.type).toBe("text");
    expect(input.value).toBe("AuditPass1");

    fireEvent.click(screen.getByRole("button", { name: "Hide password" }));
    expect(input.type).toBe("password");
    expect(input.value).toBe("AuditPass1");
  });

  it("redirects an already-authenticated user away from the sign-in form", () => {
    useStore.getState().setAuth(INSTRUCTOR);
    render(<LoginPage />);
    expect(replaceMock).toHaveBeenCalledWith("/");
  });
});
