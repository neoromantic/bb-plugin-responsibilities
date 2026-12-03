import { writeIndex } from "../lib/cards";
import { REGISTRY } from "../lib/home";

export const name = "index";
export const summary =
  "regenerate registry.json and state/thread-context.json from the node notes and state/wiring.json";
export function run() {
  const index = writeIndex();
  console.log(
    `${REGISTRY}: ${index.managers.length} responsibilities, ${index.orientirs.length} values and goals`,
  );
}
