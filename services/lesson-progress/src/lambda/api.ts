// Lambda entry point for the HTTP API. Wires real adapters into the handler.
import { dynamoCompletionStore, dynamoStreakStore } from "../adapters/dynamo.ts";
import { eventBridgePublisher } from "../adapters/eventbridge.ts";
import { makeHandler } from "../handler.ts";
import { jsonLogger } from "../ports.ts";

const table = process.env["TABLE_NAME"];
const bus = process.env["EVENT_BUS_NAME"];
if (!table || !bus) throw new Error("TABLE_NAME and EVENT_BUS_NAME must be set (the paved-road module sets both)");

export const handler = makeHandler({
  completions: dynamoCompletionStore(table),
  streaks: dynamoStreakStore(table),
  events: eventBridgePublisher(bus),
  log: jsonLogger("lesson-progress"),
});
