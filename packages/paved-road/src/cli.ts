#!/usr/bin/env node
// paved-road: create a service on the paved road, or check that one is still on it.
//
//   paved-road new <name> --team <team> --owner <owner> [--tier tier-2] [--oncall <rotation>] [--events]
//   paved-road check <service-dir>... [--json]

import { resolve, join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { checkService, formatReport } from "./check/index.ts";
import { writeService } from "./scaffold.ts";
import { isTier, type ServiceSpec } from "./spec.ts";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

function usage(): never {
  console.error(`usage:
  paved-road new <name> --team <team> --owner <owner> [--tier tier-1|tier-2|tier-3] [--oncall <rotation>] [--events] [--dir services]
  paved-road check <service-dir>... [--json]`);
  process.exit(2);
}

function cmdNew(argv: string[]): number {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      team: { type: "string" },
      owner: { type: "string" },
      tier: { type: "string", default: "tier-2" },
      oncall: { type: "string" },
      events: { type: "boolean", default: false },
      dir: { type: "string", default: "services" },
    },
  });
  const name = positionals[0];
  if (!name || !values.team || !values.owner) usage();
  if (!isTier(values.tier)) {
    console.error(`unknown tier ${values.tier}`);
    return 2;
  }
  const spec: ServiceSpec = { name, team: values.team, owner: values.owner, tier: values.tier, events: values.events };
  if (values.oncall !== undefined) spec.oncall = values.oncall;

  const started = performance.now();
  const dir = resolve(process.cwd(), values.dir, name);
  const result = writeService(spec, dir, REPO_ROOT);
  const ms = Math.round(performance.now() - started);
  console.log(`created ${name} in ${ms} ms:`);
  for (const f of result.files) console.log(`  ${join(values.dir, name, f)}`);
  console.log(`\nnext: cd ${join(values.dir, name)} && npm test, then open a PR. CI runs paved-road check, terraform validate and checkov.`);
  return 0;
}

function cmdCheck(argv: string[]): number {
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { json: { type: "boolean", default: false } } });
  if (positionals.length === 0) usage();
  const reports = positionals.map((d) => checkService(resolve(process.cwd(), d)));
  if (values.json) console.log(JSON.stringify(reports, null, 2));
  else console.log(reports.map(formatReport).join("\n\n"));
  return reports.some((r) => r.findings.some((f) => f.severity === "error")) ? 1 : 0;
}

const [cmd, ...rest] = process.argv.slice(2);
try {
  if (cmd === "new") process.exit(cmdNew(rest));
  else if (cmd === "check") process.exit(cmdCheck(rest));
  else usage();
} catch (err) {
  console.error(`paved-road: ${(err as Error).message}`);
  process.exit(1);
}
