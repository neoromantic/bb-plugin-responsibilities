import { expect, test } from "bun:test";

const { default: app } = (await import("./app")) as { default: { setup(builder: unknown): void } };

type Item = (input: { thread: object; data: object }) => { label: string } | null;
const registrations: Record<string, { item?: Item }> = {};

test("marks, the thread actions, the filter and the row-status writer register together", () => {
  const calls: unknown[][] = [];
  const record = (kind: string) => (registration: { id: string; kind?: string; item?: Item }) => {
    registrations[registration.id] = registration;
    calls.push([kind, registration.id, registration.kind]);
  };
  app.setup({
    slots: {
      experimental_appOverlay: record("overlay"),
      experimental_threadAction: record("threadAction"),
    },
    experimental_sidebarFooter: { register: record("footer") },
    contentScripts: { register: record("contentScript") },
  });
  expect(calls).toEqual([
    ["overlay", "responsibilities", undefined],
    ["overlay", "child-thread", undefined],
    ["threadAction", "newChildThread", undefined],
    ["threadAction", "hideFromRecent", undefined],
    ["footer", "filter", "disclosure"],
    ["contentScript", "row-status", undefined],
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
