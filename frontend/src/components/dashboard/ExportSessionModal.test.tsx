import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { ExportSessionModal } from "./ExportSessionModal";

/**
 * Stage 4-M regression coverage for the session export dialog.
 *
 * The dialog used to catch a failed export request and then fabricate a
 * client-side CSV/JSON from lane/score/timestamp placeholders, download it,
 * close the modal, and report success — a dishonest artifact that looked
 * like a real server report. Failures must now surface as a visible error
 * with nothing downloaded and the modal kept open; successes must download
 * exactly the server payload.
 */

const ACTIVE_SESSION = { id: "sess-42", name: "Alpha Session" };

function jsonResponse(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

function blobResponse(blob: Blob, status = 200) {
  return { ok: status >= 200 && status < 300, status, blob: async () => blob };
}

describe("ExportSessionModal honest export", () => {
  let createObjectURL: ReturnType<typeof vi.fn>;
  let anchorClick: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    createObjectURL = vi.fn(() => "blob:mock-url");
    // jsdom does not implement URL.createObjectURL.
    Object.defineProperty(URL, "createObjectURL", {
      value: createObjectURL,
      writable: true,
      configurable: true,
    });
    // The download anchor is clicked programmatically; keep jsdom quiet.
    anchorClick = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    delete (URL as unknown as Record<string, unknown>).createObjectURL;
  });

  function renderModal(onClose = vi.fn()) {
    render(
      <ExportSessionModal
        isOpen={true}
        onClose={onClose}
        activeSession={ACTIVE_SESSION}
        activeUnitShooters={[]}
        shots={[]}
      />
    );
    return onClose;
  }

  it("surfaces a rejected export as a visible error, downloads nothing, and keeps the modal open", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ detail: "boom" }, 500)));

    const onClose = renderModal();
    fireEvent.click(screen.getByRole("button", { name: /Download Export/ }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(
      "The workstation rejected the export (HTTP 500). Nothing was downloaded."
    );

    // The old behavior fabricated a file, downloaded it, and closed.
    expect(anchorClick).not.toHaveBeenCalled();
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText("Export Session Analytics")).toBeTruthy();
  });

  it("surfaces an unreachable workstation as a visible error with nothing downloaded", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      })
    );

    const onClose = renderModal();
    fireEvent.click(screen.getByRole("button", { name: /Download Export/ }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(
      "Could not reach the TARIS workstation. Nothing was downloaded."
    );

    expect(anchorClick).not.toHaveBeenCalled();
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("downloads exactly the server CSV payload on success", async () => {
    const serverBlob = new Blob(["shot,x,y\n1,10,20\n"], { type: "text/csv" });
    vi.stubGlobal("fetch", vi.fn(async () => blobResponse(serverBlob)));

    const onClose = renderModal();
    fireEvent.click(screen.getByRole("button", { name: /Download Export/ }));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));

    // Same bytes object identity: the dialog passes the server blob through
    // instead of rebuilding a client-side approximation.
    expect(createObjectURL).toHaveBeenCalledWith(serverBlob);
    expect(anchorClick).toHaveBeenCalledTimes(1);
    const anchor = anchorClick.mock.instances[0] as HTMLAnchorElement;
    expect(anchor.download).toBe("Session_Alpha_Session_Official_Report.csv");
  });

  it("downloads the real telemetry JSON payload on success", async () => {
    const payload = { session: "Alpha Session", shots: [{ id: "s1", x: 10 }] };
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("export-telemetry") && url.includes("format=json")) {
        return jsonResponse(payload);
      }
      return jsonResponse({ detail: "wrong endpoint" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    const onClose = renderModal();
    fireEvent.click(screen.getByText("Full Session Data Payload (.JSON)"));
    fireEvent.click(screen.getByRole("button", { name: /Download Export/ }));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/api/v1/sessions/sess-42/export-telemetry?format=json"),
      { credentials: "include" }
    );
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const blob = createObjectURL.mock.calls[0][0] as Blob;
    expect(blob.type).toBe("application/json");
    expect(await blob.text()).toBe(JSON.stringify(payload, null, 2));
  });
});
