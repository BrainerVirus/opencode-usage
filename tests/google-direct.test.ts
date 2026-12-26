import { describe, expect, test } from "bun:test";
import { GoogleDirectQuotaReader, parseGoogleDirectResponse } from "../src/google-direct.js";

describe("GoogleDirectQuotaReader (opt-in)", () => {
  test("parses fraction and percent payloads and omits model shares at 0%", () => {
    const zero = parseGoogleDirectResponse(
      { usedFraction: 0, modelUsages: [{ modelId: "gemini-4-neon", sharePercent: 100 }] },
      1000,
    );
    expect(zero.status).toBe("available");
    expect(zero.usedPercent).toBe(0);
    expect(zero.models).toBeUndefined();

    const active = parseGoogleDirectResponse(
      {
        usedPercent: 34.56,
        resetTime: "2027-01-09T00:00:00Z",
        modelUsages: [{ modelId: "gemini-4-neon", sharePercent: 80 }],
      },
      1000,
    );
    expect(active.status).toBe("available");
    expect(active.usedPercent).toBe(34.6);
    expect(active.remainingPercent).toBe(65.4);
    expect(active.models).toEqual([{ modelId: "gemini-4-neon", sharePercent: 80 }]);

    const empty = parseGoogleDirectResponse({}, 1000);
    expect(empty.status).toBe("unavailable");
  });

  test("caches successful responses for 60s per credential and sends Bearer without DPoP", async () => {
    let calls = 0;
    let seenHeaders: Record<string, string> = {};
    let clock = 10_000;

    const reader = new GoogleDirectQuotaReader({
      now: () => clock,
      fetchImpl: (async (_url: string | URL | Request, init?: RequestInit) => {
        calls++;
        seenHeaders = (init?.headers ?? {}) as Record<string, string>;
        return new Response(JSON.stringify({ usedPercent: 18.4 }), { status: 200 });
      }) as typeof fetch,
    });

    const ctx = {
      app: { version: "2.6.7" },
      integration: {
        connection: {
          active: async () => ({ id: "cred-1" }),
          resolve: async () => ({ accessToken: "tok-123" }),
        },
      },
    };

    const first = await reader.read({ ctx });
    const second = await reader.read({ ctx });
    expect(first?.usedPercent).toBe(18.4);
    expect(second?.usedPercent).toBe(18.4);
    expect(calls).toBe(1);
    expect(seenHeaders.Authorization).toBe("Bearer tok-123");
    expect(seenHeaders["User-Agent"]).toBe("opencode/2.6.7");
    expect(seenHeaders.DPoP).toBeUndefined();

    clock += 61_000;
    await reader.read({ ctx });
    expect(calls).toBe(2);
  });
});
