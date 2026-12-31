import { describe, expect, it } from "vitest";
import { tooltipPosition } from "./tour-position";

const phone = { top: 0, left: 0, width: 360, height: 740 };
const desktop = { top: 0, left: 0, width: 1280, height: 800 };
const target = { top: 300, left: 20, width: 200, height: 24 };

describe("tooltipPosition", () => {
  it("uses the side the step asks for when it fits", () => {
    expect(tooltipPosition(target, desktop, "right").left).toBe(236);
  });

  it("goes below on a phone, where nothing fits to the right", () => {
    expect(tooltipPosition(target, phone, "right")).toEqual({ top: 340, left: 16 });
  });

  it("goes above when the target is at the bottom of the screen", () => {
    expect(tooltipPosition({ ...target, top: 700 }, phone, "right").top).toBe(484);
  });

  it("stays next to the target when the page is scrolled", () => {
    const scrolled = { ...phone, top: 1000 };
    expect(tooltipPosition({ ...target, top: 1300 }, scrolled, "right").top).toBe(1340);
  });

  it("stays on screen when no side has room", () => {
    const tall = { top: 0, left: 0, width: 360, height: 740 };
    expect(tooltipPosition(tall, phone, "top")).toEqual({ top: 16, left: 30 });
  });
});
