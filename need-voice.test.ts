import { expect, test } from "bun:test";
import { Phrase } from "./need-audio";
import { readButton, type NeedItem } from "./need-queue";
import { needContract, type Move, type ResponseInput } from "./needs";
import { Voice, type VoiceState } from "./need-voice";

const item: NeedItem = {
  id: "bb:int_day",
  version: 1,
  at: 1,
  title: "Когда открыть зал?",
  label: "Вопрос BB",
  source: "Библиотека",
  band: "waits",
  priority: 5,
  kind: "prompt",
  section: "open",
  until: null,
  threadId: "thr_lib",
  text: "",
  form: {
    id: "int_day",
    title: "Когда открыть зал?",
    at: 1,
    text: "",
    threadId: "thr_lib",
    expires: null,
    questions: [
      {
        id: "q",
        prompt: "Когда открыть зал?",
        required: true,
        allowFreeText: false,
        multiSelect: false,
        options: [{ label: "Утром", value: "morning" }],
      },
    ],
  },
};

const card = {
  id: "post:thr_lib:schedule",
  version: 1,
  at: 1,
  title: "Расписание зала",
  kind: "result" as const,
  private: true,
  summary: "Вечером зал свободен.",
  lead: "summary" as const,
  priority: 1,
  details: true,
  files: ["Вложение"],
  source: "Библиотека",
  threadId: item.threadId,
  automatic: false,
  assessed: false,
  answer: null,
  previous: null,
};
const result = {
  ...item,
  id: card.id,
  title: card.title,
  kind: "post" as const,
  label: "Результат",
  section: "open" as const,
  card,
  available: true,
};

function session(...speech: (string | ((code?: number) => string))[]) {
  const pending = new AbortController();
  const states: VoiceState[] = [];
  const posts: ResponseInput[] = [];
  const moves: Move[] = [];
  const drafts: string[] = [];
  const playback: string[] = [];
  const audio = {
    signal: pending.signal,
    play: async (text: string) => {
      playback.push(text);
    },
    listen: async () => {
      const response = speech.shift();
      if (response === undefined) return { issue: "quiet" as const };
      const input = typeof response === "function" ? response(states.at(-1)?.code) : response;
      return input === "noise" ? { issue: "noise" as const } : { pcm: input };
    },
  };
  const actions = {
    needAddress: async () => ({
      direct: { id: "thr_lib", title: "Библиотека", waiting: true },
      owners: [],
    }),
    voiceRead: async (text: string) => text,
    voiceHear: async (pcm: string) => pcm,
    answerNeed: async (input: ResponseInput) => {
      expect(JSON.parse(JSON.stringify(input))).toStrictEqual(input);
      posts.push(needContract.answerNeed.input.parse(input));
      return { at: 1, status: "queued" as const, text: "", revision: 0 };
    },
    moveNeed: async (input: Move) => {
      moves.push(input);
      return null;
    },
  };
  const voice = new Voice(audio, actions, (state) => states.push(state));
  const run = (card: NeedItem = item, canRead = () => !!readButton(card, false)) =>
    voice.card(card, "", (text) => drafts.push(text), true, true, canRead);
  return { run, posts, moves, drafts, playback, states, pending, actions };
}

test("only the exact read command marks each current card locally and then advances", async () => {
  const { run, moves, playback, posts, drafts, states } = session(
    "Прочитано.",
    "прочитано",
    "Пропустить.",
  );
  const notice: NeedItem = {
    ...result,
    id: "post:thr_lib:update",
    version: 2,
    card: { ...card, id: "post:thr_lib:update", version: 2, kind: "notice" },
  };
  expect(await run(result)).toBe("read");
  expect(playback.at(-1)).toContain("Прочитано");
  expect(await run(notice)).toBe("read");
  expect(await run()).toBe("next");
  expect(playback.filter((text) => text.includes("«прочитано»"))).toHaveLength(1);
  expect(
    states.filter((s) => s.phase === "listen").map((s) => s.hint.includes("Прочитано")),
  ).toEqual([true, true, false]);
  expect(moves).toEqual([
    { id: result.id, version: 1, move: "read" },
    { id: notice.id, version: 2, move: "read" },
  ]);
  expect(posts).toEqual([]);
  expect(drafts).toEqual([]);
});

test("unavailable or late read commands never become drafts or acknowledge a different card", async () => {
  const withChoice: NeedItem = {
    ...result,
    card: { ...card, choices: { mode: "one", options: [{ id: "book", label: "Забронировать" }] } },
  };
  expect(readButton(withChoice, false)).toBe("primary");
  expect(readButton(withChoice, true)).toBeNull();
  const blocked: NeedItem[] = [
    item,
    { ...item, form: null },
    { ...result, card: { ...card, kind: "question" } },
    { ...result, card: { ...card, kind: "initiative" } },
    { ...result, section: "later", until: Date.now() + 3600000 },
    { ...result, section: "done" },
  ];
  for (const target of blocked) {
    const s = session("Прочитано", "Стоп");
    expect(await s.run(target)).toBe("stop");
    expect(s.states.find((state) => state.phase === "listen")?.hint).not.toContain("Прочитано");
    expect(s.moves).toEqual([]);
    expect(s.posts).toEqual([]);
    expect(s.drafts).toEqual([]);
  }
  let current = true;
  const late = session(() => {
    current = false;
    return "Прочитано.";
  });
  expect(await late.run(result, () => current)).toBe("stop");
  expect(late.moves).toEqual([]);
  expect(late.drafts).toEqual([]);
});

test("a read word in an instruction, readback or correction leaves the card open", async () => {
  const text = "Проверь, прочитано ли письмо.";
  const { run, moves, drafts, posts } = session(
    text,
    "Прочитано.",
    "Исправить.",
    "Прочитано.",
    "Добавить.",
    "Прочитано.",
    "Стоп.",
  );
  expect(await run(result)).toBe("stop");
  expect(drafts).toEqual([text]);
  expect(moves).toEqual([]);
  expect(posts).toEqual([]);
});

test("reading and editing the draft replace the challenge; only a fresh full phrase can send the instruction", async () => {
  let stale: number | undefined;
  const { run, states, posts, moves, drafts, playback } = session(
    "Проверь обложку.",
    (code) => {
      stale = code;
      return "Исправить.";
    },
    "Проверь размеры.",
    () => "Отправить " + stale,
    "Добавить.",
    "Только на телефоне.",
    (code) => "Отправить " + code + ".",
    () => "Отправить " + stale,
    "Пропустить.",
    "Назад.",
    "Отложить на час.",
    "Стоп.",
  );
  expect(await run()).toBe("next");
  const codes = states.filter((s) => s.phase === "confirm").map((s) => s.code);
  expect(new Set(codes).size).toBe(4);
  expect(playback.at(-2)).toContain("Проверь размеры. Только на телефоне.");
  expect(playback.at(-1)).toContain("в очереди");
  expect(drafts.at(-1)).toBe("");
  for (const expected of ["next", "back", "next", "stop"])
    expect(await run({ ...item, id: "bb:int_other" })).toBe(expected);
  expect(posts).toEqual([
    {
      id: item.id,
      version: 1,
      choice: {
        action: "instruct",
        recipient: item.threadId,
        source: item.threadId,
        revision: 0,
        redirected: false,
        text: "Проверь размеры. Только на телефоне.",
      },
    },
  ]);
  expect(moves).toHaveLength(1);
  expect(typeof moves[0]!.move).toBe("number");
});

test("silence, noise, a bare verb, additional words, playback and protected requests cannot submit anything", async () => {
  for (const stray of [
    "noise",
    "Отправить.",
    "Да.",
    "Одобрить.",
    "Пока не надо.",
    (code?: number) => `Сказал отправить ${code}`,
  ]) {
    const { run, posts, moves, drafts } = session("Сверь график.", stray);
    expect(await run()).toBe("stop");
    expect(drafts).toEqual(["Сверь график."]);
    expect(posts).toHaveLength(0);
    expect(moves).toHaveLength(0);
  }
  const locked = session("Одобрить.", "Отправить 42.", "Пропустить.");
  await locked.run({ ...item, form: null, title: "Закрытые данные" });
  expect(locked.playback.join(" ")).not.toContain("Закрытые данные");
  expect(locked.posts).toHaveLength(0);
  expect(locked.drafts).toHaveLength(0);
});

test("late recognition after leaving or replacing a card cannot authorize the held draft", async () => {
  const { run, actions, pending, posts, drafts } = session(
    "Перенеси на утро.",
    (code) => "Отправить " + code,
  );
  actions.voiceHear = async (pcm) => {
    if (pcm.startsWith("Отправить")) pending.abort(new Error("closed"));
    return pcm;
  };
  await expect(run()).rejects.toThrow("closed");
  expect(drafts).toEqual(["Перенеси на утро."]);
  expect(posts).toHaveLength(0);
  const late = session("Прочитано.");
  late.actions.voiceHear = async (pcm) => {
    late.pending.abort(new Error("changed"));
    return pcm;
  };
  await expect(late.run(result)).rejects.toThrow("changed");
  expect(late.moves).toHaveLength(0);
});

test("local playback identifies a private result but leaves sensitive facts and attachments out", async () => {
  const { run, playback, posts } = session("Пропустить.");
  expect(await run({ ...result, section: "done" })).toBe("next");
  expect(playback[0]).toContain("Расписание зала. Вечером зал свободен.");
  expect(playback[0]).not.toContain("Вложение");
  await run({ ...result, card: { ...card, summary: "Не забудь пароль." } });
  expect(playback.join(" ")).not.toContain("пароль");
  expect(posts).toHaveLength(0);
});

test("the microphone ignores isolated transients and ends one phrase only after sustained silence", () => {
  const loud = new Float32Array([0.08, -0.09]);
  const quiet = new Float32Array([0.001, 0.001]);
  const phrase = new Phrase();
  const feed = (count: number, frame: Float32Array) => {
    for (let i = 0; i < count; i++) {
      const result = phrase.push(frame);
      if (result) return result;
    }
    return null;
  };
  expect(feed(2, loud)).toBeNull();
  expect(feed(100, quiet)).toBeNull();
  expect(feed(4, loud)).toBeNull();
  expect(feed(40, quiet)).toBe("noise");
  const speech = new Phrase();
  for (const frame of [...Array(15).fill(loud), ...Array(39).fill(quiet)])
    expect(speech.push(frame)).toBeNull();
  expect(speech.push(quiet)).toBeInstanceOf(Float32Array);
});
