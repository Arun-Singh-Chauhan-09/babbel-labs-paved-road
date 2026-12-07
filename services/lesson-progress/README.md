# lesson-progress

Owned by **learning-experience** (@arun), tier-1.

Created with `paved-road new`. What you get without asking anyone:

- A TypeScript Lambda behind an HTTP API, with JSON logs and a `GET /health` route
- A DynamoDB table (on-demand, point-in-time recovery, encrypted)
- An SQS queue with a dead-letter queue, fed by EventBridge rules you declare in `infra/main.tf`
- Alarms on errors, throttles and DLQ depth, routed to your team's topic
- An IAM role scoped to exactly these resources

Run `npm test` here, and `npm run check` from the repo root before you push.
