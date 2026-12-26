import { describe, expect, test } from "bun:test";
import {
  formatRelativeReset,
  formatSectionsMarkdown,
  normalizeCoreLimitsSections,
  normalizeProviderRpcSections,
  progressTone,
} from "../src/normalize.js";

describe("opencode-usage normalization", () => {
  test("groups provider-usage.<id> RPC windows by scope (Gemini vs Claude/GPT)", () => {
    const sections = normalizeProviderRpcSections("gemini-agent", {
      providerName: "Gemini Agent",
      ok: true,
      windows: {
        "weekly:Gemini Models": {
          usedPercent: 0.01,
          remainingPercent: 99.99,
          windowSeconds: 604800,
          resetAt: 1798896299000,
        },
        "5h:Gemini Models": {
          usedPercent: 0.02,
          remainingPercent: 99.98,
          windowSeconds: 18000,
          resetAt: 1798309499000,
        },
        "5h:Claude and GPT models": {
          usedPercent: 0.13,
          remainingPercent: 99.87,
          windowSeconds: 18000,
          resetAt: null,
        },
      },
    });

    expect(sections.length).toBe(2);
    expect(sections[0]?.title).toBe("Gemini Agent — Gemini Models");
    // 5-Hour sorted before Weekly
    expect(sections[0]?.windows.map((w) => w.label)).toEqual(["5-Hour", "Weekly"]);
    expect(sections[1]?.title).toBe("Gemini Agent — Claude and GPT models");
    expect(sections[1]?.windows[0]?.usedPercent).toBe(0.13);
  });

  test("prefers OpenCode core data.google over googleDirect when #70283 lands", () => {
    const sections = normalizeCoreLimitsSections(
      {
        google: { status: "available", usedPercent: 22.5, remainingPercent: 77.5, resetsAt: null },
        go: {
          rolling: { percent: 0, limited: false, resetsAt: 1798310110208 },
          monthly: { percent: 100, limited: true, resetsAt: 1798824570000 },
        },
        workspace: { name: "Default", usageURL: "https://opencode.ai/console/default" },
        budgets: [],
      },
      {
        status: "available",
        usedPercent: 99,
        remainingPercent: 1,
        resetsAt: null,
        fetchedAt: Date.now(),
      },
    );

    expect(sections[0]?.id).toBe("google-ai-plan");
    expect(sections[0]?.source).toBe("opencode-core");
    expect(sections[0]?.windows[0]?.usedPercent).toBe(22.5);
    expect(sections[1]?.id).toBe("opencode-go");
    expect(sections[1]?.windows[1]?.limited).toBe(true);
    expect(sections[2]?.id).toBe("opencode-console");
    expect(sections[2]?.badge).toBe("Default");
  });

  test("falls back to opt-in googleDirect when OpenCode core has no data.google", () => {
    const sections = normalizeCoreLimitsSections(
      { workspace: { name: "Default" }, budgets: [] },
      {
        status: "available",
        usedPercent: 14.2,
        remainingPercent: 85.8,
        resetsAt: null,
        fetchedAt: Date.now(),
      },
    );

    expect(sections[0]?.id).toBe("google-ai-plan");
    expect(sections[0]?.source).toBe("google-direct");
    expect(sections[0]?.windows[0]?.usedPercent).toBe(14.2);
  });

  test("matches OpenCode Desktop threshold tones and relative reset formatting", () => {
    expect(progressTone(0)).toBe("neutral");
    expect(progressTone(79.9)).toBe("neutral");
    expect(progressTone(80)).toBe("warning");
    expect(progressTone(94.9)).toBe("warning");
    expect(progressTone(95)).toBe("danger");
    expect(progressTone(100)).toBe("danger");

    const now = Date.parse("2026-12-26T12:00:00Z");
    expect(formatRelativeReset(Date.parse("2026-12-26T16:59:00Z"), now)).toBe("Resets in 4h 59m");
    expect(formatRelativeReset(Date.parse("2026-12-28T02:00:00Z"), now)).toBe("Resets in 1d 14h");
    expect(formatRelativeReset(null, now)).toBeUndefined();

    const md = formatSectionsMarkdown(
      normalizeCoreLimitsSections({
        go: { rolling: { percent: 12, resetsAt: Date.parse("2026-12-26T15:00:00Z") } },
      }),
      now,
    );
    expect(md).toContain("**OpenCode Go**");
    expect(md).toContain("Rolling: 12% used (88% left) · Resets in 3h");
  });
});
