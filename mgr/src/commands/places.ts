import { existsSync } from "node:fs";
import { expand, isRef, places } from "../lib/cards";
import { node } from "../lib/node";

export const name = "places";
export const summary = "[KEY] — where the node lives: role, path or link, whether it exists, note";
export async function run(argv: string[]) {
  for (const place of places(await node(argv[0]))) {
    const mark = isRef(place.path) ? "↗" : existsSync(expand(place.path)) ? "✓" : "✗ нет";
    console.log(
      `${place.role.padEnd(6)} ${place.path} ${mark}${place.note ? ` — ${place.note}` : ""}`,
    );
  }
}
