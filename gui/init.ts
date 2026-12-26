import plugin from "@opencode/plugin";
import ui from "@opencode/ui";

interface UsageWindow {
  id: string;
  label: string;
  usedPercent: number;
  remainingPercent: number;
  resetAt: number | null;
  windowSeconds: number | null;
  limited: boolean;
}

interface UsageSection {
  id: string;
  title: string;
  badge?: string;
  providerId?: string;
  windows: UsageWindow[];
  noteTitle?: string;
  noteBody?: string;
}

interface CachedPill {
  readonly titlebarLabel: string;
  readonly composerLabel: string;
  readonly composerTitle: string;
  readonly composerTone?: "warning" | "danger";
}

interface LoadState {
  status: "idle" | "loading" | "ready" | "error";
  attempt: number;
  sections: UsageSection[];
  updatedAt: number;
  error: string;
  pill: CachedPill;
}

const DIALOG_ID = "usage";
const MIN_AUTO_REFRESH_MS = 60_000;

// Frozen shared style objects are decoded once by Rune and reused across frames.
const S_DIALOG_ROOT = Object.freeze({ w: "full" as const });
const S_DIALOG_HEADER = Object.freeze({ title: "Usage", wrapTitle: false });
const S_DIALOG_BODY = Object.freeze({
  w: "full" as const,
  maxH: 440,
  shrink: true,
  scrollY: true,
  px: 16,
  pt: 4,
  pb: 14,
  gap: 14,
});
const S_DIVIDER = Object.freeze({ color: "border-weak" as const });
const S_FOOTER = Object.freeze({
  w: "full" as const,
  px: 16,
  py: 12,
  align: "center" as const,
  justify: "between" as const,
  gap: 8,
});
const S_UPDATED_TEXT = Object.freeze({ size: 12, color: "text-weaker" as const, noWrap: true });
const S_SECTION_COL = Object.freeze({ w: "full" as const, minW: 0, gap: 6 });
const S_SECTION_HEADER = Object.freeze({
  w: "full" as const,
  minW: 0,
  align: "center" as const,
  gap: 8,
});
const S_SECTION_TITLE = Object.freeze({
  size: 13,
  weight: "medium" as const,
  color: "text-weak" as const,
  truncate: true,
  shrink: true,
});
const S_CARD_FRAME = Object.freeze({
  direction: "col" as const,
  w: "full" as const,
  fill: "surface-1" as const,
  border: "border-weak" as const,
  borderWidth: 1,
  radius: 8,
  clip: true,
});
const S_NOTE_FRAME = Object.freeze({
  direction: "col" as const,
  w: "full" as const,
  px: 14,
  py: 12,
  gap: 4,
  fill: "surface-1" as const,
  border: "border-weak" as const,
  borderWidth: 1,
  radius: 8,
  clip: true,
});
const S_ERROR_FRAME = Object.freeze({
  direction: "col" as const,
  w: "full" as const,
  px: 14,
  py: 12,
  gap: 6,
  fill: "status-danger-bg" as const,
  border: "status-danger" as const,
  borderWidth: 1,
  radius: 8,
  clip: true,
});
const S_ROW_COL = Object.freeze({ w: "full" as const, px: 14, py: 12, gap: 8 });
const S_ROW_TOP = Object.freeze({
  w: "full" as const,
  minW: 0,
  align: "center" as const,
  justify: "between" as const,
  gap: 8,
});
const S_ROW_RIGHT = Object.freeze({ align: "center" as const, gap: 6 });
const S_ROW_LABEL = Object.freeze({
  size: 13,
  weight: "medium" as const,
  color: "text-strong" as const,
  truncate: true,
  shrink: true,
});
const S_DOT = Object.freeze({ size: 13, color: "text-weaker" as const, noWrap: true });
const S_RESET_TEXT = Object.freeze({
  size: 13,
  tabular: true,
  noWrap: true,
  color: "text-weak" as const,
});
const S_NOTE_TITLE = Object.freeze({
  w: "full" as const,
  size: 13,
  weight: "medium" as const,
  color: "text-strong" as const,
  wrap: true,
});
const S_NOTE_BODY = Object.freeze({
  w: "full" as const,
  size: 12,
  color: "text-weak" as const,
  wrap: true,
});
const S_ERROR_TEXT = Object.freeze({
  w: "full" as const,
  size: 13,
  color: "status-danger-strong" as const,
  wrap: true,
});
const S_LOADING_COL = Object.freeze({
  w: "full" as const,
  py: 24,
  gap: 10,
  align: "center" as const,
});
const S_LOADING_BAR = Object.freeze({ indeterminate: true, tone: "accent" as const, height: 4 });
const S_LOADING_TEXT = Object.freeze({ size: 13, color: "text-weak" as const });
const DEFAULT_PILL: CachedPill = Object.freeze({
  titlebarLabel: "Usage",
  composerLabel: "Usage",
  composerTitle: "Open subscription usage limits",
});
const BUILTIN_NO_RPC = new Set([
  "opencode",
  "opencode-go",
  "google-ai-plan",
  "openai",
  "anthropic",
  "google",
  "google-vertex",
  "amazon-bedrock",
  "azure",
  "openrouter",
  "xai",
  "ollama",
  "lmstudio",
  "vllm",
  "commandcode",
]);

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(Math.min(100, Math.max(0, value)) * 100) / 100;
}

function formatPercent(value: number): string {
  const rounded = clampPercent(value);
  return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(rounded < 1 ? 2 : 1)}%`;
}

function formatWindowLabel(rawKey: string): string {
  const base = rawKey.split(":", 1)[0]?.trim().toLowerCase() || rawKey.toLowerCase();
  if (base === "5h") return "5-Hour";
  if (base === "rolling") return "Rolling";
  if (base === "daily") return "Daily";
  if (base === "weekly" || base === "7d") return "Weekly";
  if (base === "monthly" || base === "30d") return "Monthly";
  return rawKey.trim() || "Quota";
}

function formatReset(resetAt: number | null, now: number): string {
  if (resetAt === null || !Number.isFinite(resetAt) || resetAt <= now) return "";
  const minsTotal = Math.max(1, Math.round((resetAt - now) / 60_000));
  const days = Math.floor(minsTotal / (24 * 60));
  const hours = Math.floor((minsTotal % (24 * 60)) / 60);
  const mins = minsTotal % 60;
  if (days > 0) return hours > 0 ? `Resets in ${days}d ${hours}h` : `Resets in ${days}d`;
  if (hours > 0) return mins > 0 ? `Resets in ${hours}h ${mins}m` : `Resets in ${hours}h`;
  return `Resets in ${mins}m`;
}

function formatUpdatedAgo(updatedAt: number, now: number): string {
  if (!updatedAt) return "";
  const secs = Math.max(0, Math.floor((now - updatedAt) / 1_000));
  if (secs < 10) return "Updated just now";
  if (secs < 60) return `Updated ${secs}s ago`;
  const mins = Math.floor(secs / 60);
  return `Updated ${mins}m ago`;
}

function barTone(usedPercent: number): "neutral" | "warning" | "danger" {
  if (usedPercent >= 95) return "danger";
  if (usedPercent >= 80) return "warning";
  return "neutral";
}

function textColorForUsage(usedPercent: number): string {
  if (usedPercent >= 95) return "status-danger";
  if (usedPercent >= 80) return "status-warning";
  return "text-base";
}

function parseProviderRpc(providerId: string, payload: any): UsageSection[] {
  const out = payload?.output ?? payload;
  if (!out || !out.ok || !out.windows || typeof out.windows !== "object") return [];
  const providerName =
    typeof out.providerName === "string" && out.providerName.trim()
      ? out.providerName.trim()
      : providerId;

  const grouped: Record<string, UsageWindow[]> = {};
  const scopeOrder: string[] = [];

  for (const [rawKey, entry] of Object.entries<any>(out.windows)) {
    const colon = rawKey.indexOf(":");
    const windowKey = colon >= 0 ? rawKey.slice(0, colon) : rawKey;
    const scopeName = colon >= 0 ? rawKey.slice(colon + 1).trim() : "";
    const used =
      typeof entry?.usedPercent === "number" && Number.isFinite(entry.usedPercent)
        ? clampPercent(entry.usedPercent)
        : typeof entry?.remainingPercent === "number" && Number.isFinite(entry.remainingPercent)
          ? clampPercent(100 - entry.remainingPercent)
          : null;
    if (used === null) continue;

    const remaining =
      typeof entry?.remainingPercent === "number" && Number.isFinite(entry.remainingPercent)
        ? clampPercent(entry.remainingPercent)
        : clampPercent(100 - used);
    const resetAt =
      typeof entry?.resetAt === "number" && Number.isFinite(entry.resetAt) && entry.resetAt > 0
        ? entry.resetAt
        : null;
    const windowSeconds =
      typeof entry?.windowSeconds === "number" && Number.isFinite(entry.windowSeconds)
        ? entry.windowSeconds
        : null;

    if (!grouped[scopeName]) {
      grouped[scopeName] = [];
      scopeOrder.push(scopeName);
    }
    grouped[scopeName].push({
      id: `${providerId}:${rawKey}`,
      label: formatWindowLabel(windowKey),
      usedPercent: used,
      remainingPercent: remaining,
      resetAt,
      windowSeconds,
      limited: used >= 100,
    });
  }

  scopeOrder.sort((a, b) => {
    const aGemini = /gemini/i.test(a) ? 0 : 1;
    const bGemini = /gemini/i.test(b) ? 0 : 1;
    if (aGemini !== bGemini) return aGemini - bGemini;
    return a.localeCompare(b);
  });

  return scopeOrder.map((scopeName) => {
    const windows = grouped[scopeName].sort(
      (a, b) => (a.windowSeconds ?? 9e15) - (b.windowSeconds ?? 9e15),
    );
    return {
      id: scopeName ? `${providerId}:${scopeName}` : providerId,
      title: scopeName ? `${providerName} — ${scopeName}` : providerName,
      providerId,
      windows,
    };
  });
}

function parseCoreLimits(coreJson: any, googleDirect: any): UsageSection[] {
  const data = coreJson?.data ?? coreJson;
  const sections: UsageSection[] = [];

  const coreGoogle = data?.google;
  if (coreGoogle?.status === "available" && typeof coreGoogle.usedPercent === "number") {
    const used = clampPercent(coreGoogle.usedPercent);
    sections.push({
      id: "google-ai-plan",
      title: "Google AI Ultra",
      providerId: "google-ai-plan",
      windows: [
        {
          id: "google-ai-plan:monthly",
          label: "Monthly allowance",
          usedPercent: used,
          remainingPercent:
            typeof coreGoogle.remainingPercent === "number"
              ? clampPercent(coreGoogle.remainingPercent)
              : clampPercent(100 - used),
          resetAt: typeof coreGoogle.resetsAt === "number" ? coreGoogle.resetsAt : null,
          windowSeconds: 30 * 86_400,
          limited: used >= 100,
        },
      ],
    });
  } else if (googleDirect?.status === "available" && typeof googleDirect.usedPercent === "number") {
    const used = clampPercent(googleDirect.usedPercent);
    sections.push({
      id: "google-ai-plan",
      title: "Google AI Ultra",
      providerId: "google-ai-plan",
      windows: [
        {
          id: "google-ai-plan:monthly",
          label: "Monthly allowance",
          usedPercent: used,
          remainingPercent:
            typeof googleDirect.remainingPercent === "number"
              ? clampPercent(googleDirect.remainingPercent)
              : clampPercent(100 - used),
          resetAt: typeof googleDirect.resetsAt === "number" ? googleDirect.resetsAt : null,
          windowSeconds: 30 * 86_400,
          limited: used >= 100,
        },
      ],
    });
  }

  const go = data?.go;
  if (go && typeof go === "object") {
    const goWindows: UsageWindow[] = [];
    const entries: Array<[string, number]> = [
      ["rolling", 5 * 3600],
      ["weekly", 7 * 86_400],
      ["monthly", 30 * 86_400],
    ];
    for (let i = 0; i < entries.length; i++) {
      const [key, secs] = entries[i];
      const item = go[key];
      if (!item || typeof item.percent !== "number") continue;
      const used = clampPercent(item.percent);
      goWindows.push({
        id: `opencode-go:${key}`,
        label: formatWindowLabel(key),
        usedPercent: used,
        remainingPercent: clampPercent(100 - used),
        resetAt: typeof item.resetsAt === "number" ? item.resetsAt : null,
        windowSeconds: secs,
        limited: item.limited === true || used >= 100,
      });
    }
    if (goWindows.length > 0) {
      sections.push({
        id: "opencode-go",
        title: "OpenCode Go",
        providerId: "opencode-go",
        windows: goWindows,
      });
    }
  }

  const workspace = data?.workspace;
  const budgets = Array.isArray(data?.budgets) ? data.budgets : [];
  if (workspace?.name) {
    sections.push({
      id: "opencode-console",
      title: "OpenCode Console",
      badge: String(workspace.name),
      providerId: "opencode",
      windows: [],
      noteTitle:
        budgets.length === 0
          ? "No budgets apply to you"
          : `${budgets.length} workspace budget${budgets.length === 1 ? "" : "s"} active`,
      noteBody: `Paid models stop only if ${workspace.name} runs out of credits.`,
    });
  }

  return sections;
}

function findTightestWindow(sections: UsageSection[]): { title: string; win: UsageWindow } | null {
  let worst: { title: string; win: UsageWindow } | null = null;
  for (let i = 0; i < sections.length; i++) {
    const section = sections[i];
    // Prefer active non-Go meters first unless Go is the only one.
    for (let j = 0; j < section.windows.length; j++) {
      const win = section.windows[j];
      if (!worst || win.usedPercent > worst.win.usedPercent) {
        worst = { title: section.title, win };
      }
    }
  }
  return worst;
}

function computeCachedPill(sections: UsageSection[]): CachedPill {
  const nonGo: UsageSection[] = [];
  for (let i = 0; i < sections.length; i++) {
    if (sections[i].id !== "opencode-go") nonGo.push(sections[i]);
  }
  const tightNonGo = findTightestWindow(nonGo);
  const titlebarLabel =
    tightNonGo && tightNonGo.win.usedPercent >= 80
      ? `${tightNonGo.win.label} ${formatPercent(tightNonGo.win.usedPercent)}`
      : "Usage";

  const target = tightNonGo ?? findTightestWindow(sections);
  if (!target) return DEFAULT_PILL;

  const rem = formatPercent(target.win.remainingPercent);
  const composerTone: "warning" | "danger" | undefined =
    target.win.usedPercent >= 95
      ? "danger"
      : target.win.usedPercent >= 80
        ? "warning"
        : undefined;
  return {
    titlebarLabel,
    composerLabel: `${target.win.label} ${rem} left`,
    composerTitle: `${target.title} — click to inspect all subscriptions`,
    ...(composerTone ? { composerTone } : {}),
  };
}

function renderSectionCard(section: UsageSection, now: number) {
  const headerChildren: any[] = [ui.text(section.title, S_SECTION_TITLE)];
  if (section.badge) {
    headerChildren.push(ui.badge({ text: section.badge, variant: "neutral" }));
  }

  let bodyNode: any;
  if (section.windows.length === 0) {
    const noteLines: any[] = [];
    if (section.noteTitle) noteLines.push(ui.text(section.noteTitle, S_NOTE_TITLE));
    if (section.noteBody) noteLines.push(ui.text(section.noteBody, S_NOTE_BODY));
    if (noteLines.length === 0) noteLines.push(ui.text("No active limits", S_NOTE_BODY));
    bodyNode = ui.frame(S_NOTE_FRAME, noteLines);
  } else {
    const rows: any[] = [];
    for (let i = 0; i < section.windows.length; i++) {
      const win = section.windows[i];
      if (i > 0) rows.push(ui.divider(S_DIVIDER));
      const resetText = formatReset(win.resetAt, now);
      const rightChildren: any[] = [
        ui.text(`${formatPercent(win.usedPercent)} used`, {
          size: 13,
          weight: "medium",
          tabular: true,
          noWrap: true,
          color: textColorForUsage(win.usedPercent),
        }),
      ];
      if (resetText) {
        rightChildren.push(ui.text("·", S_DOT));
        rightChildren.push(ui.text(resetText, S_RESET_TEXT));
      }
      rows.push(
        ui.col(S_ROW_COL, [
          ui.row(S_ROW_TOP, [
            ui.text(win.label, S_ROW_LABEL),
            ui.row(S_ROW_RIGHT, rightChildren),
          ]),
          ui.progressBar({
            w: "full",
            value: win.usedPercent,
            max: 100,
            tone: barTone(win.usedPercent),
            height: 6,
            label: `${section.title} ${win.label}: ${formatPercent(win.usedPercent)} used`,
          }),
        ]),
      );
    }
    bodyNode = ui.frame(S_CARD_FRAME, rows);
  }

  return ui.col(S_SECTION_COL, [ui.row(S_SECTION_HEADER, headerChildren), bodyNode]);
}

export default plugin.defineWindow((ctx) => {
  const Server = ctx.GetService("Server");
  const Dialog = ctx.GetService("Dialog");
  const Models = ctx.GetService("Models");
  const Store = ctx.GetService("Store");

  const showTitlebar = Store.Value<boolean>("show-titlebar", true);
  const showComposerPill = Store.Value<boolean>("show-composer-pill", true);
  const changed = ctx.CreateSignal();

  // Negative cache: remember providers that returned no `provider-usage.<id>` RPC until catalog changes.
  const missingRpcProviders = new Set<string>();

  let state: LoadState = {
    status: "idle",
    attempt: 0,
    sections: [],
    updatedAt: 0,
    error: "",
    pill: DEFAULT_PILL,
  };

  function loadAll(force: boolean) {
    if (!force && state.status === "loading") return;
    if (!force && state.updatedAt > 0 && Date.now() - state.updatedAt < MIN_AUTO_REFRESH_MS) {
      return;
    }

    const attempt = state.attempt + 1;
    if (!Server.IsLive()) {
      state = {
        status: "error",
        attempt,
        sections: state.sections,
        updatedAt: state.updatedAt,
        error: "OpenCode server is offline.",
        pill: state.pill,
      };
      changed.Fire();
      return;
    }

    state = {
      status: "loading",
      attempt,
      sections: state.sections,
      updatedAt: state.updatedAt,
      error: "",
      pill: state.pill,
    };
    changed.Fire();

    task.spawn(async () => {
      try {
        const [coreRes, aggRes] = await Promise.all([
          Server.RequestAsync("GET", "/api/experimental/usage/limits"),
          Server.RpcAsync("opencode-usage", "read", { force }),
        ]);

        if (state.attempt !== attempt) return;

        const agg = aggRes.ok ? (aggRes.json?.output ?? aggRes.json) : null;
        const hidden = new Set<string>(
          Array.isArray(agg?.hiddenProviders) ? agg.hiddenProviders : [],
        );

        const providerIds = new Set<string>();
        if (Array.isArray(agg?.providers)) {
          for (let i = 0; i < agg.providers.length; i++) {
            const id = agg.providers[i]?.id;
            if (
              typeof id === "string" &&
              id &&
              !BUILTIN_NO_RPC.has(id) &&
              !hidden.has(id) &&
              !missingRpcProviders.has(id)
            ) {
              providerIds.add(id);
            }
          }
        }
        const catalogModels = Models.List();
        for (let i = 0; i < catalogModels.length; i++) {
          const pid = catalogModels[i]?.providerId;
          if (
            typeof pid === "string" &&
            pid &&
            !BUILTIN_NO_RPC.has(pid) &&
            !hidden.has(pid) &&
            !missingRpcProviders.has(pid)
          ) {
            providerIds.add(pid);
          }
        }

        const rpcProviderList = Array.from(providerIds);
        const rpcResults = await Promise.all(
          rpcProviderList.map((pid) =>
            Server.RpcAsync(`provider-usage.${pid}`, "read", {}).then(
              (res) => ({ pid, res }),
              () => ({ pid, res: null }),
            ),
          ),
        );

        if (state.attempt !== attempt) return;

        const rpcSections: UsageSection[] = [];
        for (let i = 0; i < rpcResults.length; i++) {
          const item = rpcResults[i];
          if (!item.res || !item.res.ok) {
            if (item.res && item.res.status === 404) missingRpcProviders.add(item.pid);
            continue;
          }
          const parsed = parseProviderRpc(item.pid, item.res.json);
          for (let j = 0; j < parsed.length; j++) rpcSections.push(parsed[j]);
        }

        const coreSections = parseCoreLimits(
          coreRes.ok ? coreRes.json : undefined,
          agg?.googleDirect,
        ).filter((s) => !s.providerId || !hidden.has(s.providerId));

        // Put Google AI Ultra first, then provider RPCs (Gemini Agent etc.), then OpenCode Go & Console.
        const googleCore = coreSections.filter((s) => s.id === "google-ai-plan");
        const otherCore = coreSections.filter((s) => s.id !== "google-ai-plan");
        const combined = [...googleCore, ...rpcSections, ...otherCore];

        state = {
          status: "ready",
          attempt,
          sections: combined,
          updatedAt: Date.now(),
          error: "",
          pill: computeCachedPill(combined),
        };
        changed.Fire();
      } catch (err: any) {
        if (state.attempt !== attempt) return;
        state = {
          status: "error",
          attempt,
          sections: state.sections,
          updatedAt: state.updatedAt,
          error: err?.message ? String(err.message) : "Failed to load subscription usage.",
          pill: state.pill,
        };
        changed.Fire();
      }
    });
  }

  function openUsageModal() {
    Dialog.Open(DIALOG_ID);
    loadAll(true);
  }

  // Modal dialog matching OpenCode Desktop's native Usage modal.
  ctx.AddDialog({
    id: DIALOG_ID,
    title: "Usage",
    size: "tall",
    radius: 12,
    render: (view) => {
      const live = Server.IsLive();
      const ver = `${state.status}:${state.attempt}:${state.updatedAt}:${live}:${changed.Version()}`;
      return view.Memo("usage-dialog", ver, () => {
        const now = Date.now();
        const children: any[] = [];

        if (state.status === "loading" && state.sections.length === 0) {
          children.push(
            ui.col(S_LOADING_COL, [
              ui.progressBar(S_LOADING_BAR),
              ui.text("Loading subscription limits…", S_LOADING_TEXT),
            ]),
          );
        } else if (state.error && state.sections.length === 0) {
          children.push(ui.frame(S_ERROR_FRAME, [ui.text(state.error, S_ERROR_TEXT)]));
        } else if (state.sections.length === 0) {
          children.push(
            ui.frame(S_NOTE_FRAME, [
              ui.text("No subscription limits detected", S_NOTE_TITLE),
              ui.text(
                "Connect OpenCode Go, Google AI Ultra, or a provider plugin exposing provider-usage RPC.",
                S_NOTE_BODY,
              ),
            ]),
          );
        } else {
          for (let i = 0; i < state.sections.length; i++) {
            children.push(renderSectionCard(state.sections[i], now));
          }
        }

        const updatedLabel =
          state.status === "loading"
            ? "Refreshing…"
            : formatUpdatedAgo(state.updatedAt, now) || "Not refreshed yet";

        const footer = ui.row(S_FOOTER, [
          ui.text(updatedLabel, S_UPDATED_TEXT),
          ui.button({
            text: "Refresh",
            variant: "ghost",
            size: "small",
            loading: state.status === "loading",
            disabled: !live,
            onPress: view.Handler(() => loadAll(true)),
          }),
        ]);

        return ui.col(S_DIALOG_ROOT, [
          ui.dialogHeader(S_DIALOG_HEADER),
          ui.col(S_DIALOG_BODY, children),
          ui.divider(S_DIVIDER),
          footer,
        ]);
      });
    },
  });

  // Command palette entry, hotkey, and slash command.
  ctx.AddCommand({
    id: "open",
    title: "Usage: All subscriptions",
    description: "Show usage limits across OpenCode Go, Google AI Ultra, Gemini Agent, and plugins",
    keywords: "usage quota limits subscription gemini antigravity google ultra",
    section: "general",
    bind: "mod+shift+u",
    slash: { name: "usage-all" },
    run: () => openUsageModal(),
  });

  // Titlebar button (O(1) read from precomputed state.pill; toggleable in Settings › Plugins).
  ctx.AddTitlebarItem({
    id: "usage-button",
    alwaysInTitlebar: true,
    show: () => {
      if (!showTitlebar.Get()) return null;
      return {
        icon: "gauge",
        label: state.pill.titlebarLabel,
        title: "Subscription usage limits (Cmd+Shift+U)",
        busy: state.status === "loading" && state.sections.length === 0,
        pressed: Dialog.IsOpen(DIALOG_ID),
      };
    },
    run: () => openUsageModal(),
  });

  // Composer pill (O(1) read from precomputed state.pill; toggleable in Settings › Plugins).
  ctx.AddComposerPill({
    id: "usage-pill",
    order: 90,
    show: () => {
      if (!showComposerPill.Get()) return null;
      return {
        icon: "gauge",
        label: state.pill.composerLabel,
        title: state.pill.composerTitle,
        ...(state.pill.composerTone ? { tone: state.pill.composerTone } : {}),
      };
    },
    run: () => openUsageModal(),
  });

  // Settings › Plugins toggles.
  ctx.AddSetting({
    id: "show-titlebar",
    title: "Show Usage button in titlebar",
    description: "Display a compact Usage button in the top titlebar",
    keywords: "usage quota limits titlebar",
    render: (view) =>
      ui.switch({
        checked: showTitlebar.Get(),
        onChange: view.Handler((ev: any) => {
          showTitlebar.Set(Boolean(ev.checked));
          changed.Fire();
        }),
      }),
  });

  ctx.AddSetting({
    id: "show-composer-pill",
    title: "Show Usage pill above composer",
    description: "Display the tightest active quota window above the prompt bar",
    keywords: "usage quota limits composer pill",
    render: (view) =>
      ui.switch({
        checked: showComposerPill.Get(),
        onChange: view.Handler((ev: any) => {
          showComposerPill.Set(Boolean(ev.checked));
          changed.Fire();
        }),
      }),
  });

  // Warm initial usage snapshot once server connects; clear RPC negative cache on catalog change.
  Server.Connected.Connect((connected) => {
    if (connected) loadAll(false);
  });
  Models.Changed.Connect(() => {
    missingRpcProviders.clear();
    if (Server.IsLive() && Dialog.IsOpen(DIALOG_ID)) loadAll(false);
  });

  if (Server.IsLive()) {
    loadAll(false);
  }
});
