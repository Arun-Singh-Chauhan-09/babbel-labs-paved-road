import { EventBridgeClient, PutEventsCommand } from "@aws-sdk/client-eventbridge";
import { EVENT_SOURCE, EVENT_TYPE, type LessonCompletedDetail } from "../domain.ts";
import type { EventPublisher } from "../ports.ts";

const client = new EventBridgeClient({});

export function eventBridgePublisher(busName: string): EventPublisher {
  return {
    async publishLessonCompleted(detail: LessonCompletedDetail): Promise<void> {
      const out = await client.send(new PutEventsCommand({
        Entries: [{ EventBusName: busName, Source: EVENT_SOURCE, DetailType: EVENT_TYPE, Detail: JSON.stringify(detail) }],
      }));
      // PutEvents returns 200 even when an entry is rejected; the failure is in the body.
      if ((out.FailedEntryCount ?? 0) > 0) {
        const code = out.Entries?.[0]?.ErrorCode ?? "unknown";
        throw new Error(`PutEvents rejected the entry: ${code}`);
      }
    },
  };
}
