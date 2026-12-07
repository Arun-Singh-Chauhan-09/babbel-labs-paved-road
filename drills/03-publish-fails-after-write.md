# Drill 03: the event publish fails after the completion is saved

**What I did:** made EventBridge throw (`ThrottlingException`) once, right after the completion was written to DynamoDB, then retried the same request with the same key.

**What I expected:** the first call fails with 503 (so the client retries), and the retry delivers exactly one event.

**What I saw** (`npm test`, "drill 03"):
```
ok - drill 03: publish fails after the write; the retry publishes it (no lost event)
```
- First call: `503`, item stored with `published=false`, 0 events.
- Retry: `200`, 1 event with `eventId` = the idempotency key, item now `published=true`.

**The trap this avoids:** a simple "key already exists, return 200" would answer the retry with success and never send the event. The streak would be silently wrong.

**Remaining gap and the v2 fix:** if the client gives up and never retries, the event is never sent. ADR 0003 proposes DynamoDB Streams + EventBridge Pipes, which removes the publish from the request path.
