import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { experimental_PluginRpcRefusal as Refusal } from "@get-bb/plugin-sdk";
import {
  experimental_execHostFile as execHostFile,
  experimental_hostToolchain as toolchain,
} from "@get-bb/plugin-sdk/process";
import { expand, kind } from "./runtime";

type Caller = { experimental_caller: { kind: string } };
const refuse = (message: string): never => {
  throw new Refusal({ code: "invalid", message });
};

function wave(pcm: Buffer) {
  if (pcm.length % 2) return refuse("Неверный формат звука");
  const header = Buffer.alloc(44);
  header.write("RIFF");
  header.writeUInt32LE(pcm.length + 36, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(16000, 24);
  header.writeUInt32LE(32000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export function voiceHandlers(modelPath: () => Promise<string>) {
  async function tools({ experimental_caller }: Caller) {
    if (experimental_caller.kind !== "client") return refuse("Включи голос в «Нужен ты»");
    const model = expand(await modelPath());
    if (process.platform !== "darwin" || !model || kind(model) !== "file")
      return refuse(
        "Укажи локальную модель whisper.cpp на Mac в настройках Responsibilities → Local voice.",
      );
    const cli = toolchain.resolve("whisper-cli");
    if (!cli) return refuse("На Mac с BB не найден whisper-cli.");
    return { model, cli };
  }
  return {
    async voiceReady(_: unknown, ctx: Caller) {
      await tools(ctx);
      return null;
    },
    async voiceHear({ pcm }: { pcm: string }, ctx: Caller) {
      const { model, cli } = await tools(ctx);
      const audio = wave(Buffer.from(pcm, "base64"));
      try {
        const run = execHostFile(
          cli,
          ["-m", model, "-l", "ru", "-np", "-nt", "-nf", "-otxt", "-of", "-", "-f", "-"],
          { encoding: "utf8", timeout: 20000 },
        );
        run.child.stdin!.end(audio);
        return (await run).stdout.trim();
      } catch {
        return refuse("Не удалось распознать речь на Mac. Проверь модель whisper.cpp.");
      }
    },
    async voiceRead({ text }: { text: string }, ctx: Caller) {
      await tools(ctx);
      const folder = await mkdtemp(join(tmpdir(), "bb-read-"));
      try {
        const file = join(folder, "prompt.wav");
        const run = execHostFile(
          "/usr/bin/say",
          ["-v", "Milena", "-r", "215", "-o", file, "--data-format=LEI16@16000", "-f", "-"],
          { encoding: "utf8", timeout: 12000 },
        );
        run.child.stdin!.end(text.replace(/[[\]]/g, " ").replace(/\s+/g, " "));
        await run;
        return await readFile(file, "base64");
      } catch {
        return refuse("Не удалось прочитать карточку. Проверь русский голос Milena на Mac.");
      } finally {
        await rm(folder, { recursive: true, force: true });
      }
    },
  };
}
