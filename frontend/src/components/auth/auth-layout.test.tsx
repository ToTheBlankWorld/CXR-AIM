import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { AuthLayout } from "./auth-layout";

/**
 * AuthLayout coverage: the shared frame of /login and /signup keeps the
 * official brand lockup and describes only shipped capabilities.
 */

describe("AuthLayout", () => {
  afterEach(cleanup);

  it("frames the form with the real brand, subtitle and shipped capabilities", () => {
    render(
      <AuthLayout>
        <div>form-body</div>
      </AuthLayout>
    );

    // The brand lockup renders twice: desktop panel and the mobile header.
    expect(screen.getAllByText("TARIS").length).toBeGreaterThanOrEqual(2);
    expect(
      screen.getAllByText("Target Alignment, Registration & Impact Scoring").length
    ).toBeGreaterThanOrEqual(2);

    expect(screen.getByText("form-body")).toBeTruthy();
    expect(screen.getByText("Precision scoring for live range operations.")).toBeTruthy();
    expect(screen.getByText("Target registration")).toBeTruthy();
    expect(screen.getByText("Shot detection")).toBeTruthy();
    expect(screen.getByText("Scoring & review")).toBeTruthy();
    expect(screen.getByText(/Authorized personnel only/)).toBeTruthy();
  });
});
