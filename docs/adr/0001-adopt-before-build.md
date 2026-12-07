# ADR 0001: Adopt before build. A CLI, a module and a check; no portal yet

**Status:** accepted

## Context
Product teams need to create and run services without a ticket to the platform team. The team is small. Anything we build, we also maintain.

## Options
| Option | For | Against |
|---|---|---|
| **Backstage** portal + templates | Service catalogue, docs, plugins | A product of its own to run and upgrade; it's worth it once there are dozens of services and teams, and we're not there yet |
| **SST / Serverless Framework** | Fast TypeScript-first serverless DX | Another state and deploy model next to the Terraform the rest of the estate uses; harder to apply org-wide guardrails |
| **AWS CDK** | TypeScript all the way down | Good fit for app teams. It still leaves a split (CDK for services, Terraform for accounts and networking) that the platform team has to bridge |
| **Projen** | Keeps generated project files in sync | Strong for libraries, but heavy for a team that just wants a service |
| **Own small CLI + one Terraform module + CI check** (chosen) | Fits tools engineers already use (npm, Terraform, GitHub Actions); ~500 lines to own | We write the generator ourselves; no UI |

## Decision
Build the thin layer only: `paved-road new` writes plain files the team owns afterwards (no runtime dependency on the platform), the Terraform module is a normal versioned module, and `paved-road check` runs in CI.

Adopted rather than built: Terraform, EventBridge, SQS, GitHub OIDC, Checkov, Node's built-in test runner and type stripping.

## Revisit when
There are more than ~20 services or the question "who owns this?" takes more than one search. Then a catalogue starts paying for itself, and `service.json` already holds the data Backstage would import.
