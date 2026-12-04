import { describe, expect, it, beforeEach } from "vitest";
import {
  applyThemeClass,
  readThemePref,
  resolveIsLight,
} from "./theme";

describe("TARIS theme preference", () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove("light");
    document.body.classList.remove("light");
  });

  it("defaults to system when nothing is stored", () => {
    expect(readThemePref()).toBe("system");
  });

  it("reads stored dark/light/system prefs, ignores junk", () => {
    localStorage.setItem("taris-theme", "light");
    expect(readThemePref()).toBe("light");
    localStorage.setItem("taris-theme", "dark");
    expect(readThemePref()).toBe("dark");
    localStorage.setItem("taris-theme", "system");
    expect(readThemePref()).toBe("system");
    localStorage.setItem("taris-theme", "amoled");
    expect(readThemePref()).toBe("system");
  });

  it("resolves explicit prefs without consulting the OS", () => {
    expect(resolveIsLight("light")).toBe(true);
    expect(resolveIsLight("dark")).toBe(false);
  });

  it("applies the light class for light, removes it for dark", () => {
    const cleanupLight = applyThemeClass("light");
    expect(document.documentElement.classList.contains("light")).toBe(true);
    expect(document.body.classList.contains("light")).toBe(true);
    cleanupLight();

    const cleanupDark = applyThemeClass("dark");
    expect(document.documentElement.classList.contains("light")).toBe(false);
    expect(document.body.classList.contains("light")).toBe(false);
    cleanupDark();
  });
});
