import type { GoogleDirectQuota, UsageSection, UsageWindowItem } from "./types.js";

export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(Math.min(100, Math.max(0, value)) * 100) / 100;
}

export function formatWindowLabel(rawKey: string): string {
  const base = rawKey.split(":", 1)[0]?.trim().toLowerCase() ?? rawKey.toLowerCase();
  switch (base) {
    case "5h":
      return "5-Hour";
    case "rolling":
      return "Rolling";
    case "daily":
      return "Daily";
    case "weekly":
    case "7d":
      return "Weekly";
    case "monthly":
    case "30d":
      return "Monthly";
    default:
      return rawKey.trim() || "Quota";
  }
}

export function formatRelativeReset(resetAt: number | null, now = Date.now()): string | undefined {
  if (resetAt === null || !Number.isFinite(resetAt) || resetAt <= now) return undefined;
  const diffMins = Math.max(1, Math.round((resetAt - now) / 60_000));
  const days = Math.floor(diffMins / (24 * 60));
  const hours = Math.floor((diffMins % (24 * 60)) / 60);
  const mins = diffMins % 60;
  if (days > 0) return hours > 0 ? `Resets in ${days}d ${hours}h` : `Resets in ${days}d`;
  if (hours > 0) return mins > 0 ? `Resets in ${hours}h ${mins}m` : `Resets in ${hours}h`;
  return `Resets in ${mins}m`;
}

export function progressTone(usedPercent: number): "neutral" | "warning" | "danger" {
  if (usedPercent >= 95) return "danger";
  if (usedPercent >= 80) return "warning";
  return "neutral";
}

/**
 * Normalizes a `provider-usage.<providerID>/read` RPC payload into grouped UI sections.
 * Keys like `5h:Gemini Models` and `weekly:Gemini Models` group into one card
 * (`Gemini Agent — Gemini Models`), matching OpenCode Desktop's grouped card layout.
 */
export function normalizeProviderRpcSections(
  providerId: string,
  payload: {
    readonly providerName?: string;
    readonly ok?: boolean;
    readonly windows?: Record<
      string,
      {
        readonly usedPercent?: number | null;
        readonly remainingPercent?: number | null;
        readonly windowSeconds?: number | null;
        readonly resetAt?: number | null;
      }
    >;
  },
): UsageSection[] {
  if (!payload.ok || !payload.windows) return [];
  const providerName = payload.providerName?.trim() || providerId;
  const grouped = new Map<string, UsageWindowItem[]>();

  for (const [rawKey, entry] of Object.entries(payload.windows)) {
    const colonIndex = rawKey.indexOf(":");
    const windowKey = colonIndex >= 0 ? rawKey.slice(0, colonIndex) : rawKey;
    const scopeName = colonIndex >= 0 ? rawKey.slice(colonIndex + 1).trim() : "";

    const used =
      typeof entry.usedPercent === "number" && Number.isFinite(entry.usedPercent)
        ? clampPercent(entry.usedPercent)
        : typeof entry.remainingPercent === "number" && Number.isFinite(entry.remainingPercent)
          ? clampPercent(100 - entry.remainingPercent)
          : null;
    if (used === null) continue;

    const remaining =
      typeof entry.remainingPercent === "number" && Number.isFinite(entry.remainingPercent)
        ? clampPercent(entry.remainingPercent)
        : clampPercent(100 - used);

    const resetAt =
      typeof entry.resetAt === "number" && Number.isFinite(entry.resetAt) && entry.resetAt > 0
        ? entry.resetAt
        : null;
    const windowSeconds =
      typeof entry.windowSeconds === "number" && Number.isFinite(entry.windowSeconds)
        ? entry.windowSeconds
        : null;

    const list = grouped.get(scopeName) ?? [];
    list.push({
      id: `${providerId}:${rawKey}`,
      label: formatWindowLabel(windowKey),
      usedPercent: used,
      remainingPercent: remaining,
      resetAt,
      windowSeconds,
      limited: used >= 100,
    });
    grouped.set(scopeName, list);
  }

  const sections: UsageSection[] = [];
  for (const [scopeName, windows] of grouped.entries()) {
    windows.sort(
      (a, b) =>
        (a.windowSeconds ?? Number.MAX_SAFE_INTEGER) - (b.windowSeconds ?? Number.MAX_SAFE_INTEGER),
    );
    sections.push({
      id: scopeName ? `${providerId}:${scopeName}` : providerId,
      title: scopeName ? `${providerName} — ${scopeName}` : providerName,
      source: "provider-rpc",
      providerId,
      windows,
    });
  }
  return sections;
}

/**
 * Normalizes OpenCode's `/api/experimental/usage/limits` payload (OpenCode Go,
 * OpenCode Console, and `data.google` once upstream PR #70283 lands) plus optional
 * opt-in `googleDirect` quota.
 */
export function normalizeCoreLimitsSections(
  coreData: Record<string, unknown> | undefined,
  googleDirect?: GoogleDirectQuota,
): UsageSection[] {
  const sections: UsageSection[] = [];

  // 1. Google AI Ultra (prefers OpenCode core `data.google` from PR #70283 when present)
  const coreGoogle = coreData?.google as
    | {
        status?: string;
        usedPercent?: number;
        remainingPercent?: number;
        resetsAt?: number | null;
      }
    | undefined;

  if (coreGoogle?.status === "available" && typeof coreGoogle.usedPercent === "number") {
    const used = clampPercent(coreGoogle.usedPercent);
    sections.push({
      id: "google-ai-plan",
      title: "Google AI Ultra",
      source: "opencode-core",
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
      source: "google-direct",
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

  // 2. OpenCode Go
  const go = coreData?.go as
    | Record<string, { percent?: number; limited?: boolean; resetsAt?: number | null } | undefined>
    | undefined;
  if (go && typeof go === "object") {
    const goWindows: UsageWindowItem[] = [];
    for (const [key, secs] of [
      ["rolling", 5 * 3600],
      ["weekly", 7 * 86_400],
      ["monthly", 30 * 86_400],
    ] as const) {
      const entry = go[key];
      if (!entry || typeof entry.percent !== "number") continue;
      const used = clampPercent(entry.percent);
      goWindows.push({
        id: `opencode-go:${key}`,
        label: formatWindowLabel(key),
        usedPercent: used,
        remainingPercent: clampPercent(100 - used),
        resetAt: typeof entry.resetsAt === "number" ? entry.resetsAt : null,
        windowSeconds: secs,
        limited: entry.limited === true || used >= 100,
      });
    }
    if (goWindows.length > 0) {
      sections.push({
        id: "opencode-go",
        title: "OpenCode Go",
        source: "opencode-core",
        providerId: "opencode-go",
        windows: goWindows,
      });
    }
  }

  // 3. OpenCode Console workspace
  const workspace = coreData?.workspace as { name?: string; usageURL?: string } | undefined;
  const budgets = Array.isArray(coreData?.budgets) ? coreData.budgets : [];
  if (workspace?.name) {
    sections.push({
      id: "opencode-console",
      title: "OpenCode Console",
      badge: workspace.name,
      source: "opencode-core",
      providerId: "opencode",
      windows: [],
      note:
        budgets.length === 0
          ? `No budgets apply to you. Paid models stop only if ${workspace.name} runs out of credits.`
          : `${budgets.length} workspace budget${budgets.length === 1 ? "" : "s"} active.`,
      detailUrl: typeof workspace.usageURL === "string" ? workspace.usageURL : undefined,
    });
  }

  return sections;
}

export function formatSectionsMarkdown(
  sections: readonly UsageSection[],
  now = Date.now(),
): string {
  if (sections.length === 0) {
    return "No subscription usage data is currently available.";
  }
  const blocks: string[] = [];
  for (const section of sections) {
    const header = section.badge
      ? `**${section.title}** (${section.badge})`
      : `**${section.title}**`;
    if (section.windows.length === 0) {
      blocks.push(`${header}\n- ${section.note ?? "No active limits"}`);
      continue;
    }
    const rows = section.windows.map((win) => {
      const reset = formatRelativeReset(win.resetAt, now);
      return `- ${win.label}: ${win.usedPercent}% used (${win.remainingPercent}% left)${reset ? ` · ${reset}` : ""}`;
    });
    blocks.push(`${header}\n${rows.join("\n")}`);
  }
  return blocks.join("\n\n");
}
