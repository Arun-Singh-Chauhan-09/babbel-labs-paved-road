// File templates for `paved-road new`. Plain functions, no template engine: easy to read,
// easy to test, and a coding agent can change one without learning a DSL.

import type { ServiceSpec } from "./spec.ts";

export type FileMap = Record<string, string>;

export function renderService(spec: ServiceSpec, moduleSource: string): FileMap {
  return {
    "service.json": serviceJson(spec),
    "package.json": packageJson(spec),
    "README.md": readme(spec),
    "src/handler.ts": handler(spec),
    "src/lambda/api.ts": 'export { handler } from "../handler.ts";\n',
    "test/handler.test.ts": handlerTest(),
    "infra/main.tf": mainTf(spec, moduleSource),
  };
}

function serviceJson(spec: ServiceSpec): string {
  const out: Record<string, unknown> = {
    name: spec.name,
    team: spec.team,
    owner: spec.owner,
    tier: spec.tier,
  };
  if (spec.oncall !== undefined) out["oncall"] = spec.oncall;
  out["events"] = spec.events;
  out["exceptions"] = [];
  return JSON.stringify(out, null, 2) + "\n";
}

function packageJson(spec: ServiceSpec): string {
  return (
    JSON.stringify(
      {
        name: `@babbel-labs/${spec.name}`,
        private: true,
        type: "module",
        scripts: {
          test: "node --test test/*.test.ts",
          build: "esbuild src/lambda/*.ts --bundle --platform=node --target=node22 --format=esm --outdir=dist --out-extension:.js=.mjs && cd dist && zip -q package.zip *.mjs",
        },
      },
      null,
      2,
    ) + "\n"
  );
}

function readme(spec: ServiceSpec): string {
  return `# ${spec.name}

Owned by **${spec.team}** (${spec.owner}), ${spec.tier}.

Created with \`paved-road new\`. What you get without asking anyone:

- A TypeScript Lambda behind an HTTP API, with JSON logs and a \`GET /health\` route
- A DynamoDB table (on-demand, point-in-time recovery, encrypted)${spec.events ? "\n- An SQS queue with a dead-letter queue, fed by EventBridge rules you declare in `infra/main.tf`" : ""}
- Alarms on errors, throttles${spec.events ? " and DLQ depth" : ""}, routed to your team's topic
- An IAM role scoped to exactly these resources

Run \`npm test\` here, and \`npm run check\` from the repo root before you push.
`;
}

function handler(spec: ServiceSpec): string {
  return `// Entry point for the HTTP API. Keep business logic out of this file:
// put it in pure functions you can test without AWS.

export interface HttpEvent {
  routeKey: string;
  body?: string;
  headers?: Record<string, string | undefined>;
  requestContext?: { requestId?: string };
}

export interface HttpResult {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

const json = (statusCode: number, body: unknown): HttpResult => ({
  statusCode,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export async function handler(event: HttpEvent): Promise<HttpResult> {
  const requestId = event.requestContext?.requestId ?? "local";
  console.log(JSON.stringify({ level: "info", service: "${spec.name}", requestId, route: event.routeKey }));
  switch (event.routeKey) {
    case "GET /health":
      return json(200, { status: "ok", service: "${spec.name}" });
    default:
      return json(404, { error: "not_found" });
  }
}
`;
}

function handlerTest(): string {
  return `import { test } from "node:test";
import assert from "node:assert/strict";
import { handler } from "../src/handler.ts";

test("health route answers 200", async () => {
  const res = await handler({ routeKey: "GET /health" });
  assert.equal(res.statusCode, 200);
});

test("unknown route answers 404", async () => {
  const res = await handler({ routeKey: "GET /nope" });
  assert.equal(res.statusCode, 404);
});
`;
}

function mainTf(spec: ServiceSpec, moduleSource: string): string {
  const consumer = spec.events
    ? `
  # Events this service consumes from the shared bus. Each becomes an EventBridge rule
  # that delivers to the service's SQS queue (with a DLQ). Example:
  # event_patterns = {
  #   some-event = jsonencode({ source = ["babbel-labs.other-service"], "detail-type" = ["SomethingHappened"] })
  # }
  event_patterns = {}

  publishes_events = true
`
    : "";
  return `terraform {
  required_version = ">= 1.6"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.70"
    }
  }
  # Bucket, key and region are passed by the deploy workflow, per account.
  backend "s3" {}
}

variable "environment" {
  type = string
}

variable "region" {
  type    = string
  default = "eu-central-1"
}

variable "alarm_topic_arn" {
  type    = string
  default = null
}

provider "aws" {
  region = var.region
  default_tags {
    tags = {
      service    = "${spec.name}"
      team       = "${spec.team}"
      tier       = "${spec.tier}"
      managed-by = "paved-road"
    }
  }
}

module "service" {
  source = "${moduleSource}"

  name            = "${spec.name}"
  environment     = var.environment
  team            = "${spec.team}"
  tier            = "${spec.tier}"
  package_path    = "\${path.module}/../dist/package.zip"
  http_routes     = ["GET /health"]
  table_enabled   = true
  alarm_topic_arn = var.alarm_topic_arn
${consumer}}

output "api_endpoint" {
  value = module.service.api_endpoint
}
`;
}
