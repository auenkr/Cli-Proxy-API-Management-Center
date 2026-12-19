/** API-equivalent cost report (USD) aggregated hourly by provider and model. */

import { apiClient } from './client';

export interface UsageCostTokens {
  input: number;
  cache_read: number;
  cache_write: number;
  output: number;
  reasoning: number;
}

export interface UsageCostCosts {
  input: number;
  cache_read: number;
  cache_write: number;
  output: number;
  total: number;
}

export interface UsageCostReport {
  provider_options: string[];
  key_options: Record<string, string>;
  since: number;
  until: number;
  requests: number;
  tokens: UsageCostTokens;
  costs: UsageCostCosts;
  cache_savings: number;
  unpriced_tokens: number;
  hourly: Array<{
    hour: number;
    total: number;
    by_provider: Record<string, number>;
    tokens_by_provider: Record<string, number>;
  }>;
  models: Array<{
    provider: string;
    model: string;
    requests: number;
    tokens: UsageCostTokens;
    costs: UsageCostCosts;
    priced: boolean;
    share: number;
  }>;
  providers: Array<{
    provider: string;
    requests: number;
    tokens: UsageCostTokens;
    costs: UsageCostCosts;
  }>;
  /** Per client API key; only the configured name and a short fingerprint are exposed. */
  api_keys?: Array<{
    name: string;
    fingerprint: string;
    requests: number;
    tokens: UsageCostTokens;
    costs: UsageCostCosts;
    share: number;
  }>;
}

export const usageCostApi = {
  get: (days: number, provider = '', keyId = '') =>
    apiClient.get<UsageCostReport>('/observability/usage/cost', {
      params: { days, provider: provider || undefined, key_id: keyId || undefined },
      timeout: 15 * 1000,
    }),
};
