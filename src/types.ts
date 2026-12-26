export interface UsagePluginConfig {
  /**
   * Opt-in direct reader for OpenCode's `google-ai-plan` monthly allowance
   * (`v1alpha:getUsagePerUserQuota`) before upstream OpenCode PR #70283 merges.
   * Defaults to `false` (zero credential reads).
   */
  readonly readGooglePlanDirect: boolean;
  /** Optional extra provider IDs to probe for `provider-usage.<id>` RPC. */
  readonly extraRpcProviders: readonly string[];
  /** Provider IDs to hide from the Usage modal. */
  readonly hiddenProviders: readonly string[];
}

export interface UsageWindowItem {
  readonly id: string;
  readonly label: string;
  readonly usedPercent: number;
  readonly remainingPercent: number;
  readonly resetAt: number | null;
  readonly windowSeconds: number | null;
  readonly limited?: boolean;
}

export interface UsageSection {
  readonly id: string;
  readonly title: string;
  readonly badge?: string;
  readonly source: "opencode-core" | "provider-rpc" | "google-direct";
  readonly providerId?: string;
  readonly windows: readonly UsageWindowItem[];
  readonly note?: string;
  readonly detailUrl?: string;
}

export interface GoogleDirectModelShare {
  readonly modelId: string;
  readonly sharePercent: number;
}

export interface GoogleDirectQuota {
  readonly status: "available" | "unavailable";
  readonly usedPercent?: number;
  readonly remainingPercent?: number;
  readonly resetsAt?: number | null;
  readonly models?: readonly GoogleDirectModelShare[];
  readonly message?: string;
  readonly fetchedAt: number;
}

export interface ProviderSummary {
  readonly id: string;
  readonly name: string;
}

export interface AggregatedServerInfo {
  readonly providers: readonly ProviderSummary[];
  readonly hiddenProviders: readonly string[];
  readonly readGooglePlanDirect: boolean;
  readonly googleDirect?: GoogleDirectQuota;
  readonly fetchedAt: number;
}
