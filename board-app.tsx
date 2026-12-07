import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  experimental_useRpcQuery as useRpcQuery,
  experimental_useSidebarThreads as useSidebarThreads,
  ThreadChat,
  useBbNavigate,
  useRpc,
  type ExperimentalThreadTabProps,
  type PluginAppBuilder,
  type PluginNavPanelProps,
} from "@get-bb/plugin-sdk/app";
import { questions } from "./board";
import { contract, type NodesView } from "./contract";
import type { Threads } from "./duties";
import { ThreadSubscriptions } from "./monitoring";
import { needCount, UI, type Request, type Ui } from "./nodes";
import { NeedGlyph, NeedTab, Page, Sidebar, type Actions, type Chat } from "./screen";
import { SCREEN_CSS } from "./screen-css";
import { useAttention } from "./use-attention";

const useView = () => useRpcQuery({ contract, method: "board", input: {} });

const PANEL = "nodes";

function shared<T>(value: T) {
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  return {
    set(next: T) {
      value = next;
      for (const listener of listeners) listener();
    },
    use: () => useSyncExternalStore(subscribe, () => value),
  };
}

const ui = shared<Ui>(UI);
const need = shared(0);

function useNow() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function useRequests() {
  const { threads } = useSidebarThreads();
  return useMemo<Request[]>(
    () =>
      threads
        .filter((thread) => thread.hasPendingInteraction)
        .map((thread) => ({ threadId: thread.id, title: thread.displayTitle })),
    [threads],
  );
}

function useThreads() {
  const { threads, status } = useSidebarThreads();
  const { attention, loaded } = useAttention();
  return useMemo<Threads>(
    () =>
      status === "ready" && loaded
        ? { status, byId: new Map(threads.map((thread) => [thread.id, thread])), attention }
        : { status: status === "error" ? status : "loading" },
    [threads, status, attention, loaded],
  );
}

function useActions() {
  const rpc = useRpc<typeof contract>();
  const navigate = useBbNavigate();
  return useMemo(() => {
    const go = (path: string, replace = false) =>
      navigate.toPluginPanel(PANEL, { subPath: path, replace });
    return {
      go,
      openThread: (threadId) => navigate.toThread(threadId),
      subscriptionHistory: (thread, name) => rpc.call("subscriptionHistory", { thread, name }),
      openUrl: (url) => navigate.openUrl(url),
      createRoot: (title) => rpc.call("createRoot", { title }),
      undo: (id, words) => rpc.call("undo", { id, words }),
      setLevel: (key, level) => rpc.call("setLevel", { key, level }),
      setRhythm: (key, rhythm) => rpc.call("setRhythm", { key, rhythm }),
      keepSprout: (key) => rpc.call("keepSprout", { key }),
      removeSprout: (key) => rpc.call("removeSprout", { key }),
      talk: (key) => rpc.call("thread", { key }),
      assess: (key, s) => rpc.call("assess", { key, s }),
      setStrength: (id, strength) => rpc.call("setStrength", { id, strength }),
      keepTitle: (key) => rpc.call("keepTitle", { key }),
      reopenDispute: (id) => rpc.call("reopenDispute", { id }),
      focus: (key, on) => rpc.call("focus", { key, on }),
      review: (focus, states) => rpc.call("review", { focus, states }),
      reviewUndo: () => rpc.call("reviewUndo", {}),
      place: (key, x, y) => rpc.call("place", { key, x, y }),
      guide: async (scope) =>
        go(`g/${"key" in scope ? scope.key : "life"}/${(await rpc.call("guide", scope)).threadId}`),
    } satisfies Actions;
  }, [rpc, navigate]);
}

const chat: Chat = ({ threadId, lead }) => (
  <ThreadChat key={threadId} threadId={threadId} leadingContent={lead} />
);

const SETTINGS = "Настройки → Plugins → Responsibilities";

function Waiting({ view, error }: { view: NodesView | undefined; error: Error | null }) {
  const [title, text] = error
    ? ["Не получилось прочитать узлы", error.message]
    : !view
      ? ["", ""]
      : view.state === "off"
        ? ["Узлы выключены", `Включи «Nodes» в ${SETTINGS}.`]
        : view.state === "setup"
          ? ["Узлы не настроены", `${view.reason}. ${SETTINGS}.`]
          : view.state === "failed"
            ? ["Узлы не отвечают", view.reason]
            : ["", ""];
  return (
    <div className="nx nx-page">
      <style>{SCREEN_CSS}</style>
      <div style={{ padding: 20, maxWidth: 520 }}>
        {title && <p className="h1">{title}</p>}
        {text && <p className="lead">{text}</p>}
      </div>
    </div>
  );
}

const ready = (view: NodesView | undefined) => (view?.state === "ready" ? view.board : null);

function NodesPage({ subPath }: PluginNavPanelProps) {
  const view = useView();
  const actions = useActions();
  const requests = useRequests();
  const threads = useThreads();
  const now = useNow();
  const state = ui.use();
  const board = ready(view.data);
  return board ? (
    <Page
      board={board}
      requests={requests}
      threads={threads}
      now={now}
      subPath={subPath}
      actions={actions}
      chat={chat}
      ui={state}
      setUi={ui.set}
    />
  ) : (
    <Waiting view={view.data} error={view.error} />
  );
}

function NodesSidebar({ subPath }: PluginNavPanelProps) {
  const board = ready(useView().data);
  const actions = useActions();
  const requests = useRequests();
  const threads = useThreads();
  const now = useNow();
  const state = ui.use();
  return board ? (
    <Sidebar
      board={board}
      requests={requests}
      threads={threads}
      now={now}
      ui={state}
      setUi={ui.set}
      subPath={subPath}
      actions={actions}
    />
  ) : null;
}

function NeedThreadTab(_: ExperimentalThreadTabProps) {
  const view = useView();
  const actions = useActions();
  const requests = useRequests();
  const board = ready(view.data);
  return board ? (
    <NeedTab board={board} requests={requests} actions={actions} />
  ) : (
    <Waiting view={view.data} error={view.error} />
  );
}

function SubscriptionsTab({ threadId }: ExperimentalThreadTabProps) {
  const view = useView();
  const actions = useActions();
  const board = ready(view.data);
  if (!board) return <Waiting view={view.data} error={view.error} />;
  return (
    <div className="nx nx-tab">
      <style>{SCREEN_CSS}</style>
      <ThreadSubscriptions board={board} threadId={threadId} actions={actions} />
      <button
        type="button"
        className="btn sm"
        onClick={() => actions.go(`monitoring/subscriptions/${threadId}`)}
      >
        Открыть мониторинг
      </button>
    </div>
  );
}

function useNeed() {
  const board = ready(useView().data);
  const requests = useRequests();
  return board ? needCount(board, requests) : 0;
}

function NeedCount() {
  const count = useNeed();
  useEffect(() => need.set(count), [count]);
  return null;
}

const NeedIcon = ({ className }: { className?: string }) => (
  <NeedGlyph count={need.use()} className={className} />
);

function useNeedBadge() {
  const count = useNeed();
  return count ? { count, label: `${questions(count)} к тебе` } : null;
}

export function registerBoard(app: PluginAppBuilder) {
  app.slots.navPanel({
    id: PANEL,
    title: "Узлы",
    icon: "Workflow",
    path: PANEL,
    component: NodesPage,
    experimental_sidebar: NodesSidebar,
    experimental_useBadge: useNeedBadge,
  });
  app.experimental_icons.register({ name: "responsibilities.need", component: NeedIcon });
  app.slots.experimental_appOverlay({ id: "need-count", component: NeedCount });
  app.slots.experimental_tab({
    id: "need",
    title: "Нужен ты",
    icon: "responsibilities.need",
    context: { kind: "thread" },
    availability: "fixed",
    layout: "flush",
    component: NeedThreadTab,
  });
  app.slots.experimental_tab({
    id: "subscriptions",
    title: "Подписки",
    icon: "BellDot",
    context: { kind: "thread" },
    availability: "fixed",
    layout: "flush",
    component: SubscriptionsTab,
  });
}
