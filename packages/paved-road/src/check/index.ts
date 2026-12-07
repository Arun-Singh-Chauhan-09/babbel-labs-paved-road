import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { ALL_RULES, type Finding, type Rule, type ServiceFiles } from "./rules.ts";

export interface CheckReport {
  service: string;
  findings: Finding[];
  /** Findings hidden by a valid, unexpired exception in service.json. */
  excepted: Finding[];
}

interface ExceptionEntry {
  rule: string;
  reason: string;
  expires: string;
}

function walk(dir: string, accept: (p: string) => boolean, root: string, out: Record<string, string>): void {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "dist" || entry.startsWith(".")) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, accept, root, out);
    else if (accept(full)) out[relative(root, full).split("\\").join("/")] = readFileSync(full, "utf8");
  }
}

export function loadService(dir: string): ServiceFiles {
  const specPath = join(dir, "service.json");
  const infra: Record<string, string> = {};
  const source: Record<string, string> = {};
  walk(join(dir, "infra"), (p) => p.endsWith(".tf") || p.endsWith(".json"), dir, infra);
  walk(join(dir, "src"), (p) => p.endsWith(".ts"), dir, source);
  return {
    serviceJson: existsSync(specPath) ? readFileSync(specPath, "utf8") : undefined,
    infra,
    source,
  };
}

function parseSpec(raw: string | undefined): Record<string, unknown> | undefined {
  if (raw === undefined) return undefined;
  try {
    const v: unknown = JSON.parse(raw);
    return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

function readExceptions(spec: Record<string, unknown> | undefined): unknown[] {
  const raw = spec?.["exceptions"];
  return Array.isArray(raw) ? raw : [];
}

/**
 * Exceptions are allowed, because a paved road nobody may leave becomes a wall.
 * But each one needs a reason and an expiry date, and an expired one fails the build.
 */
function validateExceptions(raw: unknown[], today: string): { valid: ExceptionEntry[]; problems: Finding[] } {
  const valid: ExceptionEntry[] = [];
  const problems: Finding[] = [];
  for (const e of raw) {
    const x = (typeof e === "object" && e !== null ? e : {}) as Record<string, unknown>;
    const rule = typeof x["rule"] === "string" ? x["rule"] : "?";
    const reason = typeof x["reason"] === "string" ? x["reason"].trim() : "";
    const expires = typeof x["expires"] === "string" ? x["expires"] : "";
    if (!reason) {
      problems.push({ rule: "PR000", severity: "error", file: "service.json", message: `exception for ${rule} has no reason`, fix: "Say why the paved road doesn't fit here" });
    } else if (!/^\d{4}-\d{2}-\d{2}$/.test(expires)) {
      problems.push({ rule: "PR000", severity: "error", file: "service.json", message: `exception for ${rule} has no valid expires date`, fix: "Add expires: YYYY-MM-DD, at most 90 days out" });
    } else if (expires < today) {
      problems.push({ rule: "PR000", severity: "error", file: "service.json", message: `exception for ${rule} expired on ${expires}`, fix: "Fix the underlying finding, or renew the exception with the platform team" });
    } else {
      valid.push({ rule, reason, expires });
    }
  }
  return { valid, problems };
}

export function checkService(dir: string, opts: { today?: string; rules?: Rule[] } = {}): CheckReport {
  const today = opts.today ?? new Date().toISOString().slice(0, 10);
  const files = loadService(dir);
  const spec = parseSpec(files.serviceJson);
  const raw: Finding[] = [];
  for (const rule of opts.rules ?? ALL_RULES) raw.push(...rule.run({ files, spec }));

  const { valid, problems } = validateExceptions(readExceptions(spec), today);
  const excepted = raw.filter((f) => valid.some((e) => e.rule === f.rule));
  const findings = [...problems, ...raw.filter((f) => !valid.some((e) => e.rule === f.rule))];
  const name = typeof spec?.["name"] === "string" ? spec["name"] : dir;
  return { service: name, findings, excepted };
}

export function formatReport(r: CheckReport): string {
  const lines: string[] = [];
  const errors = r.findings.filter((f) => f.severity === "error").length;
  lines.push(`${errors === 0 ? "PASS" : "FAIL"}  ${r.service}  (${errors} error(s), ${r.excepted.length} excepted)`);
  for (const f of r.findings) {
    lines.push(`  ${f.severity.toUpperCase()} ${f.rule} ${f.file}: ${f.message}`);
    lines.push(`        fix: ${f.fix}`);
  }
  for (const f of r.excepted) lines.push(`  EXCEPTED ${f.rule} ${f.file}: ${f.message}`);
  return lines.join("\n");
}
