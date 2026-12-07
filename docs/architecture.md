# Architecture

## Accounts and guardrails

```mermaid
flowchart TB
  mgmt[Management account<br/>terraform/org]
  mgmt --> sec[Security OU<br/>log archive, audit]
  mgmt --> infra[Infrastructure OU<br/>CI artifacts, networking]
  mgmt --> prod[Workloads-Prod OU<br/>prod account]
  mgmt --> np[Workloads-NonProd OU<br/>dev, staging accounts]
  mgmt --> sb[Sandbox OU]
  scp{{SCPs: EU regions only, no root,<br/>protect CloudTrail/GuardDuty/Config,<br/>no IAM users or access keys}} -.-> sec & infra & prod & np
  gh[GitHub Actions] -- OIDC, repo + environment --> role[Deploy role per account<br/>with permissions boundary]
  role --> prod & np
```

## One service on the road (lesson-progress)

```mermaid
flowchart LR
  app[App] -- JWT --> api[HTTP API<br/>throttled, access logs]
  api --> fapi[Lambda: api<br/>Node 22, arm64]
  fapi -- conditional put --> ddb[(DynamoDB<br/>pk=USER#id)]
  fapi -- PutEvents --> bus[[EventBridge bus<br/>babbel-labs-env, 30-day archive]]
  bus -- rule: LessonCompleted --> q[SQS inbox]
  q -- batch, partial failures --> fcon[Lambda: consumer]
  fcon -- versioned put --> ddb
  q -- after 5 tries --> dlq[SQS DLQ]
  dlq -.-> alarm[Alarm -> team SNS]
  bus -. other teams' rules .-> other[Other services]
```

Everything inside the service box comes from one module call. The bus and archive come from `terraform/account-baseline`.

## The developer's path

1. `paved-road new <name> ...` writes the service (owned by the team from then on).
2. Write business logic as pure functions; test with fakes (`npm test`).
3. Open a PR: CI runs typecheck, tests, `paved-road check`, `terraform validate`, Checkov.
4. Merge, then run the deploy workflow per environment. Prod needs a reviewer on the GitHub environment.
5. Alarms go to the team's topic from day one.
