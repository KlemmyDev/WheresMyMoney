/** Settings: who signs in, updates and backups, and dark or light. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { apiGet, apiSend, errorMessage } from "~/features/common/api";
import { settingsQuery } from "~/features/common/queries";
import { useToast } from "~/features/common/overlay";
import { Chip, I } from "~/features/common/icons";
import { useTheme, type ThemeChoice } from "~/features/common/theme";
import { Button, Choice, ErrorText, Input, PageHead, Pill, Switch, Tile, TileTitle, cn } from "~/features/common/ui";

const SECTIONS = [
  ["household", "Household", "Who signs in", I.accounts, ""],
  ["updates", "Updates and backups", "Channel, versions, restore", I.shield, "savings"],
  ["appearance", "Appearance", "Dark or light", I.settings, "neutral"],
] as const;

export function SettingsPage() {
  const search = useSearch({ from: "/_app/settings" });
  const [section, setSection] = useState<(typeof SECTIONS)[number][0]>(
    SECTIONS.find(([id]) => id === search.section)?.[0] ?? "household",
  );
  return (
    <>
      <PageHead over="Your household" title="Settings" />
      <p className="-mt-2 mb-0 text-[14px] text-ink-3">
        Running on your home server. Nothing leaves it but update checks.
      </p>
      <div className="flex flex-wrap items-start gap-4">
        <nav
          aria-label="Settings"
          className="flex flex-[0_0_220px] flex-col gap-1 max-md:flex-[1_1_100%] max-md:flex-row max-md:flex-wrap"
        >
          {SECTIONS.map(([id, label, sub, g, tone]) => (
            <button
              key={id}
              type="button"
              aria-current={section === id ? "page" : undefined}
              onClick={() => setSection(id)}
              className={cn(
                "chip-host press flex min-h-14 cursor-pointer items-center gap-3 rounded-2xl border px-3 text-left text-[14px] font-semibold max-md:min-h-11 max-md:flex-none max-md:py-1",
                section === id
                  ? "border-line bg-tile text-ink"
                  : "border-transparent bg-transparent text-ink-2 hover:bg-tile-2 hover:text-ink",
              )}
            >
              <Chip g={g} tone={tone} size="md" />
              <span>
                <span className="block">{label}</span>
                <span className="block text-[12px] font-normal text-ink-3 max-md:hidden">{sub}</span>
              </span>
            </button>
          ))}
        </nav>
        <div key={section} className="screen flex min-w-0 flex-[1_1_600px] flex-col gap-4">
          {section === "household" && <Household />}
          {section === "updates" && <Updates />}
          {section === "appearance" && <Appearance />}
        </div>
      </div>
    </>
  );
}

function Row({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 border-t border-line py-3 first:border-t-0",
        className,
      )}
    >
      {children}
    </div>
  );
}

type Member = { id: number; username: string; name: string };

const AVATARS = [
  "linear-gradient(135deg, #8b7bff, #f472b6)",
  "linear-gradient(135deg, #34d399, #5b84f5)",
  "linear-gradient(135deg, #f59e2e, #ec5f9c)",
  "linear-gradient(135deg, #67e8f9, #8b7bff)",
];

function Household() {
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const members = useQuery({ queryKey: ["household"], queryFn: () => apiGet<{ members: Member[] }>("household") });
  const session = useQuery({
    queryKey: ["auth", "session"],
    queryFn: () => apiGet<{ user_id: number | null; auth_enabled: boolean }>("auth/session"),
  });
  const [nm, setNm] = useState({ username: "", name: "", password: "" });
  const add = useMutation({
    mutationFn: () => apiSend("POST", "household", nm),
    onSuccess: () => (
      setNm({ username: "", name: "", password: "" }),
      qc.invalidateQueries({ queryKey: ["household"] }),
      toast("Added to the household")
    ),
  });
  const remove = useMutation({
    mutationFn: (id: number) => apiSend("DELETE", `household/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["household"] }),
  });
  return (
    <>
      {session.data?.auth_enabled !== false && (
        <Tile i={1}>
          <TileTitle>Who's in it</TileTitle>
          {(members.data?.members ?? []).map((m, i) => (
            <Row key={m.id}>
              <span className="flex min-h-12 items-center gap-3">
                <span
                  aria-hidden
                  className="inline-flex size-11 items-center justify-center rounded-full text-[16px] font-semibold text-white"
                  style={{ background: AVATARS[i % AVATARS.length] }}
                >
                  {m.name.slice(0, 1).toUpperCase()}
                </span>
                <span>
                  <span className="block font-semibold">{m.name}</span>
                  <span className="mono block text-xs text-ink-3">{m.username}</span>
                </span>
                {m.id === session.data?.user_id && <Pill tone="teal">You</Pill>}
              </span>
              {m.id !== session.data?.user_id && (
                <Button small onClick={() => remove.mutate(m.id)}>
                  Remove
                </Button>
              )}
            </Row>
          ))}
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
            <Input
              className="font-sans"
              aria-label="Name"
              placeholder="Name, like Alex"
              value={nm.name}
              onChange={(e) => setNm({ ...nm, name: e.target.value })}
            />
            <Input
              className="font-sans"
              aria-label="Username"
              placeholder="Username"
              value={nm.username}
              onChange={(e) => setNm({ ...nm, username: e.target.value })}
            />
            <Input
              type="password"
              aria-label="Password"
              placeholder="Password (8 or more)"
              value={nm.password}
              onChange={(e) => setNm({ ...nm, password: e.target.value })}
            />
            <Button disabled={!nm.username || nm.password.length < 8} onClick={() => add.mutate()}>
              Add
            </Button>
          </div>
          {(add.isError || remove.isError) && <ErrorText>{errorMessage(add.error ?? remove.error)}</ErrorText>}
          <div>
            <Button
              small
              onClick={async () => (await apiSend("POST", "auth/logout"), qc.clear(), navigate({ to: "/login" }))}
            >
              Sign out
            </Button>
          </div>
        </Tile>
      )}
      {session.data?.auth_enabled === false && (
        <Tile>
          <TileTitle>Sign-in is off</TileTitle>
          <p className="m-0 text-[14px] text-ink-2">Anyone who can reach this address can see and change the sheet.</p>
        </Tile>
      )}
      <Keys />
    </>
  );
}

type KeyList = { keys: { id: string; name: string; last_used: number | null }[] };

function ago(ts: number | null): string {
  if (!ts) return "Never";
  const s = Date.now() / 1000 - ts;
  if (s < 120) return "Just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

/** Keys made for other apps, only to see and remove: they read the accounts, bills and spending from before the sheet. */
function Keys() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["keys"], queryFn: () => apiGet<KeyList>("keys") });
  const remove = useMutation({
    mutationFn: (id: string) => apiSend("DELETE", `keys/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["keys"] }),
  });
  if (!q.data?.keys.length) return null;
  return (
    <Tile i={2}>
      <TileTitle>Apps reading your figures</TileTitle>
      <p className="m-0 text-[14px] text-ink-2">
        These read the accounts, bills and spending from before the balance sheet, which are no longer kept up to date.
      </p>
      {q.data.keys.map((k) => (
        <Row key={k.id}>
          <span>
            {k.name}
            <span className="block text-xs text-ink-3">Last used: {ago(k.last_used)}</span>
          </span>
          <Button small disabled={remove.isPending} onClick={() => remove.mutate(k.id)}>
            Remove
          </Button>
        </Row>
      ))}
      {remove.isError && <ErrorText>{errorMessage(remove.error)}</ErrorText>}
    </Tile>
  );
}

type UpdateStatus = {
  enabled: boolean;
  channel: "nightly" | "beta" | "stable";
  current: { version: string; release: string | null; commit: string | null };
  latest: { version: string; commit: string; tag: string | null; changes: number | null } | null;
  move: "update" | "older" | null;
  available: boolean;
  checked_at: number | null;
  error: string | null;
  install: { ready: boolean; why: string | null; state: string; error: string | null; log: string[] };
};

function Updates() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({
    queryKey: ["updates"],
    queryFn: () => apiGet<UpdateStatus>("updates"),
    refetchInterval: 10_000,
  });
  const backups = useQuery({
    queryKey: ["backups"],
    queryFn: () => apiGet<{ backups: { name: string; kind: string; size: number }[] }>("backups"),
  });
  const settings = useQuery(settingsQuery);
  const set = (d: UpdateStatus) => qc.setQueryData(["updates"], d);
  const check = useMutation({ mutationFn: () => apiSend<UpdateStatus>("POST", "updates/check"), onSuccess: set });
  const channel = useMutation({
    mutationFn: (c: string) => apiSend<UpdateStatus>("PUT", "updates/channel", { channel: c }),
    onSuccess: set,
  });
  const install = useMutation({
    mutationFn: () => apiSend<UpdateStatus>("POST", "updates/install"),
    onSuccess: (d) => (set(d), toast("The update starts within a minute")),
  });
  const backup = useMutation({
    mutationFn: () => apiSend("POST", "backups"),
    onSuccess: () => (qc.invalidateQueries({ queryKey: ["backups"] }), toast("Backed up")),
  });
  const auto = useMutation({
    mutationFn: (on: boolean) => apiSend("PUT", "settings", { update_check: on }),
    onSuccess: () => qc.invalidateQueries({ queryKey: settingsQuery.queryKey }),
  });
  const u = q.data;
  return (
    <>
      <Tile i={0}>
        <TileTitle>Updates</TileTitle>
        <div className="text-[13px] text-ink-2">
          Checked every few hours. Your data is backed up before every update.
        </div>
        {u && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone={u.available ? "warn" : "good"}>
                {u.available
                  ? `UPDATE · ${u.latest?.version}`
                  : u.move === "older"
                    ? `OLDER ON ${u.channel.toUpperCase()} · ${u.latest?.version}`
                    : `UP TO DATE · ${u.current.version}`}
              </Pill>
              {u.current.release && <Pill>{u.current.release.toUpperCase()}</Pill>}
              {u.error && <span className="text-xs text-warn">{u.error}</span>}
            </div>
            <div className="tt mt-1">Channel</div>
            <Choice
              label="Channel"
              value={u.channel}
              onChange={(c) => channel.mutate(c)}
              options={[
                { value: "nightly", label: "Nightly" },
                { value: "beta", label: "Beta" },
                { value: "stable", label: "Stable" },
              ]}
            />
            <div className="text-xs text-ink-3">
              {
                {
                  nightly: "Nightly gets every change as it's merged.",
                  beta: "Beta gets each release and pre-release as it's tagged.",
                  stable: "Stable gets releases only.",
                }[u.channel]
              }
            </div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => check.mutate()} disabled={check.isPending}>
                Check now
              </Button>
              {u.move && (
                <Button
                  primary
                  disabled={!u.install.ready || ["requested", "running"].includes(u.install.state)}
                  onClick={() => install.mutate()}
                >
                  {u.install.state === "running"
                    ? "Updating…"
                    : u.install.state === "requested"
                      ? "Starting…"
                      : u.move === "update"
                        ? "Update now"
                        : "Install this version"}
                </Button>
              )}
            </div>
            {u.move && u.install.why && <div className="text-xs text-ink-3">{u.install.why}</div>}
            {u.install.log.length > 0 && (
              <pre className="mono max-h-48 overflow-auto rounded-lg bg-page p-3 text-xs text-ink-2">
                {u.install.log.join("\n")}
              </pre>
            )}
            <Row>
              <span id="upd-auto">Check for updates every few hours</span>
              <Switch
                labelledBy="upd-auto"
                checked={!!settings.data?.settings.update_check}
                onChange={(on) => auto.mutate(on)}
              />
            </Row>
          </>
        )}
        {(check.isError || channel.isError || install.isError) && (
          <ErrorText>{errorMessage(check.error ?? channel.error ?? install.error)}</ErrorText>
        )}
      </Tile>
      <Tile i={1}>
        <TileTitle
          right={
            <Button small onClick={() => backup.mutate()}>
              Back up now
            </Button>
          }
        >
          Backups · data/backups
        </TileTitle>
        {(backups.data?.backups ?? []).slice(0, 8).map((b) => (
          <Row key={b.name}>
            <span className="mono text-xs break-all">{b.name}</span>
            <span className="mono text-xs text-ink-3">
              {b.kind.toUpperCase()} · {Math.round(b.size / 1024)} KB
            </span>
          </Row>
        ))}
        {!backups.data?.backups.length && (
          <div className="text-ink-3">None yet: one is made each night at 3am, and before every update.</div>
        )}
        <div className="tt mt-2">Install or update from the command line</div>
        <pre className="mono overflow-x-auto rounded-lg bg-page px-3 py-2.5 text-xs text-ink-2">
          curl -fsSL https://raw.githubusercontent.com/KlemmyDev/WheresMyMoney/main/install.sh | bash{"\n"}bash
          install.sh --channel stable
        </pre>
        <div className="text-xs text-ink-3">
          Backups sit on the same disk as the app. Copy data/ and .env somewhere else now and then.
        </div>
      </Tile>
    </>
  );
}

/** Dark, light or the device's choice, per browser. */
function Appearance() {
  const [theme, setTheme] = useTheme();
  const themes: { value: ThemeChoice; label: string; bg: string; card: string }[] = [
    { value: "dark", label: "Dark", bg: "#0a0b12", card: "#171827" },
    { value: "light", label: "Light", bg: "#ebebe7", card: "#ffffff" },
    {
      value: "auto",
      label: "Match this device",
      bg: "linear-gradient(90deg,#0a0b12 50%,#ebebe7 50%)",
      card: "rgb(128 128 140 / 0.45)",
    },
  ];
  return (
    <>
      <Tile aria-labelledby="ap-h">
        <TileTitle id="ap-h">Appearance</TileTitle>
        <div role="radiogroup" aria-label="Theme" className="grid gap-3 sm:grid-cols-3">
          {themes.map((t) => (
            <button
              key={t.value}
              type="button"
              role="radio"
              aria-checked={theme === t.value}
              onClick={() => setTheme(t.value)}
              className={cn(
                "press flex cursor-pointer flex-col gap-2.5 rounded-[18px] border bg-tile-2 p-2.5 text-left text-[14px] font-semibold",
                theme === t.value
                  ? "border-teal text-ink shadow-[0_0_0_1px_var(--color-teal)]"
                  : "border-line text-ink-2",
              )}
            >
              <span aria-hidden className="flex h-20 gap-1.5 rounded-xl p-2.5" style={{ background: t.bg }}>
                <span className="flex-1 rounded-md" style={{ background: t.card }} />
                <span className="flex-[2] rounded-md" style={{ background: t.card }} />
              </span>
              {t.label}
            </button>
          ))}
        </div>
      </Tile>
    </>
  );
}
