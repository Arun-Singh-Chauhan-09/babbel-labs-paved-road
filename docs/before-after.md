# Before and after

Measured on this repo, for `lesson-progress`. It's a demo, so this compares effort and risk for one service, not a team's real lead time.

| | Without the road (write it yourself) | With the road |
|---|---|---|
| Terraform the team writes | 31 resources: 2 functions with log groups, roles, policies and 2 alarms each; table; HTTP API, stage, access logs, integration, authorizer, 3 routes, permission, 5xx alarm; inbox, DLQ, rule, target, queue policy, event source mapping, 2 queue alarms | One module call (~25 lines of inputs) |
| IAM decisions | Every action and resource ARN, per function | None. Scoped by the module, checked by PR004 |
| Easy to forget | DLQ, partial batch failure, log retention, PITR, deletion protection, throttling, alarm routing, `published` flag | Defaults in the module; prod plan fails without an alarm topic |
| Time from idea to a checked service skeleton | Hours to days, plus a platform review | `paved-road new`: ~1 ms to write the files; `check` + tests: under a second |
| Platform team in the loop | Reviews each new service's IAM and infra | Reviews the module and the rules once; teams only come to us for exceptions |

How I'd measure it in a real org: time from "new repo" to first deploy, and the number of platform tickets per new service, before and after rollout.
