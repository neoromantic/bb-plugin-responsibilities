import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  experimental_useRpcQuery as useRpcQuery,
  useBbNavigate,
  useRpc,
  type PluginAppBuilder,
} from "@get-bb/plugin-sdk/app";
import {
  CHANGES,
  contract,
  JEV_CONTEXT,
  NOTES,
  type FilesView,
  type Saved,
  type StatusView,
} from "./contract";

const TONE: Record<StatusView["rows"][number]["tone"], string> = {
  muted: "text-muted-foreground",
  normal: "text-foreground",
  warning: "text-warning",
  destructive: "text-destructive",
};
const CARD = "w-full rounded-lg border border-border bg-card px-4 py-1 divide-y divide-border";
const ROW = "flex items-center justify-between gap-4 py-2.5 text-sm";
const BUTTON =
  "rounded-md border border-border bg-background px-2.5 py-1 text-xs hover:bg-accent disabled:opacity-50";
const INPUT =
  "w-64 rounded-md border border-input bg-background px-2 py-1 text-sm outline-none focus:ring-1 focus:ring-ring";

function useEvery(ms: number, act: () => unknown) {
  const latest = useRef(act);
  useLayoutEffect(() => {
    latest.current = act;
  });
  useEffect(() => {
    const timer = setInterval(() => latest.current(), ms);
    return () => clearInterval(timer);
  }, [ms]);
}

function Status() {
  const status = useRpcQuery({ contract, method: "status", input: {} });
  const rpc = useRpc<typeof contract>();
  const navigate = useBbNavigate();
  const [checking, setChecking] = useState(false);
  useEvery(20_000, status.refetch);
  const view = status.data;
  if (!view)
    return <p className="text-sm text-muted-foreground">{status.error?.message ?? "Loading…"}</p>;
  return (
    <div className={CARD}>
      {view.rows.map((row) => (
        <div key={row.id} className={ROW}>
          <span>{row.label}</span>
          {row.thread ? (
            <button
              type="button"
              className="text-sm underline underline-offset-2"
              onClick={() => navigate.toThread(row.thread!)}
            >
              {row.text}
            </button>
          ) : (
            <span className={`text-right ${TONE[row.tone]}`}>{row.text}</span>
          )}
        </div>
      ))}
      <div className={ROW}>
        <span>Tools</span>
        <span className="flex flex-wrap items-center justify-end gap-3">
          {view.tools.map((tool) => (
            <span key={tool.name} className={tool.found ? "text-foreground" : TONE.warning}>
              {tool.name} {tool.found ? "✓" : "not found"}
            </span>
          ))}
          <button
            type="button"
            className={BUTTON}
            disabled={checking}
            onClick={() => {
              setChecking(true);
              void rpc
                .call("checkTools", {})
                .then(() => status.refetch())
                .finally(() => setChecking(false));
            }}
          >
            Check again
          </button>
        </span>
      </div>
    </div>
  );
}

type Folder = FilesView["folders"][number];

const JEV_LABEL: Record<(typeof JEV_CONTEXT)[number], string> = {
  none: "Folder and change types only",
  path: "File paths",
  excerpt: "File paths and changed text",
};

function Switch({
  on,
  label,
  onChange,
}: {
  on: boolean;
  label: string;
  onChange(next: boolean): void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${on ? "bg-primary" : "bg-input"}`}
    >
      <span
        className={`absolute top-0.5 size-4 rounded-full bg-background shadow transition-[left] ${on ? "left-[18px]" : "left-0.5"}`}
      />
    </button>
  );
}

function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2 text-sm">
      <span className="pt-1">{label}</span>
      <span className="flex flex-col items-end gap-1">
        {children}
        {error && <span className="text-xs text-destructive">{error}</span>}
      </span>
    </div>
  );
}

function FolderEditor({ folder, save }: { folder: Folder; save(change: object): Promise<Saved> }) {
  const rpc = useRpc<typeof contract>();
  const [root, setRoot] = useState(folder.root);
  const [types, setTypes] = useState(folder.types.join(" "));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState(false);
  const apply = (change: object) =>
    void save(change).then((result) =>
      setErrors(result.ok ? {} : { [result.field]: result.message }),
    );
  const notes = folder.source === NOTES;
  return (
    <div className="pb-3 pl-2">
      <Field label="Folder" error={errors.root}>
        {notes ? (
          <span className="text-xs text-muted-foreground">Follows Nodes notes folder</span>
        ) : (
          <input
            className={INPUT}
            value={root}
            onChange={(event) => setRoot(event.target.value)}
            onBlur={() => root !== folder.root && apply({ root })}
          />
        )}
      </Field>
      <Field label="File types" error={errors.types}>
        {notes ? (
          <span className="text-xs text-muted-foreground">Markdown notes</span>
        ) : (
          <>
            <input
              className={INPUT}
              value={types}
              placeholder="pdf docx"
              onChange={(event) => setTypes(event.target.value)}
              onBlur={() => apply({ types })}
            />
            <span className="text-xs text-muted-foreground">Empty watches every file type.</span>
          </>
        )}
      </Field>
      <Field label="Changes" error={errors.changes}>
        <span className="flex gap-3">
          {CHANGES.map((change) => (
            <label key={change} className="flex items-center gap-1 text-sm">
              <input
                type="checkbox"
                checked={folder.changes.includes(change)}
                onChange={(event) =>
                  apply({
                    changes: event.target.checked
                      ? [...folder.changes, change]
                      : folder.changes.filter((other) => other !== change),
                  })
                }
              />
              {change[0]!.toUpperCase() + change.slice(1)}
            </label>
          ))}
        </span>
      </Field>
      <Field label="Sent to Jev">
        <select
          className={INPUT}
          value={folder.jevContext}
          onChange={(event) => apply({ jevContext: event.target.value })}
        >
          {JEV_CONTEXT.map((context) => (
            <option key={context} value={context}>
              {JEV_LABEL[context]}
            </option>
          ))}
        </select>
        {folder.jevContext === "excerpt" && !notes && (
          <span className="text-xs text-muted-foreground">
            Text is read from Markdown files only.
          </span>
        )}
      </Field>
      {!notes &&
        (confirm ? (
          <div className="flex items-center justify-between gap-3 py-2 text-sm">
            <span>
              Remove «{folder.name}»? Subscriptions that name it stop getting changes. The name
              cannot be used again.
            </span>
            <span className="flex gap-2">
              <button type="button" className={BUTTON} onClick={() => setConfirm(false)}>
                Cancel
              </button>
              <button
                type="button"
                className={`${BUTTON} text-destructive`}
                onClick={() =>
                  void rpc
                    .call("removeFolder", { source: folder.source })
                    .then((result) => !result.ok && setErrors({ root: result.message }))
                }
              >
                Remove
              </button>
            </span>
          </div>
        ) : (
          <button
            type="button"
            className="py-2 text-sm text-destructive"
            onClick={() => setConfirm(true)}
          >
            Remove folder
          </button>
        ))}
    </div>
  );
}

function AddFolder({ done }: { done(): void }) {
  const rpc = useRpc<typeof contract>();
  const [name, setName] = useState("");
  const [root, setRoot] = useState("");
  const [error, setError] = useState<{ field: string; message: string } | null>(null);
  return (
    <div className="py-2">
      <Field label="Name" error={error?.field === "name" ? error.message : undefined}>
        <input className={INPUT} value={name} onChange={(event) => setName(event.target.value)} />
        <span className="font-mono text-xs text-muted-foreground">files:{name || "<name>"}</span>
      </Field>
      <Field label="Folder" error={error?.field === "root" ? error.message : undefined}>
        <input
          className={INPUT}
          value={root}
          placeholder="~/Documents/reports"
          onChange={(event) => setRoot(event.target.value)}
        />
      </Field>
      <div className="flex justify-end gap-2 pb-1">
        <button type="button" className={BUTTON} onClick={done}>
          Cancel
        </button>
        <button
          type="button"
          className={BUTTON}
          disabled={!name || !root}
          onClick={() =>
            void rpc.call("addFolder", { name, root }).then((result) => {
              if (result.ok) done();
              else setError(result);
            })
          }
        >
          Add
        </button>
      </div>
    </div>
  );
}

function Files() {
  const files = useRpcQuery({ contract, method: "files", input: {} });
  const rpc = useRpc<typeof contract>();
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  useEvery(20_000, files.refetch);
  const view = files.data;
  if (!view)
    return <p className="text-sm text-muted-foreground">{files.error?.message ?? "Loading…"}</p>;
  const save = (source: string) => (change: object) =>
    rpc.call("updateFolder", { source, ...change });
  return (
    <div className="w-full space-y-2">
      {view.notice && <p className="text-sm text-muted-foreground">{view.notice}</p>}
      <div className={CARD}>
        {!view.folders.length && !adding && (
          <p className="py-2.5 text-sm text-muted-foreground">No folders yet.</p>
        )}
        {view.folders.map((folder) => (
          <div key={folder.source}>
            <div className={ROW}>
              <button
                type="button"
                className="min-w-0 flex-1 text-left"
                aria-expanded={open === folder.source}
                onClick={() => setOpen(open === folder.source ? null : folder.source)}
              >
                <span className="flex items-baseline gap-2">
                  <span>{folder.name}</span>
                  {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions, jsx-a11y/click-events-have-key-events -- a mouse shortcut inside the row button, which cannot hold a second control */}
                  <span
                    className="font-mono text-xs text-muted-foreground"
                    title="Copy"
                    onClick={(event) => {
                      event.stopPropagation();
                      void navigator.clipboard.writeText(folder.source);
                    }}
                  >
                    {folder.source}
                  </span>
                </span>
                <span className="block truncate text-xs text-muted-foreground" dir="rtl">
                  <bdi>{folder.root}</bdi>
                </span>
              </button>
              <span className={`text-xs ${TONE[folder.tone]}`}>{folder.state}</span>
              <Switch
                on={folder.enabled}
                label={`Watch ${folder.name}`}
                onChange={(enabled) => void save(folder.source)({ enabled })}
              />
              <span className="text-muted-foreground">{open === folder.source ? "⌄" : "›"}</span>
            </div>
            {open === folder.source && <FolderEditor folder={folder} save={save(folder.source)} />}
          </div>
        ))}
        {adding ? (
          <AddFolder done={() => setAdding(false)} />
        ) : (
          <button
            type="button"
            className="py-2.5 text-left text-sm"
            onClick={() => setAdding(true)}
          >
            + Add folder
          </button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Subscribe with <code>--source files:&lt;name&gt;</code>; <code>files:*</code> covers every
        folder here except Notes, which needs <code>--source vault</code>.
      </p>
    </div>
  );
}

export function registerSettings(app: PluginAppBuilder) {
  app.slots.settingsSection({ id: "status", title: "Status", component: Status });
  app.slots.settingsSection({
    id: "files",
    title: "Files",
    description:
      "Folders watched for changes. A subscription gets them only when it names the folder.",
    component: Files,
  });
}
