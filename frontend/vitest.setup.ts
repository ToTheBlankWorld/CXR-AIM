/**
 * Vitest setup — jsdom polyfills required by the Radix primitives.
 *
 * Radix menus open on `pointerdown` (jsdom exposes no PointerEvent by
 * default) and the popper layer measures with ResizeObserver /
 * IntersectionObserver (not implemented in jsdom). The stubs are inert
 * no-ops: they never influence assertions, they only let the real
 * components mount and respond to events under test.
 */

const g = globalThis as unknown as Record<string, unknown>;

if (typeof g.PointerEvent === "undefined") {
  class PointerEventPolyfill extends MouseEvent {
    readonly pointerId: number;
    readonly pointerType: string;
    readonly isPrimary: boolean;
    constructor(type: string, init?: PointerEventInit) {
      super(type, init);
      this.pointerId = init?.pointerId ?? 1;
      this.pointerType = init?.pointerType ?? "mouse";
      this.isPrimary = init?.isPrimary ?? true;
    }
  }
  g.PointerEvent = PointerEventPolyfill;
}

if (typeof g.ResizeObserver === "undefined") {
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  g.ResizeObserver = ResizeObserverStub;
}

if (typeof g.IntersectionObserver === "undefined") {
  class IntersectionObserverStub {
    readonly root: Element | null = null;
    readonly rootMargin: string = "";
    readonly thresholds: ReadonlyArray<number> = [];
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords(): IntersectionObserverEntry[] {
      return [];
    }
  }
  g.IntersectionObserver = IntersectionObserverStub;
}
