// Paved-road rules. Each rule says what is wrong AND what to do instead, because a check
// that only says "no" sends the engineer to the platform team's Slack channel, and the whole
// point is that they don't have to wait on us.
//
// Terraform is read as text with regexes, not parsed as HCL. That is a deliberate first
// version: it catches the common mistakes cheaply. Checkov in CI is the second layer.

import { TIERS } from "../spec.ts";

export type Severity = "error" | "warn";

export interface Finding {
  rule: string;
  severity: Severity;
  file: string;
  message: string;
  fix: string;
}

export interface ServiceFiles {
  /** Raw text of service.json, or undefined if missing. */
  serviceJson: string | undefined;
  /** Path -> content, for infra/*.tf and infra/*.json */
  infra: Record<string, string>;
  /** Path -> content, for src/**\/*.ts */
  source: Record<string, string>;
}

export interface RuleContext {
  files: ServiceFiles;
  spec: Record<string, unknown> | undefined;
}

export interface Rule {
  id: string;
  title: string;
  run(ctx: RuleContext): Finding[];
}

const isNonEmptyString = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

export const ownership: Rule = {
  id: "PR001",
  title: "service.json declares owner, team and tier",
  run({ files, spec }) {
    if (files.serviceJson === undefined) {
      return [{ rule: "PR001", severity: "error", file: "service.json", message: "service.json is missing", fix: "Run `paved-road new` or add service.json with name, team, owner and tier" }];
    }
    if (spec === undefined) {
      return [{ rule: "PR001", severity: "error", file: "service.json", message: "service.json is not valid JSON", fix: "Fix the JSON syntax" }];
    }
    const out: Finding[] = [];
    for (const key of ["name", "team", "owner", "tier"]) {
      if (!isNonEmptyString(spec[key])) {
        out.push({ rule: "PR001", severity: "error", file: "service.json", message: `"${key}" is missing or empty`, fix: `Set "${key}" so alerts and cost reports reach a person` });
      }
    }
    const tier = spec["tier"];
    if (isNonEmptyString(tier) && !(TIERS as readonly string[]).includes(tier)) {
      out.push({ rule: "PR001", severity: "error", file: "service.json", message: `unknown tier "${tier}"`, fix: `Use one of ${TIERS.join(", ")}` });
    }
    if (tier === "tier-1" && !isNonEmptyString(spec["oncall"])) {
      out.push({ rule: "PR001", severity: "error", file: "service.json", message: "tier-1 service without an on-call rotation", fix: 'Add "oncall" with the rotation that gets paged' });
    }
    return out;
  },
};

const MODULE_BLOCK = /module\s+"[^"]+"\s*\{([\s\S]*?)\n\}/g;
const SOURCE = /source\s*=\s*"([^"]+)"/;

export const usesModule: Rule = {
  id: "PR002",
  title: "infra uses the serverless-service module, pinned",
  run({ files }) {
    const tf = Object.entries(files.infra).filter(([p]) => p.endsWith(".tf"));
    if (tf.length === 0) {
      return [{ rule: "PR002", severity: "error", file: "infra/", message: "no Terraform found in infra/", fix: "Add infra/main.tf that calls the serverless-service module" }];
    }
    const out: Finding[] = [];
    let found = false;
    for (const [path, text] of tf) {
      for (const m of text.matchAll(MODULE_BLOCK)) {
        const body = m[1] ?? "";
        const source = SOURCE.exec(body)?.[1];
        if (!source || !source.includes("serverless-service")) continue;
        found = true;
        if (source.startsWith("git::") && !/\?ref=v\d/.test(source)) {
          out.push({ rule: "PR002", severity: "error", file: path, message: `module source "${source}" is not pinned to a release`, fix: "Append ?ref=vX.Y.Z so a module change can't reach production unreviewed" });
        }
      }
    }
    if (!found) {
      out.push({ rule: "PR002", severity: "error", file: tf[0]![0], message: "no serverless-service module call found", fix: 'Call module "service" { source = ".../serverless-service" } instead of hand-written resources' });
    }
    return out;
  },
};

// Resources the module owns. Declaring them by hand means the service silently misses
// alarms, log retention, encryption and scoped IAM.
const OFF_ROAD = ["aws_lambda_function", "aws_apigatewayv2_api", "aws_dynamodb_table", "aws_sqs_queue", "aws_iam_role"];

export const noOffRoadResources: Rule = {
  id: "PR003",
  title: "no hand-rolled copies of what the module provides",
  run({ files }) {
    const out: Finding[] = [];
    for (const [path, text] of Object.entries(files.infra)) {
      for (const type of OFF_ROAD) {
        const re = new RegExp(`resource\\s+"${type}"\\s+"([^"]+)"`, "g");
        for (const m of text.matchAll(re)) {
          out.push({ rule: "PR003", severity: "error", file: path, message: `resource ${type}.${m[1]} bypasses the paved road`, fix: "Use the module's inputs instead; if it can't do what you need, open an issue on the module (or add a time-boxed exception)" });
        }
      }
    }
    return out;
  },
};

// Matches "*" or "service:*" in the three places an action list shows up:
//   HCL policy document:   actions = ["dynamodb:*"]
//   JSON policy file:      "Action": "dynamodb:*"
//   HCL jsonencode():      Action = "dynamodb:*"     (missed in v1, caught by drill 01)
const HCL_ACTIONS = /\b(?:not_)?actions\s*=\s*\[([^\]]*)\]/g;
const JSON_ACTION = /"?(?:Not)?Action"?\s*[:=]\s*(\[[^\]]*\]|"[^"]*")/g;
const WILDCARD = /"(\*|[a-zA-Z0-9-]+:\*)"/g;

export const noWildcardActions: Rule = {
  id: "PR004",
  title: "no wildcard IAM actions",
  run({ files }) {
    const out: Finding[] = [];
    for (const [path, text] of Object.entries(files.infra)) {
      for (const re of [HCL_ACTIONS, JSON_ACTION]) {
        for (const m of text.matchAll(re)) {
          for (const w of (m[1] ?? "").matchAll(WILDCARD)) {
            out.push({ rule: "PR004", severity: "error", file: path, message: `wildcard IAM action ${w[0]}`, fix: "List the exact actions the code calls (e.g. dynamodb:GetItem, dynamodb:PutItem); the module already grants what its resources need" });
          }
        }
      }
    }
    return out;
  },
};

const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/AKIA[0-9A-Z]{16}/, "an AWS access key id"],
  [/(?:password|secret|api_?key|token)\s*[:=]\s*"(?!\$\{)[^"\s]{8,}"/i, "a hard-coded credential"],
  [/-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/, "a private key"],
];

export const noSecrets: Rule = {
  id: "PR005",
  title: "no secrets in code or Terraform",
  run({ files }) {
    const out: Finding[] = [];
    for (const [path, text] of Object.entries({ ...files.infra, ...files.source })) {
      for (const [re, what] of SECRET_PATTERNS) {
        if (re.test(text)) {
          out.push({ rule: "PR005", severity: "error", file: path, message: `looks like ${what}`, fix: "Store it in Secrets Manager or SSM Parameter Store and pass the ARN; rotate the leaked value now" });
        }
      }
    }
    return out;
  },
};

export const ALL_RULES: Rule[] = [ownership, usesModule, noOffRoadResources, noWildcardActions, noSecrets];
