import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import CameraMappingList from "./CameraMappingList";

/**
 * Stage 4-A (A5): the stored lane→camera mapping list must show exactly
 * what the server returned, in exactly two honest states (stored mapping
 * vs not configured), and must never fabricate per-camera reachability.
 */

describe("CameraMappingList", () => {
  afterEach(cleanup);

  it("renders the real stored mappings with an unmapped-lane note", () => {
    render(<CameraMappingList mappings={{ 1: "rtsp://cam-a/stream", 3: "0" }} />);

    expect(screen.getByText("Lane 01")).toBeTruthy();
    expect(screen.getByText("rtsp://cam-a/stream")).toBeTruthy();
    expect(screen.getByText("Lane 03")).toBeTruthy();
    expect(screen.getByText("0")).toBeTruthy();

    const unmapped = screen.getByText(/No stored mapping \(not probed\):/);
    expect(unmapped.textContent).toContain("02");
    expect(unmapped.textContent).toContain("04");

    // Reachability is never claimed for a lane.
    expect(screen.queryByText(/online/i)).toBeNull();
    expect(screen.queryByText(/offline/i)).toBeNull();
  });

  it("shows an honest empty state when nothing is configured", () => {
    render(<CameraMappingList mappings={{}} />);
    expect(screen.getByText(/No lane → camera mappings stored yet/)).toBeTruthy();
    expect(screen.queryByText("Lane 01")).toBeNull();
  });

  it("shows the request-failure state instead of pretending nothing is configured", () => {
    render(<CameraMappingList mappings={{}} error />);
    expect(screen.getByText(/Could not load the stored mappings from the server/)).toBeTruthy();
    expect(screen.queryByText(/No lane → camera mappings stored yet/)).toBeNull();
  });
});
