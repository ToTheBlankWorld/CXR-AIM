import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { BACKEND_URL } from "@/config";
import ManageTargetsModal from "./ManageTargetsModal";
import type { TargetDefinition } from "./targetTypes";

/**
 * Stage 3B regression coverage for the extracted Target Management Portal.
 *
 * This modal used to live inline in page.tsx; these tests pin the behaviour
 * that must not change with the extraction:
 *
 *  - closed state renders nothing (visibility still page-owned via `open`)
 *  - empty server list shows the empty notice
 *  - built-in definitions are protected, custom ones expose delete
 *  - the delete callback receives the target id (page owns the request)
 *  - thumbnails resolve against BACKEND_URL; missing previews show a placeholder
 *  - both close affordances (header X and the Close button) call onClose
 */

function makeTarget(
  overrides: Partial<TargetDefinition> & { id: string; name: string }
): TargetDefinition {
  return {
    width_mm: 580,
    height_mm: 885,
    bullseyes: [],
    bullet_compatibility: ["5.56"],
    decimal_scoring_supported: false,
    ...overrides,
  };
}

const BUILTIN = makeTarget({ id: "figure_eleven", name: "Figure Eleven" });
const CUSTOM = makeTarget({
  id: "custom-1",
  name: "Hostage Target",
  preview_url: "/static/previews/hostage.png",
});
const CUSTOM_NO_PREVIEW = makeTarget({ id: "custom-2", name: "Plain Target" });

describe("ManageTargetsModal (Stage 3B extraction)", () => {
  const onClose = vi.fn();
  const onDeleteTarget = vi.fn();

  beforeEach(() => {
    onClose.mockClear();
    onDeleteTarget.mockClear();
  });

  afterEach(cleanup);

  function renderModal(
    props: { open?: boolean; targetDefinitions?: TargetDefinition[] } = {}
  ) {
    render(
      <ManageTargetsModal
        open={props.open ?? true}
        targetDefinitions={props.targetDefinitions ?? []}
        onClose={onClose}
        onDeleteTarget={onDeleteTarget}
      />
    );
  }

  it("renders nothing while closed", () => {
    renderModal({ open: false });
    expect(screen.queryByText("Target Management Portal")).toBeNull();
    expect(screen.queryByText("Close")).toBeNull();
  });

  it("shows the empty notice when the server returns no definitions", () => {
    renderModal();
    expect(screen.getByText("No target definitions found on server.")).toBeTruthy();
  });

  it("protects built-in definitions and reports custom deletes with the target id", () => {
    renderModal({ targetDefinitions: [BUILTIN, CUSTOM] });

    expect(screen.getByText("Figure Eleven")).toBeTruthy();
    expect(screen.getByText("Hostage Target")).toBeTruthy();
    expect(screen.getByText("Built-in")).toBeTruthy();
    expect(screen.getByText("Protected")).toBeTruthy();

    const deleteButtons = screen.getAllByTitle("Delete this custom target definition");
    expect(deleteButtons.length).toBe(1);

    fireEvent.click(deleteButtons[0]);
    expect(onDeleteTarget).toHaveBeenCalledTimes(1);
    expect(onDeleteTarget).toHaveBeenCalledWith("custom-1");
  });

  it("resolves thumbnails against BACKEND_URL and shows a placeholder without preview", () => {
    renderModal({ targetDefinitions: [CUSTOM, CUSTOM_NO_PREVIEW] });

    const img = screen.getByAltText("Hostage Target");
    // The src is the shared BACKEND_URL config joined with the server-provided
    // preview path (this prefixing is what page.tsx did inline before).
    expect(img.getAttribute("src")).toBe(
      `${BACKEND_URL}/static/previews/hostage.png`
    );

    expect(screen.getByText("NO IMG")).toBeTruthy();
  });

  it("closes via the header X and via the Close button", () => {
    renderModal({ targetDefinitions: [BUILTIN] });

    // The header X is the first button in DOM order (icon-only, no text).
    const xButton = screen.getAllByRole("button")[0];
    fireEvent.click(xButton);
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText("Close"));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
