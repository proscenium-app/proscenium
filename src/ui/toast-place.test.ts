// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A toast stands clear of a sheet's buttons and of an alert
 * (docs/engineering/design-system.md#UI-66): just above what it would cover,
 * at the top of the window when there is no room above, and where it is when
 * it covers nothing.
 */
import { describe, expect, it } from "bun:test";
import { TOAST_GAP, clearOf, type Box } from "./toast-place";

const box = (left: number, top: number, right: number, bottom: number): Box => ({
  left,
  top,
  right,
  bottom,
});

// The window the smoke run uses, a toast in its corner (right 24, bottom 42),
// and the format designer's footer under it, as the audit found them.
const H = 800;
const toast = box(976, 718, 1256, 758);
const designerFoot = box(16, 727, 1264, 796);

describe("a toast beside a sheet", () => {
  it("stays where it is when it covers nothing", () => {
    expect(clearOf(toast, [], H)).toBeNull();
    // A small sheet's footer, in the middle of the window.
    expect(clearOf(toast, [box(440, 300, 840, 352)], H)).toBeNull();
  });

  it("stands just above a footer it would cover", () => {
    const place = clearOf(toast, [designerFoot], H);
    expect(place).toEqual({ bottom: H - (designerFoot.top - TOAST_GAP) });
  });

  it("clears an alert above the footer too", () => {
    const alert = box(900, 600, 1270, 720);
    const place = clearOf(toast, [designerFoot, alert], H);
    expect(place).toEqual({ bottom: H - (alert.top - TOAST_GAP) });
  });

  it("reads a box whose edges are getters, as a DOMRect's are", () => {
    class Rect {
      constructor(private readonly b: Box) {}
      get left() {
        return this.b.left;
      }
      get top() {
        return this.b.top;
      }
      get right() {
        return this.b.right;
      }
      get bottom() {
        return this.b.bottom;
      }
    }
    expect(clearOf(new Rect(toast), [new Rect(designerFoot)], H)).toEqual({
      bottom: H - (designerFoot.top - TOAST_GAP),
    });
  });

  it("goes to the top of the window when there is no room above", () => {
    const tall = box(0, 30, 1280, 800);
    expect(clearOf(toast, [tall], H)).toEqual({ top: TOAST_GAP });
  });
});
