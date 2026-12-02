import type { PluginBrowserBbSdk } from "@get-bb/plugin-sdk/app";
import { z } from "zod";

const ARCHIVE = "bb--core/archive";
const HIDE = "responsibilities/hideFromRecent";

/** While Recent is on, Hide from Recent takes Archive's place among a row's quick actions, and gives it back after. */
export async function swapArchiveQuickAction(
  plugins: Pick<PluginBrowserBbSdk["plugins"], "callRpc">,
  recent: boolean,
) {
  const { preferences } = await plugins.callRpc({
    pluginId: "thread-list",
    method: "listPreferences",
    input: null,
    outputSchema: z.object({ preferences: z.object({ rowActions: z.array(z.string()) }) }),
  });
  const [from, to] = recent ? [ARCHIVE, HIDE] : [HIDE, ARCHIVE];
  const at = preferences.rowActions.indexOf(from);
  if (at === -1) return;
  await plugins.callRpc({
    pluginId: "thread-list",
    method: "setPreference",
    input: { key: "rowActions", value: preferences.rowActions.with(at, to) },
    outputSchema: z.unknown(),
  });
}
