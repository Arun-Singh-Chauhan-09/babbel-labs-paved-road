// Lambda entry point for the SQS consumer.
import { dynamoStreakStore } from "../adapters/dynamo.ts";
import { makeConsumer } from "../consumer.ts";
import { jsonLogger } from "../ports.ts";

const table = process.env["TABLE_NAME"];
if (!table) throw new Error("TABLE_NAME must be set (the paved-road module sets it)");

export const handler = makeConsumer({ streaks: dynamoStreakStore(table), log: jsonLogger("lesson-progress") });
