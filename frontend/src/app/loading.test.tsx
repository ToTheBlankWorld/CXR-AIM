import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import Loading from "./loading";

afterEach(cleanup);

describe("app loading boundary", () => {
  it("renders the TARIS loading frame", () => {
    render(<Loading />);
    const main = screen.getByLabelText("Loading TARIS console");
    expect(main).toBeDefined();
    expect(main.getAttribute("aria-busy")).toBe("true");
    expect(screen.getByText("Loading…")).toBeDefined();
  });
});
