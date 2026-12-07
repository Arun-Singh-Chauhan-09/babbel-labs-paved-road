# Drill 04: one poison message in a batch

**What I did:** sent a batch of three SQS messages to the consumer: valid, `{not json`, valid.

**What I expected:** the two valid ones are processed once; only the bad one is returned for retry.

**What I saw** (`npm test`, "drill 04"):
```
ok - drill 04: a poison message fails alone; the rest of the batch succeeds
```
The handler returned `{"batchItemFailures":[{"itemIdentifier":"poison"}]}` and wrote both streaks.

**In AWS:** the event source mapping has `ReportBatchItemFailures`, so only that message becomes visible again. After `maxReceiveCount = 5` it moves to the DLQ, the `dlq-not-empty` alarm fires to the owning team, and [the runbook](../docs/runbook-dlq.md) says what to do.

**Without partial batch failures** (the Lambda default), the whole batch would be retried, the two good messages processed again, and one bad message would hold up nine good ones.
