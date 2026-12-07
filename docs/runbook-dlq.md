# Runbook: `<service>-<env>-dlq-not-empty`

A message failed 5 times in the consumer and was moved to the DLQ. Nothing is lost yet: the DLQ keeps messages for 14 days.

1. **Look at one message.** SQS console → `<service>-<env>-dlq` → Poll for messages. Don't delete it.
2. **Find the error.** CloudWatch Logs Insights on `/aws/lambda/<service>-<env>-consumer`:
   `fields @timestamp, msg, err, messageId | filter level = "error" | sort @timestamp desc | limit 50`
3. **Decide:**
   - *Poison message* (`poison message: ...`): the producer sent something invalid. Tell the producing team; keep the message as evidence. Don't redrive it.
   - *Bug in the consumer:* fix it, deploy, then redrive (SQS console → Start DLQ redrive) back to the inbox.
   - *Downstream was down* (throttling, timeouts): if it's healthy again, redrive.
4. **If events are needed that were never captured:** the bus has a 30-day archive. Replay the time window to the consumer's rule after the fix.
5. Note what happened in the team channel. If it was a consumer bug, add a test for that message.
