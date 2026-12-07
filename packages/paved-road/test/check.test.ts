import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { checkService } from "../src/check/index.ts";

const GOOD_SPEC = { name: "svc-a", team: "t", owner: "@o", tier: "tier-2", events: false, exceptions: [] as unknown[] };
const GOOD_TF = `module "service" {\n  source = "../../../terraform/modules/serverless-service"\n  name = "svc-a"\n}\n`;

function fixture(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "check-"));
  for (const [p, c] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), c);
  }
  return dir;
}

function rules(files: Record<string, string>, today = "2026-12-07"): string[] {
  const dir = fixture(files);
  try {
    return checkService(dir, { today }).findings.map((f) => f.rule);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const base = (extra: Record<string, string> = {}, spec: object = GOOD_SPEC) => ({
  "service.json": JSON.stringify(spec),
  "infra/main.tf": GOOD_TF,
  ...extra,
});

test("clean service passes", () => {
  assert.deepEqual(rules(base()), []);
});

test("PR001: missing owner, and tier-1 without on-call", () => {
  assert.deepEqual(rules(base({}, { ...GOOD_SPEC, owner: "" })), ["PR001"]);
  assert.deepEqual(rules(base({}, { ...GOOD_SPEC, tier: "tier-1" })), ["PR001"]);
});

test("PR002: unpinned git source fails, pinned passes", () => {
  const tf = (src: string) => `module "service" {\n  source = "${src}"\n}\n`;
  assert.deepEqual(rules(base({ "infra/main.tf": tf("git::https://github.com/x/paved-road.git//terraform/modules/serverless-service") })), ["PR002"]);
  assert.deepEqual(rules(base({ "infra/main.tf": tf("git::https://github.com/x/paved-road.git//terraform/modules/serverless-service?ref=v1.4.0") })), []);
});

test("PR003: hand-written Lambda bypasses the road", () => {
  const extra = `resource "aws_lambda_function" "side" {\n  function_name = "x"\n}\n`;
  assert.deepEqual(rules(base({ "infra/extra.tf": extra })), ["PR003"]);
});

test("PR004: wildcard actions in HCL and in JSON policies", () => {
  const hcl = `data "aws_iam_policy_document" "p" {\n  statement {\n    actions = ["dynamodb:*"]\n    resources = ["*"]\n  }\n}\n`;
  const json = JSON.stringify({ Statement: [{ Effect: "Allow", Action: "*", Resource: "*" }] });
  assert.deepEqual(rules(base({ "infra/policy.tf": hcl })), ["PR004"]);
  assert.deepEqual(rules(base({ "infra/policy.json": json })), ["PR004"]);
  // Drill 01: the same wildcard written inside jsonencode() in HCL.
  const enc = `resource "aws_iam_role_policy" "extra" {\n  policy = jsonencode({\n    Statement = [{ Effect = "Allow", Action = "dynamodb:*", Resource = "*" }]\n  })\n}\n`;
  assert.deepEqual(rules(base({ "infra/extra.tf": enc })), ["PR004"]);
  // A wildcard *resource* with exact actions is not this rule's business (X-Ray needs it).
  const ok = `statement {\n  actions = ["xray:PutTraceSegments"]\n  resources = ["*"]\n}\n`;
  assert.deepEqual(rules(base({ "infra/xray.tf": ok })), []);
});

test("PR005: secrets in source or Terraform", () => {
  assert.deepEqual(rules(base({ "src/config.ts": `export const key = "AKIAABCDEFGHIJKLMNOP";` })), ["PR005"]);
  assert.deepEqual(rules(base({ "infra/vars.tf": `locals {\n  api_key = "sk_live_123456789"\n}\n` })), ["PR005"]);
  assert.deepEqual(rules(base({ "infra/vars.tf": `locals {\n  token = "\${var.token}"\n}\n` })), []);
});

test("exceptions need a reason and an expiry, and expire", () => {
  const extra = { "infra/extra.tf": `resource "aws_sqs_queue" "fifo" {\n  name = "x.fifo"\n}\n` };
  const exc = (e: object) => ({ ...GOOD_SPEC, exceptions: [e] });
  const valid = { rule: "PR003", reason: "module has no FIFO queue yet (issue #12)", expires: "2027-01-31" };
  assert.deepEqual(rules(base(extra, exc(valid))), []);
  assert.deepEqual(rules(base(extra, exc(valid)), "2027-02-01"), ["PR000", "PR003"]);
  assert.deepEqual(rules(base(extra, exc({ ...valid, reason: " " }))), ["PR000", "PR003"]);
});
