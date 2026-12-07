// DynamoDB adapters. Single table, keyed by user:
//   pk = USER#<userId>   sk = COMPLETION#<idempotencyKey>   (one item per completion)
//   pk = USER#<userId>   sk = STREAK                        (one item per user, versioned)
// Every access is by full key, so there is no scan and no hot index. See ADR 0003.

import { ConditionalCheckFailedException, DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, PutCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import type { CompletionRecord, Streak } from "../domain.ts";
import { VersionConflict, type CompletionStore, type PutResult, type StreakStore } from "../ports.ts";

const doc = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true },
});

const userPk = (userId: string) => `USER#${userId}`;

export function dynamoCompletionStore(table: string): CompletionStore {
  return {
    async putIfAbsent(record: CompletionRecord): Promise<PutResult> {
      const key = { pk: userPk(record.userId), sk: `COMPLETION#${record.idempotencyKey}` };
      try {
        await doc.send(new PutCommand({
          TableName: table,
          Item: { ...key, ...record },
          ConditionExpression: "attribute_not_exists(pk)",
        }));
        return { created: true };
      } catch (err) {
        if (!(err instanceof ConditionalCheckFailedException)) throw err;
        const got = await doc.send(new GetCommand({ TableName: table, Key: key, ConsistentRead: true }));
        return { created: false, existing: got.Item as CompletionRecord };
      }
    },
    async markPublished(userId: string, idempotencyKey: string): Promise<void> {
      await doc.send(new UpdateCommand({
        TableName: table,
        Key: { pk: userPk(userId), sk: `COMPLETION#${idempotencyKey}` },
        UpdateExpression: "SET published = :t",
        ExpressionAttributeValues: { ":t": true },
      }));
    },
  };
}

export function dynamoStreakStore(table: string): StreakStore {
  return {
    async get(userId: string): Promise<Streak | undefined> {
      const got = await doc.send(new GetCommand({ TableName: table, Key: { pk: userPk(userId), sk: "STREAK" }, ConsistentRead: true }));
      if (!got.Item) return undefined;
      const { current, longest, lastDay, version } = got.Item as Streak;
      return { current, longest, lastDay, version };
    },
    async put(userId: string, streak: Streak, expectedVersion: number): Promise<void> {
      try {
        await doc.send(new PutCommand({
          TableName: table,
          Item: { pk: userPk(userId), sk: "STREAK", ...streak },
          ConditionExpression: expectedVersion === 0 ? "attribute_not_exists(pk)" : "version = :v",
          ...(expectedVersion === 0 ? {} : { ExpressionAttributeValues: { ":v": expectedVersion } }),
        }));
      } catch (err) {
        if (err instanceof ConditionalCheckFailedException) throw new VersionConflict(userId);
        throw err;
      }
    },
  };
}
