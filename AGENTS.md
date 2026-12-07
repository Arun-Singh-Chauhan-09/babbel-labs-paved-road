# Working with coding agents in this repo

Agents write a lot of the code here. A person owns every merge. These are the rules for both.

## Before an agent starts

- Give it the ADRs that apply. Most bad agent output in infra comes from missing context (it doesn't know the bus already exists, or that services must not create IAM roles), not from bad code.
- Ask for the test first. If the agent can't say how the change will be checked, the change isn't understood yet.

## What an agent must not do without a person saying so

- Widen IAM (new actions, `*` anywhere, new trust relationships)
- Change an SCP, the OIDC trust conditions, or anything in `terraform/org`
- Delete or rename a stateful resource (DynamoDB table, SQS queue). Terraform will destroy and recreate it
- Add a dependency. Every package is attack surface and a patching job
- Turn off or loosen a check (Checkov skip, `paved-road` rule, test)

## How output gets verified before it's relied on

| Layer | Catches | Runs |
|---|---|---|
| `tsc` strict (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) | wrong types, unhandled undefined | local + CI |
| `node --test` | behaviour: idempotency, retries, partial batch failure, streak rules | local + CI |
| `paved-road check` | services drifting off the road | local + CI |
| `terraform validate` + `fmt` | invalid HCL, wrong attributes | CI |
| Checkov | known-insecure AWS config | CI |
| A person reading the diff | everything a regex can't know: is this the right design? | PR |

The tools catch syntax and known patterns. The review catches plausible-looking code that is wrong, which is the failure agents are best at producing.

## What I actually caught while building this

- **Rule PR004 missed a wildcard.** The first version matched `actions = [...]` in HCL and `"Action":` in JSON files, and its tests passed. I then broke a copy of the service by hand (drill 01) with `jsonencode({ Action = "dynamodb:*" })`, which is the most common way people write inline policies in Terraform. The check said PASS. The tests only covered the cases the code was written for. Fixed, and that case is now a test.
- **Shared role, rejected.** One IAM role for both functions was the simpler option. I rejected it because the API function would then be able to read the queue. Each function now gets its own role.
- **Dual write.** Writing the completion and then publishing the event is two writes. For each `await` in the handler I asked what happens if that line throws. If the publish failed, a plain "seen this key before, return 200" would mean the event is never sent. That's why the handler has the `published` flag and drill 03.
- **Template drift.** The generated `package.json` built `src/lambda/*.ts`, but the generated service had no `src/lambda/`. The scaffold test passed because it never ran the build. The template now generates `src/lambda/api.ts`, and CI generates a fresh service on every run and runs its check and tests.

## Pull request checklist

- [ ] I can explain every line in this diff without the agent
- [ ] Tests cover the failure path, not only the happy path
- [ ] No IAM, SCP or trust change, or a person approved it
- [ ] `npm test`, `npm run typecheck`, `npm run check` pass locally
