import { expect, test } from "bun:test";

const { default: app } = (await import("./app")) as { default: { setup(builder: unknown): void } };

type Item = (input: { thread: object; data: object }) => { label: string } | null;
const registrations: Record<string, { item?: Item }> = {};

test("marks, the thread actions, the filter, the row-status writer, «Узлы» and the settings sections register together", () => {
  const calls: unknown[][] = [];
  const record =
    (kind: string) =>
    (registration: { id?: string; name?: string; kind?: string; item?: Item }) => {
      const id = registration.id ?? registration.name!;
      registrations[id] = registration;
      calls.push([kind, id, registration.kind]);
    };
  app.setup({
    slots: {
      experimental_appOverlay: record("overlay"),
      experimental_threadAction: record("threadAction"),
      navPanel: record("navPanel"),
      experimental_tab: record("tab"),
      settingsSection: record("settings"),
    },
    experimental_sidebarFooter: { register: record("footer") },
    experimental_icons: { register: record("icon") },
    contentScripts: { register: record("contentScript") },
  });
  expect(calls).toEqual([
    ["overlay", "responsibilities", undefined],
    ["overlay", "child-thread", undefined],
    ["threadAction", "newChildThread", undefined],
    ["threadAction", "hideFromRecent", undefined],
    ["footer", "filter", "disclosure"],
    ["contentScript", "row-status", undefined],
    ["navPanel", "nodes", undefined],
    ["icon", "responsibilities.need", undefined],
    ["overlay", "need-count", undefined],
    ["tab", "need", undefined],
    ["tab", "subscriptions", undefined],
    ["settings", "status", undefined],
    ["settings", "files", undefined],
  ]);
});

test("Hide from Recent is offered only under Recent and never for a pinned thread", () => {
  const item = registrations.hideFromRecent!.item!;
  const offered = (filter: string, pinnedAt: number | null) =>
    item({ thread: { id: "t", pinnedAt }, data: { filter, rpc: {} } })?.label ?? null;
  expect(offered("recent", null)).toBe("Hide from Recent");
  expect(offered("all", null)).toBeNull();
  expect(offered("recent", 1)).toBeNull();
});
