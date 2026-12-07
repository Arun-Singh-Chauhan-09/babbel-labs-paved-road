# Drill 02: everything arrives twice

**What I did:** sent the same `POST /completions` twice with the same `Idempotency-Key` (a mobile client retrying after a timeout), and delivered the same `LessonCompleted` event to the consumer twice under different SQS message IDs (EventBridge and SQS are at-least-once).

**What I expected:** one completion, one event, and a streak of 1, not 2.

**What I saw** (`npm test`, tests named "drill 02"):
```
ok - drill 02: a retried request is a replay, not a second completion
ok - drill 02: the same event delivered twice does not inflate the streak
```
The second request returns `200 {"replay": true}` and publishes nothing. The second event computes "same day, no change" and writes nothing.

**Why it works:** the conditional put on `pk + COMPLETION#<key>` makes the API idempotent, and `applyCompletion` is idempotent per day, so consumers don't need a dedup table.
