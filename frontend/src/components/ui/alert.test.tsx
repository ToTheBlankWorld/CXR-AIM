import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { Alert, AlertDescription, AlertTitle } from "./alert";

afterEach(cleanup);

describe("Alert", () => {
  it("renders with the alert role and its content", () => {
    render(
      <Alert>
        <AlertTitle>Heads up</AlertTitle>
        <AlertDescription>Session remains active.</AlertDescription>
      </Alert>
    );
    expect(screen.getByRole("alert")).toBeDefined();
    expect(screen.getByText("Heads up")).toBeDefined();
    expect(screen.getByText("Session remains active.")).toBeDefined();
  });

  it("applies semantic token styling per variant", () => {
    render(<Alert variant="destructive">Failure</Alert>);
    expect(screen.getByRole("alert").className).toContain("border-error-val/40");
  });

  it("supports a status role for non-critical notices", () => {
    render(<Alert role="status">In progress</Alert>);
    expect(screen.getByRole("status")).toBeDefined();
  });
});
