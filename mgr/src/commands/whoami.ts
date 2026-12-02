import { caller } from "../lib/node";

export const name = "whoami";
export const summary =
  "key of the caller's node (an executor's: the node that owns it); exit 1 if none";
export async function run() {
  console.log((await caller()).card.key);
}
