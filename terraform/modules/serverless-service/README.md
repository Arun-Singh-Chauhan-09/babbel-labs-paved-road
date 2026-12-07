# serverless-service module

The one Terraform module a product team calls. Inputs are choices (routes, events, tier);
the module decides the things teams shouldn't have to: IAM scope, encryption, log retention,
alarms, DLQs, throttling.

| Input | What it gives you |
|---|---|
| `http_routes` | HTTP API (payload v2), throttled stage, JSON access logs, 5xx alarm |
| `jwt_issuer` / `jwt_audience` | JWT authorizer on every route except `GET /health` |
| `table_enabled` | DynamoDB `pk`/`sk` table: on-demand, PITR, encryption, TTL on `expiresAt`, deletion protection for prod and tier-1 |
| `publishes_events` | `events:PutEvents` on the shared bus, for the API function only |
| `event_patterns` | EventBridge rules -> SQS inbox (DLQ after 5 tries) -> consumer Lambda with partial batch failures; DLQ and backlog alarms |
| `alarm_topic_arn` | Where alarms go. Required in prod (plan fails without it) |

Each function gets its own role. The API function can't read the queue; the consumer can't publish.

Outside this repo, pin it: `source = "git::https://github.com/<org>/babbel-labs-paved-road.git//terraform/modules/serverless-service?ref=v0.1.0"`.
`paved-road check` fails an unpinned git source (rule PR002).
