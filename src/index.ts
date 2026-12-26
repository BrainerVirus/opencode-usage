import { Plugin } from "@opencode/plugin";
import { loadUsageConfig, PLUGIN_ID, USAGE_AGGREGATOR_RPC_ID } from "./config.js";
import { GoogleDirectQuotaReader } from "./google-direct.js";
import { formatSectionsMarkdown, normalizeCoreLimitsSections } from "./normalize.js";
import type { AggregatedServerInfo, ProviderSummary } from "./types.js";

export const OPENCODE_USAGE_RPC = {
  id: USAGE_AGGREGATOR_RPC_ID,
  methods: {
    read: {
      input: {
        type: "object",
        additionalProperties: false,
        properties: {
          force: { type: "boolean" },
        },
      },
      output: {
        type: "object",
        additionalProperties: true,
        required: ["providers", "hiddenProviders", "readGooglePlanDirect", "fetchedAt"],
        properties: {
          providers: {
            type: "array",
            items: {
              type: "object",
              required: ["id", "name"],
              properties: {
                id: { type: "string" },
                name: { type: "string" },
              },
            },
          },
          hiddenProviders: { type: "array", items: { type: "string" } },
          readGooglePlanDirect: { type: "boolean" },
          googleDirect: { type: "object" },
          fetchedAt: { type: "number" },
        },
      },
    },
  },
  events: {},
} as const;

async function listActiveProviders(
  ctx: any,
  extraIds: readonly string[],
): Promise<ProviderSummary[]> {
  const seen = new Map<string, ProviderSummary>();
  try {
    const listed = await ctx.provider?.list?.();
    const items = Array.isArray(listed?.data) ? listed.data : Array.isArray(listed) ? listed : [];
    for (const item of items) {
      if (!item || typeof item !== "object") continue;
      const id = typeof item.id === "string" ? item.id.trim() : "";
      if (!id) continue;
      const name = typeof item.name === "string" && item.name.trim() ? item.name.trim() : id;
      seen.set(id, { id, name });
    }
  } catch {
    // Ignore provider list read errors.
  }

  for (const extra of extraIds) {
    if (!seen.has(extra)) seen.set(extra, { id: extra, name: extra });
  }
  return [...seen.values()];
}

export default Plugin.define({
  id: PLUGIN_ID,
  async setup(ctx) {
    const config = loadUsageConfig(ctx.options);
    const googleReader = new GoogleDirectQuotaReader();

    const readServerInfo = async (force = false): Promise<AggregatedServerInfo> => {
      const providers = await listActiveProviders(ctx, config.extraRpcProviders);
      const googleDirect = config.readGooglePlanDirect
        ? await googleReader.read({ ctx, force })
        : undefined;
      return {
        providers,
        hiddenProviders: config.hiddenProviders,
        readGooglePlanDirect: config.readGooglePlanDirect,
        ...(googleDirect ? { googleDirect } : {}),
        fetchedAt: Date.now(),
      };
    };

    if (typeof ctx.rpc?.register === "function") {
      await ctx.rpc.register(OPENCODE_USAGE_RPC, {
        read: async (input: { force?: boolean } | undefined) =>
          readServerInfo(input?.force === true),
      });
    }

    if (typeof ctx.tool?.transform === "function") {
      await ctx.tool.transform((editor: any) => {
        editor.add({
          name: "usage_limits",
          description:
            "Check active subscription usage limits across connected OpenCode providers (Google AI Ultra direct when enabled, OpenCode Go/Console, and provider plugins).",
          input: {
            type: "object",
            properties: {
              forceRefresh: { type: "boolean" },
            },
            additionalProperties: false,
          },
          execute: async (input: Record<string, unknown>) => {
            const info = await readServerInfo(input.forceRefresh === true);
            const sections = normalizeCoreLimitsSections(undefined, info.googleDirect);
            const providerList = info.providers.map((p) => p.id).join(", ");
            const text =
              sections.length > 0
                ? formatSectionsMarkdown(sections)
                : `Active providers discovered: ${providerList || "none"}. Open the Desktop Usage modal (Cmd+Shift+U) or run /limits to inspect all subscription meters.`;
            return { content: text };
          },
        });
      });
    }

    if (typeof ctx.command?.transform === "function") {
      await ctx.command.transform((editor: any) => {
        editor.add({
          name: "limits",
          description:
            "Show subscription usage status (open the Desktop Usage modal with Cmd+Shift+U)",
          execute: async ({ sessionID }: { sessionID: string }) => {
            const info = await readServerInfo(true);
            const sections = normalizeCoreLimitsSections(undefined, info.googleDirect);
            const summary =
              sections.length > 0
                ? formatSectionsMarkdown(sections)
                : `Active providers: ${info.providers.map((p) => p.name).join(", ") || "none"}. Press Cmd+Shift+U (or click Usage in the titlebar) to view all live subscription meters in OpenCode Desktop.`;
            await ctx.session.synthetic({
              sessionID,
              text: summary,
            });
          },
        });
      });
    }

    const abortEvents = new AbortController();
    if (typeof ctx.event?.subscribe === "function") {
      void (async () => {
        const stream = ctx.event.subscribe({
          types: ["credential.updated", "credential.switched"],
          signal: abortEvents.signal,
        });
        for await (const event of stream) {
          if (event.data?.integrationID === "google-ai-plan") {
            googleReader.clear();
          }
        }
      })().catch(() => {});
    }

    return () => {
      abortEvents.abort();
      googleReader.clear();
    };
  },
});
