// In-memory fakes with the same semantics as the DynamoDB adapters (conditional writes,
// version checks), plus switches to inject the failures the drills need.

import type { CompletionRecord, LessonCompletedDetail, Streak } from "../src/domain.ts";
import { VersionConflict, type CompletionStore, type EventPublisher, type Logger, type PutResult, type StreakStore } from "../src/ports.ts";

export class FakeCompletions implements CompletionStore {
  items = new Map<string, CompletionRecord>();
  async putIfAbsent(r: CompletionRecord): Promise<PutResult> {
    const k = `${r.userId}|${r.idempotencyKey}`;
    const existing = this.items.get(k);
    if (existing) return { created: false, existing: { ...existing } };
    this.items.set(k, { ...r });
    return { created: true };
  }
  async markPublished(userId: string, key: string): Promise<void> {
    const r = this.items.get(`${userId}|${key}`);
    if (r) r.published = true;
  }
}

export class FakeStreaks implements StreakStore {
  items = new Map<string, Streak>();
  /** Simulate another writer bumping the version between our get and put. */
  conflictOnceFor = new Set<string>();
  async get(userId: string): Promise<Streak | undefined> {
    const s = this.items.get(userId);
    return s ? { ...s } : undefined;
  }
  async put(userId: string, s: Streak, expectedVersion: number): Promise<void> {
    if (this.conflictOnceFor.delete(userId)) throw new VersionConflict(userId);
    const stored = this.items.get(userId)?.version ?? 0;
    if (stored !== expectedVersion) throw new VersionConflict(userId);
    this.items.set(userId, { ...s });
  }
}

export class FakeBus implements EventPublisher {
  published: LessonCompletedDetail[] = [];
  failNext = 0;
  async publishLessonCompleted(d: LessonCompletedDetail): Promise<void> {
    if (this.failNext > 0) {
      this.failNext--;
      throw new Error("EventBridge: ThrottlingException");
    }
    this.published.push(d);
  }
}

export const silentLog: Logger = { info: () => {}, error: () => {} };

export function envelope(detail: object): string {
  return JSON.stringify({ source: "babbel-labs.lesson-progress", "detail-type": "LessonCompleted", detail });
}
