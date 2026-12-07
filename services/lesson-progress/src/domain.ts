// Pure business logic for lesson-progress. No AWS here: everything is testable in milliseconds.

export interface Completion {
  userId: string;
  lessonId: string;
  /** ISO-8601 timestamp from the client. */
  completedAt: string;
  score: number;
}

export interface CompletionRecord extends Completion {
  idempotencyKey: string;
  /** False until the LessonCompleted event is on the bus. See ADR 0003. */
  published: boolean;
}

export interface Streak {
  current: number;
  longest: number;
  /** UTC day (YYYY-MM-DD) of the last completion that counted. */
  lastDay: string;
  /** Optimistic-locking version, incremented on every write. */
  version: number;
}

export const EVENT_SOURCE = "babbel-labs.lesson-progress";
export const EVENT_TYPE = "LessonCompleted";

export interface LessonCompletedDetail extends Completion {
  eventId: string;
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

export function parseCompletion(body: unknown): ParseResult<Completion> {
  if (typeof body !== "object" || body === null) return { ok: false, error: "body must be a JSON object" };
  const b = body as Record<string, unknown>;
  const { userId, lessonId, completedAt, score } = b;
  if (typeof userId !== "string" || !ID.test(userId)) return { ok: false, error: "userId is invalid" };
  if (typeof lessonId !== "string" || !ID.test(lessonId)) return { ok: false, error: "lessonId is invalid" };
  if (typeof completedAt !== "string" || Number.isNaN(Date.parse(completedAt))) return { ok: false, error: "completedAt must be an ISO timestamp" };
  if (typeof score !== "number" || !Number.isFinite(score) || score < 0 || score > 100) return { ok: false, error: "score must be 0-100" };
  return { ok: true, value: { userId, lessonId, completedAt: new Date(completedAt).toISOString(), score } };
}

/** The client's Idempotency-Key wins; otherwise the same lesson finished at the same instant is the same completion. */
export function idempotencyKey(c: Completion, header: string | undefined): string {
  const h = header?.trim();
  if (h && /^[A-Za-z0-9:_-]{8,128}$/.test(h)) return h;
  return `${c.userId}:${c.lessonId}:${c.completedAt}`;
}

export function sameCompletion(a: Completion, b: Completion): boolean {
  return a.userId === b.userId && a.lessonId === b.lessonId && a.completedAt === b.completedAt && a.score === b.score;
}

export function utcDay(iso: string): string {
  return new Date(iso).toISOString().slice(0, 10);
}

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Apply one completion to a streak. Idempotent per day, so a duplicate event
 * (EventBridge and SQS are at-least-once) can never inflate a streak.
 * Late events (older than lastDay) are ignored rather than rewriting history.
 */
export function applyCompletion(streak: Streak | undefined, day: string): Streak | undefined {
  if (!streak) return { current: 1, longest: 1, lastDay: day, version: 1 };
  if (day <= streak.lastDay) return undefined; // nothing to write
  const current = day === addDays(streak.lastDay, 1) ? streak.current + 1 : 1;
  return { current, longest: Math.max(streak.longest, current), lastDay: day, version: streak.version + 1 };
}

export function parseLessonCompletedEnvelope(raw: string): ParseResult<LessonCompletedDetail> {
  let env: unknown;
  try {
    env = JSON.parse(raw);
  } catch {
    return { ok: false, error: "not JSON" };
  }
  const e = env as Record<string, unknown>;
  if (e["source"] !== EVENT_SOURCE || e["detail-type"] !== EVENT_TYPE) return { ok: false, error: "unexpected event type" };
  const detail = e["detail"] as Record<string, unknown> | undefined;
  const parsed = parseCompletion(detail);
  if (!parsed.ok) return parsed;
  const eventId = detail?.["eventId"];
  if (typeof eventId !== "string" || eventId.length === 0) return { ok: false, error: "eventId missing" };
  return { ok: true, value: { ...parsed.value, eventId } };
}
