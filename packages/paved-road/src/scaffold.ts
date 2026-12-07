import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { type ServiceSpec, validateName } from "./spec.ts";
import { type FileMap, renderService } from "./templates.ts";

export interface ScaffoldResult {
  dir: string;
  files: string[];
}

/**
 * Where the shared Terraform module lives, as seen from a service's infra/ folder.
 * Inside this monorepo it's a relative path; a team outside it would use a pinned git ref.
 */
export function moduleSourceFor(serviceDir: string, repoRoot: string): string {
  const infraDir = join(serviceDir, "infra");
  const moduleDir = join(repoRoot, "terraform", "modules", "serverless-service");
  const rel = relative(infraDir, moduleDir).split("\\").join("/");
  return rel.startsWith(".") ? rel : `./${rel}`;
}

export function planService(spec: ServiceSpec, serviceDir: string, repoRoot: string): FileMap {
  const problem = validateName(spec.name);
  if (problem) throw new Error(problem);
  if (spec.tier === "tier-1" && !spec.oncall) {
    throw new Error("tier-1 services need --oncall (where the pager goes)");
  }
  return renderService(spec, moduleSourceFor(serviceDir, repoRoot));
}

export function writeService(spec: ServiceSpec, serviceDir: string, repoRoot: string): ScaffoldResult {
  if (existsSync(serviceDir)) {
    throw new Error(`${serviceDir} already exists; refusing to overwrite`);
  }
  const files = planService(spec, serviceDir, repoRoot);
  for (const [path, content] of Object.entries(files)) {
    const full = join(serviceDir, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
  return { dir: serviceDir, files: Object.keys(files).sort() };
}
