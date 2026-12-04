import { afterEach, describe, expect, it } from "vitest";
import {
  PREVIEW_VIEW_ROLES,
  readSavedViewRole,
  resolveViewRoleAfterAuth,
} from "./viewRole";

/**
 * Stage 4-N regression coverage for workspace-view role restoration.
 *
 * Verified defect (Stage 4-M audit, F6): the pre-auth restore only accepts
 * technician/instructor/shooter and the role-lock effect skips developer
 * accounts, so a developer in the administrator workspace reloaded into
 * the instructor workspace and the saved "developer" preference was never
 * restored. A reload must restore the saved view (including the
 * administrator view) for a developer, while every non-developer account
 * stays locked to its authenticated role and unknown/failed auth states
 * force nothing.
 */

describe("resolveViewRoleAfterAuth", () => {
  it("restores a developer's saved administrator view after a reload", () => {
    expect(resolveViewRoleAfterAuth("developer", "developer")).toBe("developer");
  });

  it("restores a developer's saved preview workspace after a reload", () => {
    expect(resolveViewRoleAfterAuth("developer", "technician")).toBe("technician");
  });

  it("defaults a developer with no saved preference to the administrator workspace", () => {
    expect(resolveViewRoleAfterAuth("developer", null)).toBe("developer");
  });

  it("locks every non-developer account to its authenticated role, ignoring the saved preference", () => {
    for (const role of ["shooter", "instructor", "technician"] as const) {
      for (const saved of ["shooter", "instructor", "technician", "developer"] as const) {
        expect(resolveViewRoleAfterAuth(role, saved)).toBe(role);
      }
    }
  });

  it("leaves the view untouched while the account is unknown (loading, signed out, transient failure)", () => {
    expect(resolveViewRoleAfterAuth(null, "developer")).toBeNull();
    expect(resolveViewRoleAfterAuth(null, "technician")).toBeNull();
    expect(resolveViewRoleAfterAuth(null, null)).toBeNull();
  });
});

describe("readSavedViewRole", () => {
  afterEach(() => {
    window.localStorage.clear();
  });

  it("reads every valid view role, including developer", () => {
    for (const role of ["technician", "instructor", "shooter", "developer"] as const) {
      window.localStorage.setItem("taris_user_role", role);
      expect(readSavedViewRole()).toBe(role);
    }
  });

  it("returns null for a missing preference", () => {
    expect(readSavedViewRole()).toBeNull();
  });

  it("returns null for an invalid preference", () => {
    window.localStorage.setItem("taris_user_role", "administrator");
    expect(readSavedViewRole()).toBeNull();
  });
});

describe("PREVIEW_VIEW_ROLES", () => {
  it("keeps the documented unauthenticated kiosk preview to the three field workspaces", () => {
    expect([...PREVIEW_VIEW_ROLES]).toEqual(["technician", "instructor", "shooter"]);
  });
});
