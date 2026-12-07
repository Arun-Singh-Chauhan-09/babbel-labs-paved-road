# ADR 0003: Idempotent completions, and the dual write to DynamoDB + EventBridge

**Status:** accepted (v1), with a planned v2

## Context
`POST /completions` must save the completion and publish `LessonCompleted`. Mobile clients retry. EventBridge and SQS deliver at least once. So every step can happen twice, and any step can fail halfway.

## Table design
Single table, every read by full key:

| pk | sk | item |
|---|---|---|
| `USER#<userId>` | `COMPLETION#<idempotencyKey>` | the completion + `published` |
| `USER#<userId>` | `STREAK` | `current`, `longest`, `lastDay`, `version` |

Partitioning by user spreads load evenly; no scans, no GSI.

## v1 (this repo)
1. Conditional put on the idempotency key (`attribute_not_exists(pk)`), with `published=false`.
2. Publish the event. 3. Mark `published=true`.
- Same key, same payload, already published: `200 replay`.
- Same key, same payload, **not** published (step 2 failed earlier): publish now. This is drill 03.
- Same key, different payload: `409`.
- Consumers are idempotent: streak updates are a no-op for a day already counted, and use optimistic locking (`version`).

**Gap:** if the client never retries after a failed publish, the event is never sent. That's acceptable for a streak, and not for money.

## v2 (when it matters)
Drop the publish from the request path: enable DynamoDB Streams on the table and route new completion items to the bus with EventBridge Pipes (transactional outbox, no code). Then the write is the only thing the API does, and delivery is guaranteed by AWS. Cost: a few hundred ms more latency to consumers, and Pipes to operate.

## Known limits
Streak days are UTC. A learner in Berlin finishing a lesson at 00:30 local time lands on the previous UTC day. The fix is to send the user's time zone with the completion. I left it out to keep the example small.
