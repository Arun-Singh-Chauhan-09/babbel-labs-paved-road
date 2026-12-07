import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { moduleSourceFor, planService, writeService } from "../src/scaffold.ts";
import { checkService } from "../src/check/index.ts";
import type { ServiceSpec } from "../src/spec.ts";

const spec: ServiceSpec = { name: "vocab-review", team: "learning-experience", owner: "@arun", tier: "tier-2", events: true };

test("module source is relative from the service's infra folder", () => {
  assert.equal(moduleSourceFor("/repo/services/x", "/repo"), "../../../terraform/modules/serverless-service");
});

test("rejects bad names before writing anything", () => {
  assert.throws(() => planService({ ...spec, name: "Vocab_Review" }, "/repo/services/x", "/repo"), /not a valid service name/);
});

test("tier-1 without on-call is refused", () => {
  assert.throws(() => planService({ ...spec, tier: "tier-1" }, "/repo/services/x", "/repo"), /oncall/);
});

test("events flag adds the consumer wiring to Terraform", () => {
  const withEvents = planService(spec, "/repo/services/x", "/repo")["infra/main.tf"];
  const without = planService({ ...spec, events: false }, "/repo/services/x", "/repo")["infra/main.tf"];
  assert.match(withEvents ?? "", /event_patterns = \{\}/);
  assert.doesNotMatch(without ?? "", /event_patterns/);
});

test("a freshly generated service passes its own check", () => {
  const root = mkdtempSync(join(tmpdir(), "paved-"));
  try {
    const dir = join(root, "services", spec.name);
    writeService(spec, dir, root);
    const report = checkService(dir, { today: "2026-12-07" });
    assert.deepEqual(report.findings, []);
    assert.throws(() => writeService(spec, dir, root), /refusing to overwrite/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
