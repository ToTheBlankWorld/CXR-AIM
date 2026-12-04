import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { ImportCsvModal } from "./ImportCsvModal";

/**
 * Stage 4-M regression coverage for the CSV import preview.
 *
 * The preview used to fabricate missing values: a file without a unit got a
 * made-up "Delta-3", and an empty file claimed "1 assigned" shooter. The
 * preview must now present only what the file actually contains — a missing
 * unit is "Not specified" and counts stay at their real (possibly zero)
 * values.
 */

function renderAndSelect(content: string, name = "session_export.csv") {
  const onImportSuccess = vi.fn();
  const onClose = vi.fn();
  render(
    <ImportCsvModal isOpen={true} onClose={onClose} onImportSuccess={onImportSuccess} />
  );
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, {
    target: { files: [new File([content], name, { type: "text/csv" })] },
  });
  return { onImportSuccess, onClose };
}

describe("ImportCsvModal honest preview", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("never invents a unit or shooter count for a file that carries none", async () => {
    renderAndSelect("#SESSION_NAME: Empty Session\na,b,c\n");

    expect(await screen.findByText("Empty Session")).toBeTruthy();
    expect(screen.getByText("CSV File Parsed Successfully")).toBeTruthy();

    // Honest placeholders for the absent data…
    expect(screen.getByText("Not specified")).toBeTruthy();
    expect(screen.getByText("0 assigned")).toBeTruthy();
    expect(screen.getByText("0 shots")).toBeTruthy();

    // …and the old fabrications are gone for good.
    const body = document.body.textContent || "";
    expect(body).not.toContain("Delta-3");
    expect(body).not.toContain("1 assigned");
  });

  it("shows the real unit and real shooter count from the file", async () => {
    renderAndSelect(
      ["#SESSION_NAME: Echo Session", "#UNIT_NUMBER: Echo-9", "name,weapon,score", "Pvt X,INSAS,5"].join(
        "\n"
      )
    );

    expect(await screen.findByText("Echo Session")).toBeTruthy();
    expect(screen.getByText("Echo-9")).toBeTruthy();
    expect(screen.getByText("1 assigned")).toBeTruthy();
    expect(screen.getByText("1 shots")).toBeTruthy();
    expect(screen.queryByText("Not specified")).toBeNull();
    expect(document.body.textContent).not.toContain("Delta-3");
  });

  it("derives the unit from a real unit column when metadata is absent", async () => {
    renderAndSelect(
      ["#SESSION_NAME: Column Session", "unit,name,score", "Echo-9,Pvt X,5"].join("\n")
    );

    expect(await screen.findByText("Column Session")).toBeTruthy();
    // The unit is read from the row, not fabricated.
    expect(screen.getByText("Echo-9")).toBeTruthy();
    expect(screen.queryByText("Not specified")).toBeNull();
  });
});
