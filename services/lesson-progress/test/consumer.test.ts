import { test } from "node:test";
import assert from "node:assert/strict";
import { applyCompletion } from "../src/domain.ts";
import { makeConsumer } from "../src/consumer.ts";
import { FakeStreaks, envelope, silentLog } from "./fakes.ts";

const ev = (userId: string, completedAt: string, eventId = `${userId}-${completedAt}`) =>
  envelope({ userId, lessonId: "es-a1-07", completedAt, score: 80, eventId });

test("streak rules: same day no-op, next day +1, gap resets, late event ignored", () => {
  const s1 = applyCompletion(undefined, "2026-12-01");
  assert.deepEqual(s1, { current: 1, longest: 1, lastDay: "2026-12-01", version: 1 });
  assert.equal(applyCompletion(s1, "2026-12-01"), undefined);
  const s2 = applyCompletion(s1, "2026-12-02");
  assert.equal(s2?.current, 2);
  const s3 = applyCompletion(s2, "2026-12-05");
  assert.deepEqual([s3?.current, s3?.longest], [1, 2]);
  assert.equal(applyCompletion(s3, "2026-12-04"), undefined);
});

test("month and year boundaries count as consecutive days", () => {
  const a = applyCompletion({ current: 3, longest: 3, lastDay: "2026-12-31", version: 3 }, "2027-01-01");
  assert.equal(a?.current, 4);
});

test("drill 02: the same event delivered twice does not inflate the streak", async () => {
  const streaks = new FakeStreaks();
  const consume = makeConsumer({ streaks, log: silentLog });
  const body = ev("u1", "2026-12-07T08:00:00Z", "e1");
  await consume({ Records: [{ messageId: "m1", body }] });
  const res = await consume({ Records: [{ messageId: "m1-redelivered", body }] });
  assert.deepEqual(res.batchItemFailures, []);
  assert.equal(streaks.items.get("u1")?.current, 1);
});

test("drill 04: a poison message fails alone; the rest of the batch succeeds", async () => {
  const streaks = new FakeStreaks();
  const consume = makeConsumer({ streaks, log: silentLog });
  const res = await consume({
    Records: [
      { messageId: "ok-1", body: ev("u1", "2026-12-06T08:00:00Z") },
      { messageId: "poison", body: "{not json" },
      { messageId: "ok-2", body: ev("u2", "2026-12-06T09:00:00Z") },
    ],
  });
  assert.deepEqual(res.batchItemFailures, [{ itemIdentifier: "poison" }]);
  assert.equal(streaks.items.size, 2);
});

test("a version conflict is retried via SQS, then succeeds", async () => {
  const streaks = new FakeStreaks();
  const consume = makeConsumer({ streaks, log: silentLog });
  streaks.conflictOnceFor.add("u3");
  const rec = { messageId: "m3", body: ev("u3", "2026-12-07T10:00:00Z") };
  assert.deepEqual((await consume({ Records: [rec] })).batchItemFailures, [{ itemIdentifier: "m3" }]);
  assert.deepEqual((await consume({ Records: [rec] })).batchItemFailures, []);
  assert.equal(streaks.items.get("u3")?.current, 1);
});
