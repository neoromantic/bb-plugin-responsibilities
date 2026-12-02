import { expect, test } from "bun:test";
import { swapArchiveQuickAction } from "./quick-action";

function threadList(rowActions: string[]) {
  const writes: unknown[] = [];
  const plugins = {
    callRpc: async ({ method, input }: { method: string; input?: unknown }) => {
      if (method === "listPreferences") return { preferences: { rowActions } };
      writes.push(input);
      return input;
    },
  } as Parameters<typeof swapArchiveQuickAction>[0];
  return { plugins, writes };
}

test("REPRO: Recent puts Hide from Recent in Archive's quick-action slot and gives the slot back", async () => {
  const entering = threadList([
    "bb--core/pin",
    "responsibilities/newChildThread",
    "bb--core/archive",
  ]);
  await swapArchiveQuickAction(entering.plugins, true);
  expect(entering.writes).toEqual([
    {
      key: "rowActions",
      value: ["bb--core/pin", "responsibilities/newChildThread", "responsibilities/hideFromRecent"],
    },
  ]);
  const leaving = threadList(["responsibilities/hideFromRecent", "bb--core/pin"]);
  await swapArchiveQuickAction(leaving.plugins, false);
  expect(leaving.writes).toEqual([
    { key: "rowActions", value: ["bb--core/archive", "bb--core/pin"] },
  ]);
});

test("quick actions without the slot to swap stay as the user set them", async () => {
  const { plugins, writes } = threadList(["bb--core/pin"]);
  await swapArchiveQuickAction(plugins, true);
  await swapArchiveQuickAction(plugins, false);
  expect(writes).toEqual([]);
});
