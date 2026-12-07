// SQS consumer: LessonCompleted events (EventBridge -> SQS -> here) update the user's streak.
// Reports partial batch failures, so one bad message is retried (and, after 5 tries, lands in
// the DLQ) without re-running the good ones.

import { applyCompletion, parseLessonCompletedEnvelope, utcDay } from "./domain.ts";
import { VersionConflict, type Logger, type StreakStore } from "./ports.ts";

export interface SqsRecord {
  messageId: string;
  body: string;
}

export interface SqsBatchResponse {
  batchItemFailures: Array<{ itemIdentifier: string }>;
}

export function makeConsumer(deps: { streaks: StreakStore; log: Logger }) {
  async function processOne(rec: SqsRecord): Promise<void> {
    const parsed = parseLessonCompletedEnvelope(rec.body);
    if (!parsed.ok) throw new Error(`poison message: ${parsed.error}`);
    const { userId, completedAt, eventId } = parsed.value;
    const current = await deps.streaks.get(userId);
    const next = applyCompletion(current, utcDay(completedAt));
    if (!next) {
      deps.log.info("no streak change", { eventId, userId });
      return;
    }
    await deps.streaks.put(userId, next, current?.version ?? 0);
    deps.log.info("streak updated", { eventId, userId, current: next.current });
  }

  return async function handler(event: { Records: SqsRecord[] }): Promise<SqsBatchResponse> {
    const failures: SqsBatchResponse["batchItemFailures"] = [];
    // Sequential on purpose: two events for the same user in one batch must not race each other.
    for (const rec of event.Records) {
      try {
        await processOne(rec);
      } catch (err) {
        const kind = err instanceof VersionConflict ? "conflict, will retry" : "failed";
        deps.log.error(`message ${kind}`, { messageId: rec.messageId, err: String(err) });
        failures.push({ itemIdentifier: rec.messageId });
      }
    }
    return { batchItemFailures: failures };
  };
}
