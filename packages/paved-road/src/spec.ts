// The contract between a service and the platform. One small file, owned by the service team.

export const TIERS = ["tier-1", "tier-2", "tier-3"] as const;
export type Tier = (typeof TIERS)[number];

export interface RuleException {
  rule: string;
  reason: string;
  /** ISO date (YYYY-MM-DD). Exceptions must expire so they get looked at again. */
  expires: string;
}

export interface ServiceSpec {
  name: string;
  team: string;
  owner: string;
  tier: Tier;
  /** Required for tier-1: where the pager goes. */
  oncall?: string;
  /** Does the service publish/consume domain events on the shared EventBridge bus? */
  events: boolean;
  exceptions?: RuleException[];
}

const NAME = /^[a-z][a-z0-9-]{2,38}[a-z0-9]$/;

export function validateName(name: string): string | undefined {
  if (!NAME.test(name)) {
    return `"${name}" is not a valid service name: use 4-40 lowercase letters, digits and dashes, starting with a letter`;
  }
  if (name.includes("--")) return `"${name}" has a double dash`;
  return undefined;
}

export function isTier(value: string): value is Tier {
  return (TIERS as readonly string[]).includes(value);
}
