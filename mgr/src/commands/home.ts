import { expand } from "../lib/cards";
import { node } from "../lib/node";

export const name = "home";
export const summary = "[KEY] — absolute path of the node's home: its note in the notes folder";
export async function run(argv: string[]) {
  console.log(expand((await node(argv[0])).note));
}
