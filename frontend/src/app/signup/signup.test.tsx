import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { useStore } from "@/store/useStore";

import SignupPage from "./page";

/**
 * Access-request regression coverage. The registration semantics are
 * unchanged — same POST /auth/signup payload, same requested roles, same
 * approval-before-sign-in workflow — and the client checks mirror the
 * backend SignupRequest rules exactly (never replacing them).
 */

const { replaceMock } = vi.hoisted(() => ({ replaceMock: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock, push: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
}));

const ok = (data: unknown) => ({ ok: true, status: 201, json: async () => data }) as Response;
const fail = (status: number, body: unknown) =>
  ({ ok: false, status, json: async () => body }) as Response;

function fill(username: string, password: string) {
  fireEvent.change(screen.getByLabelText("Username"), { target: { value: username } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: password } });
}

function submit() {
  fireEvent.click(screen.getByRole("button", { name: /submit request/i }));
}

describe("SignupPage", () => {
  beforeEach(() => {
    useStore.getState().reset();
    replaceMock.mockClear();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("blocks structurally invalid requests before they reach the backend", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    render(<SignupPage />);
    fill("ab", "short");
    submit();

    expect(screen.getByText("Username must be at least 3 characters.")).toBeTruthy();
    expect(screen.getByText("Password must be at least 8 characters.")).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("submits the real payload, confirms the approval workflow and clears the form", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      void input;
      void init;
      return ok({ id: "req-1", status: "pending" });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<SignupPage />);
    fireEvent.change(screen.getByLabelText("Username"), { target: { value: "new_shooter" } });
    fireEvent.change(screen.getByLabelText("Full name (optional)"), {
      target: { value: "New Shooter" },
    });
    fireEvent.change(screen.getByLabelText("Requested role"), { target: { value: "technician" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "AuditPass1" } });
    submit();

    expect(await screen.findByText(/Account request submitted/i)).toBeTruthy();
    expect(await screen.findByText(/developer will approve/i)).toBeTruthy();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain("/auth/signup");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({
      username: "new_shooter",
      password: "AuditPass1",
      full_name: "New Shooter",
      requested_role: "technician",
    });

    // The form is cleared and ready for the next request.
    expect((screen.getByLabelText("Username") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Full name (optional)") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Password") as HTMLInputElement).value).toBe("");
  });

  it("surfaces the backend's deliberately generic refusal without enumeration", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => fail(409, { detail: "Account request could not be processed" }))
    );

    render(<SignupPage />);
    fill("new_shooter", "AuditPass1");
    submit();

    expect(await screen.findByText("Account request could not be processed")).toBeTruthy();
    expect(screen.queryByText(/already exists|already registered|already taken/i)).toBeNull();
  });

  it("maps a server-side validation rejection to a readable sentence", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        fail(422, {
          detail: [
            {
              loc: ["body", "username"],
              msg: "Value error, Username may only contain letters, numbers, dot, dash and underscore.",
              type: "value_error",
            },
          ],
        })
      )
    );

    render(<SignupPage />);
    fill("valid_name", "AuditPass1");
    submit();

    expect(
      await screen.findByText(
        "Username may only contain letters, numbers, dot, dash and underscore."
      )
    ).toBeTruthy();
  });

  it("reports an unreachable backend distinctly and re-enables the form", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      })
    );

    render(<SignupPage />);
    fill("new_shooter", "AuditPass1");
    submit();

    expect(await screen.findByText("Could not reach the TARIS workstation.")).toBeTruthy();
    await waitFor(() =>
      expect(
        (screen.getByRole("button", { name: /submit request/i }) as HTMLButtonElement).disabled
      ).toBe(false)
    );
  });
});
