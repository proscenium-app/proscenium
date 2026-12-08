// SPDX-FileCopyrightText: 2026 Habiby LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "bun:test";
import { applyScrollBarRoom, scrollBarRoom } from "./scroll-bars";

/** A document element as far as the marking goes. */
function fakeRoot() {
  const props = new Map<string, string>();
  const root = {
    dataset: {} as Record<string, string | undefined>,
    style: {
      setProperty: (k: string, v: string) => props.set(k, v),
      removeProperty: (k: string) => props.delete(k),
    },
  };
  return { root: root as unknown as HTMLElement, props, dataset: root.dataset };
}

describe("the system's scroll bars (docs/engineering/design-system.md#UI-75)", () => {
  it("take room only where the box loses width to its bar", () => {
    expect(scrollBarRoom({ offsetWidth: 100, clientWidth: 85 }, false)).toBe(15);
    expect(scrollBarRoom({ offsetWidth: 100, clientWidth: 100 }, false)).toBe(0);
  });

  it("are left the system's under a forced-colours theme", () => {
    expect(scrollBarRoom({ offsetWidth: 100, clientWidth: 83 }, true)).toBe(0);
  });

  it("mark the document while they take room, with their width, and unmark it after", () => {
    const { root, props, dataset } = fakeRoot();
    applyScrollBarRoom(root, 15);
    expect(dataset.scrollBars).toBe("room");
    expect(props.get("--scroll-bar")).toBe("15px");
    applyScrollBarRoom(root, 0);
    expect(dataset.scrollBars).toBeUndefined();
    expect(props.has("--scroll-bar")).toBe(false);
  });
});
