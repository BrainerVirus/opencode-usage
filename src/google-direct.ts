import { clampPercent } from "./normalize.js";
import type { GoogleDirectModelShare, GoogleDirectQuota } from "./types.js";

const GOOGLE_QUOTA_URL = "https://generativelanguage.googleapis.com/v1alpha:getUsagePerUserQuota";
const CACHE_TTL_MS = 60_000;
const REQUEST_TIMEOUT_MS = 10_000;

interface CachedEntry {
  readonly credentialKey: string;
  readonly quota: GoogleDirectQuota;
  readonly expiresAt: number;
}

/**
 * Opt-in direct reader for OpenCode's `google-ai-plan` monthly allowance
 * before upstream OpenCode PR #70283 merges.
 *
 * Only invoked when `options.readGooglePlanDirect === true`.
 * Matches PR #70283: Bearer auth without DPoP, plain `opencode/<version>` User-Agent,
 * 60-second per-credential success cache (errors are never cached).
 */
export class GoogleDirectQuotaReader {
  #cached: CachedEntry | undefined;
  readonly #fetchImpl: typeof fetch;
  readonly #now: () => number;

  constructor(options: { readonly fetchImpl?: typeof fetch; readonly now?: () => number } = {}) {
    this.#fetchImpl = options.fetchImpl ?? fetch;
    this.#now = options.now ?? Date.now;
  }

  clear(): void {
    this.#cached = undefined;
  }

  async read(input: {
    readonly ctx: any;
    readonly force?: boolean;
  }): Promise<GoogleDirectQuota | undefined> {
    const connection = await input.ctx.integration?.connection
      ?.active?.("google-ai-plan")
      .catch(() => undefined);
    if (!connection) return undefined;

    const credentialKey = String(connection.id ?? connection.credentialID ?? "default");
    if (
      !input.force &&
      this.#cached &&
      this.#cached.credentialKey === credentialKey &&
      this.#cached.expiresAt > this.#now()
    ) {
      return this.#cached.quota;
    }

    const resolved = await input.ctx.integration?.connection
      ?.resolve?.(connection)
      .catch(() => undefined);
    const token = extractAccessToken(resolved);
    if (!token) {
      return {
        status: "unavailable",
        message: "Google AI Ultra connection has no active access token.",
        fetchedAt: this.#now(),
      };
    }

    const version =
      typeof input.ctx.app?.version === "string" && input.ctx.app.version.trim()
        ? input.ctx.app.version.trim()
        : "2.6.7";

    try {
      const response = await this.#fetchImpl(GOOGLE_QUOTA_URL, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          "User-Agent": `opencode/${version}`,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (!response.ok) {
        return {
          status: "unavailable",
          message: `Google quota endpoint returned HTTP ${response.status}.`,
          fetchedAt: this.#now(),
        };
      }

      const body = (await response.json()) as Record<string, unknown>;
      const parsed = parseGoogleDirectResponse(body, this.#now());
      if (parsed.status === "available") {
        this.#cached = {
          credentialKey,
          quota: parsed,
          expiresAt: this.#now() + CACHE_TTL_MS,
        };
      }
      return parsed;
    } catch {
      return {
        status: "unavailable",
        message: "Could not reach Google AI Ultra quota endpoint.",
        fetchedAt: this.#now(),
      };
    }
  }
}

function extractAccessToken(resolved: unknown): string | undefined {
  if (!resolved || typeof resolved !== "object") return undefined;
  const rec = resolved as Record<string, unknown>;
  for (const key of ["accessToken", "access_token", "token", "access"]) {
    const val = rec[key];
    if (typeof val === "string" && val.trim().length > 0) return val.trim();
  }
  return undefined;
}

export function parseGoogleDirectResponse(
  body: Record<string, unknown> | null | undefined,
  fetchedAt: number,
): GoogleDirectQuota {
  if (!body || typeof body !== "object" || Object.keys(body).length === 0) {
    return {
      status: "unavailable",
      message: "Google returned an empty quota response.",
      fetchedAt,
    };
  }

  // Handle both fraction (0..1) and percent (0..100) fields defensively.
  let usedPercent: number | undefined;
  let remainingPercent: number | undefined;

  const rawUsedFraction = asFiniteNumber(body.usedFraction) ?? asFiniteNumber(body.used_fraction);
  const rawRemainingFraction =
    asFiniteNumber(body.remainingFraction) ?? asFiniteNumber(body.remaining_fraction);
  const rawUsedPercent =
    asFiniteNumber(body.usedPercent) ??
    asFiniteNumber(body.used_percent) ??
    asFiniteNumber(body.usagePercentage);
  const rawRemainingPercent =
    asFiniteNumber(body.remainingPercent) ?? asFiniteNumber(body.remaining_percent);

  if (rawUsedPercent !== undefined) {
    usedPercent = roundTenth(rawUsedPercent);
  } else if (rawUsedFraction !== undefined) {
    usedPercent = roundTenth(rawUsedFraction * 100);
  } else if (rawRemainingPercent !== undefined) {
    remainingPercent = roundTenth(rawRemainingPercent);
    usedPercent = roundTenth(100 - remainingPercent);
  } else if (rawRemainingFraction !== undefined) {
    remainingPercent = roundTenth(rawRemainingFraction * 100);
    usedPercent = roundTenth(100 - remainingPercent);
  }

  if (usedPercent === undefined) {
    return {
      status: "unavailable",
      message: "Google quota response did not include a usage percentage.",
      fetchedAt,
    };
  }

  remainingPercent ??= roundTenth(100 - usedPercent);

  const resetStr =
    (typeof body.resetTime === "string" && body.resetTime) ||
    (typeof body.reset_time === "string" && body.reset_time) ||
    (typeof body.resetsAt === "string" && body.resetsAt) ||
    undefined;
  const parsedReset = resetStr ? Date.parse(resetStr) : Number.NaN;
  const resetsAt = Number.isFinite(parsedReset) && parsedReset > 0 ? parsedReset : null;

  const models: GoogleDirectModelShare[] = [];
  const rawModels = Array.isArray(body.modelUsages)
    ? body.modelUsages
    : Array.isArray(body.models)
      ? body.models
      : [];
  if (usedPercent > 0) {
    for (const item of rawModels) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const modelId =
        (typeof rec.modelId === "string" && rec.modelId) ||
        (typeof rec.model === "string" && rec.model) ||
        "";
      const share =
        asFiniteNumber(rec.sharePercent) ??
        (asFiniteNumber(rec.shareFraction) !== undefined
          ? (asFiniteNumber(rec.shareFraction) as number) * 100
          : undefined);
      if (modelId && share !== undefined && share > 0) {
        models.push({ modelId, sharePercent: roundTenth(share) });
      }
    }
  }

  return {
    status: "available",
    usedPercent,
    remainingPercent,
    resetsAt,
    ...(models.length > 0 ? { models } : {}),
    fetchedAt,
  };
}

function asFiniteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function roundTenth(value: number): number {
  return Math.round(clampPercent(value) * 10) / 10;
}
