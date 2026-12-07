# babbel-labs-paved-road

> Personal proof-of-work project by Arun Singh Chauhan, written for the Infrastructure / DX Engineer (Platform) application at Babbel Labs. Not affiliated with or endorsed by Babbel. No Babbel code or data is used, and the service in here is invented.

**The problem:** product teams should be able to create, ship and run a new service without waiting on the platform team. This repo is a small paved road for that on AWS serverless, in TypeScript on Node 22:

```
paved-road new lesson-progress --team learning-experience --owner @arun --tier tier-1 --oncall learning-experience-primary --events
```

creates a working service in about a millisecond: TypeScript handler, tests, and one Terraform module call. The module brings Lambda, an HTTP API with JWT auth, DynamoDB, an EventBridge → SQS → Lambda consumer with a DLQ, per-function IAM and alarms. Then

```
paved-road check services/*
```

runs in CI and tells the team, with a fix for each finding, when they have left the road.

## What's in here

| Path | What it is |
|---|---|
| `packages/paved-road` | The CLI: `new` (code generator) and `check` (policy rules PR001–PR005, with time-boxed exceptions) |
| `terraform/modules/serverless-service` | The one module product teams call ([README](terraform/modules/serverless-service/README.md)) |
| `services/lesson-progress` | A real service built on the road: records lesson completions (idempotent), publishes `LessonCompleted`, keeps a learning streak |
| `terraform/org` | Multi-account layout: OUs and SCPs (EU regions only, protect CloudTrail/GuardDuty/Config, no root, no IAM users or access keys) |
| `terraform/modules/github-oidc-role` | Deploy role per repo + GitHub environment, so CI holds no AWS keys |
| `terraform/account-baseline` | Per-account shared event bus with a 30-day archive for replays |
| `docs/` | [Architecture](docs/architecture.md), [ADRs](docs/adr), [before and after](docs/before-after.md), [DLQ runbook](docs/runbook-dlq.md) |
| `drills/` | Four things I broke on purpose, and what happened |
| `AGENTS.md` | How coding agents work in this repo, and how their output gets verified |

## Run it

Needs Node 22.18+ (TypeScript runs natively with type stripping; no build step for tests).

```bash
npm install          # typescript, @types/node, AWS SDK for the adapters, esbuild
npm test             # 25 tests: CLI, rules, domain logic, drills 02-04
npm run typecheck    # strict, including the AWS SDK adapters
npm run check        # paved-road check on every service
npm run new -- my-service --team my-team --owner @me --events
```

## Design decisions worth arguing about

1. **Adopt before build.** No portal. The road is a CLI, a Terraform module and a CI check, because each of those is something a product engineer already uses. Backstage, Projen and SST were considered: [ADR 0001](docs/adr/0001-adopt-before-build.md).
2. **Serverless is the default, not the rule.** [ADR 0002](docs/adr/0002-where-serverless-stops.md) says where it stops being the right answer (long-running or steady high-throughput work, WebSockets at scale, GPU inference) and what the road offers instead.
3. **Idempotency and the dual write.** Saving a completion and publishing its event are two writes. The service stores `published=false`, publishes, then marks it published; a retry with the same key republishes. [ADR 0003](docs/adr/0003-idempotency-and-the-dual-write.md) also explains why I'd move to DynamoDB Streams + EventBridge Pipes at higher volume.
4. **Rules can be broken, with a reason and an expiry.** `service.json` can hold an exception (`rule`, `reason`, `expires`). An expired one fails CI. A road nobody may leave becomes a wall.
5. **Least privilege by construction.** One IAM role per function. The API can publish but can't read the queue; the consumer can read the queue but can't publish.

## What is tested here, and what isn't

- **Tested locally:** all TypeScript tests and the strict typecheck of the CLI, domain logic and handlers; `paved-road check` on the service, and on a broken copy (drill 01).
- **Only in CI:** typecheck of the AWS SDK adapters (`src/adapters`, `src/lambda`), `terraform fmt`/`validate` for every root and module, and Checkov. I had no Terraform or AWS SDK in the environment where I wrote this, so check the Actions tab.
- **Not deployed:** I have not applied this to a real AWS organisation. The org and OIDC code is written to be applied from a management account; the deploy workflow shows the flow.

## How this was built

With a coding agent (Claude), on purpose: that's how the role works. What I checked and changed, and the bug the agent's first version of rule PR004 missed, are in [AGENTS.md](AGENTS.md) and [drill 01](drills/01-wildcard-iam.md).
