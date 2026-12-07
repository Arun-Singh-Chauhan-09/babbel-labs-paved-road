// What the handlers need from the outside world. DynamoDB/EventBridge adapters implement
// these in src/adapters; tests use in-memory fakes.

import type { CompletionRecord, LessonCompletedDetail, Streak } from "./domain.ts";

export type PutResult = { created: true } | { created: false; existing: CompletionRecord };

export interface CompletionStore {
  /** Conditional put: only writes if the idempotency key is new. */
  putIfAbsent(record: CompletionRecord): Promise<PutResult>;
  markPublished(userId: string, idempotencyKey: string): Promise<void>;
}

export interface StreakStore {
  get(userId: string): Promise<Streak | undefined>;
  /** Writes only if the stored version is still expectedVersion (0 = must not exist). */
  put(userId: string, streak: Streak, expectedVersion: number): Promise<void>;
}

export class VersionConflict extends Error {
  constructor(userId: string) {
    super(`streak for ${userId} changed underneath us`);
    this.name = "VersionConflict";
  }
}

export interface EventPublisher {
  publishLessonCompleted(detail: LessonCompletedDetail): Promise<void>;
}

export interface Logger {
  info(msg: string, fields?: Record<string, unknown>): void;
  error(msg: string, fields?: Record<string, unknown>): void;
}

export const jsonLogger = (service: string): Logger => ({
  info: (msg, fields) => console.log(JSON.stringify({ level: "info", service, msg, ...fields })),
  error: (msg, fields) => console.error(JSON.stringify({ level: "error", service, msg, ...fields })),
});
