import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { UsagePluginConfig } from "./types.js";

export const PLUGIN_ID = "opencode-usage";
export const USAGE_AGGREGATOR_RPC_ID = "opencode-usage";

export const DEFAULT_CONFIG: UsagePluginConfig = {
  readGooglePlanDirect: false,
  extraRpcProviders: [],
  hiddenProviders: [],
};

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function parseStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

export function resolveConfigFilePath(homeDir = os.homedir()): string {
  const xdg = process.env.XDG_CONFIG_HOME?.trim();
  const base = xdg ? path.join(xdg, "opencode") : path.join(homeDir, ".config", "opencode");
  return path.join(base, "opencode-usage.json");
}

export function loadUsageConfig(options?: unknown, homeDir = os.homedir()): UsagePluginConfig {
  const filePath = resolveConfigFilePath(homeDir);
  let fileRaw: Record<string, unknown> = {};
  if (existsSync(filePath)) {
    try {
      fileRaw = asRecord(JSON.parse(readFileSync(filePath, "utf8"))) ?? {};
    } catch {
      fileRaw = {};
    }
  }
  const optionRaw = asRecord(options) ?? {};
  const merged: Record<string, unknown> = { ...fileRaw };
  for (const [key, value] of Object.entries(optionRaw)) {
    if (value !== undefined) merged[key] = value;
  }

  return {
    readGooglePlanDirect:
      typeof merged.readGooglePlanDirect === "boolean"
        ? merged.readGooglePlanDirect
        : DEFAULT_CONFIG.readGooglePlanDirect,
    extraRpcProviders: parseStrings(merged.extraRpcProviders),
    hiddenProviders: parseStrings(merged.hiddenProviders),
  };
}
