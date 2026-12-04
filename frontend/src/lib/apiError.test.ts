import { describe, expect, it } from "vitest";
import {
  apiErrorMessage,
  loginFailureMessage,
  validatePassword,
  validateRole,
  validateUsername,
} from "./apiError";

describe("client-side credential validation (mirrors backend UserCreateRequest)", () => {
  it("accepts valid usernames", () => {
    expect(validateUsername("shooter_01")).toBeNull();
    expect(validateUsername("a.b-c_d")).toBeNull();
  });

  it("rejects blank/short/long/bad-charset usernames with specifics", () => {
    expect(validateUsername("")).toMatch(/required/);
    expect(validateUsername("ab")).toMatch(/at least 3/);
    expect(validateUsername("x".repeat(65))).toMatch(/at most 64/);
    expect(validateUsername("has space")).toMatch(/may only contain/);
  });

  it("accepts a mixed password, rejects weak ones with specifics", () => {
    expect(validatePassword("AuditPass1")).toBeNull();
    expect(validatePassword("")).toMatch(/required/);
    expect(validatePassword("Ab1")).toMatch(/at least 8/);
    expect(validatePassword("password")).toMatch(/mix letters and numbers/);
    expect(validatePassword("12345678")).toMatch(/mix letters and numbers/);
  });

  it("accepts backend roles, rejects anything else", () => {
    for (const role of ["shooter", "instructor", "technician", "developer"]) {
      expect(validateRole(role)).toBeNull();
    }
    expect(validateRole("Shooter")).toBe("Invalid role.");
    expect(validateRole("")).toBe("Role is required.");
  });
});

describe("apiErrorMessage (safe server-error rendering)", () => {
  it("passes through string details, uses fallbacks otherwise", () => {
    expect(apiErrorMessage(409, { detail: "Username already registered" }, "Create failed")).toBe(
      "Username already registered"
    );
    expect(apiErrorMessage(404, null, "Delete failed")).toBe("Delete failed");
  });

  it("flattens Pydantic 422 arrays into friendly sentences", () => {
    const data = {
      detail: [
        { loc: ["body", "password"], msg: "String should have at least 8 characters", type: "string_too_short" },
      ],
    };
    expect(apiErrorMessage(422, data, "Create failed")).toBe(
      "Password must be at least 8 characters."
    );
    const role = {
      detail: [
        { loc: ["body", "role"], msg: "String should match pattern", type: "string_pattern_mismatch" },
      ],
    };
    expect(apiErrorMessage(422, role, "Create failed")).toBe("Invalid role.");
  });

  it("maps network/auth/rate/server statuses without leaking bodies", () => {
    expect(apiErrorMessage(0, null, "Create failed")).toMatch(/Could not reach/);
    expect(apiErrorMessage(401, null, "Create failed")).toMatch(/Session expired/);
    expect(apiErrorMessage(429, null, "Create failed")).toMatch(/Too many requests/);
    expect(apiErrorMessage(500, { detail: "SELECT * FROM users -- boom" }, "X")).toMatch(
      /workstation encountered an error/
    );
  });

  it("never renders objects, arrays or internals", () => {
    expect(apiErrorMessage(400, { detail: { sql: "x" } }, "Update failed")).toBe("Update failed");
    expect(apiErrorMessage(422, { detail: [] }, "Create failed")).toBe(
      "Invalid request — check the form and try again."
    );
  });
});

describe("loginFailureMessage (failed sign-in attempts)", () => {
  it("maps 401 to the backend's non-sensitive credential-rejection message", () => {
    expect(loginFailureMessage(401, { detail: "Invalid username or password" })).toBe(
      "Invalid username or password"
    );
    expect(loginFailureMessage(401, null)).toBe("Invalid username or password.");
  });

  it("never reports a rejected sign-in as an expired session", () => {
    const message = loginFailureMessage(401, { detail: "Invalid username or password" });
    expect(message).not.toMatch(/Session expired/);
  });

  it("keeps transport/rate-limit/server handling identical to apiErrorMessage", () => {
    expect(loginFailureMessage(0, null)).toMatch(/Could not reach the TARIS workstation/);
    expect(loginFailureMessage(429, null)).toMatch(/Too many requests/);
    expect(loginFailureMessage(500, null)).toMatch(/workstation encountered an error/);
    expect(loginFailureMessage(403, { detail: "Account pending approval" })).toBe(
      "Account pending approval"
    );
  });
});
