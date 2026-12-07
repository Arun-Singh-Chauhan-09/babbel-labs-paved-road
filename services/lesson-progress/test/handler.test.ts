import { test } from "node:test";
import assert from "node:assert/strict";
import { makeHandler } from "../src/handler.ts";
import { FakeBus, FakeCompletions, FakeStreaks, silentLog } from "./fakes.ts";

function setup() {
  const deps = { completions: new FakeCompletions(), streaks: new FakeStreaks(), events: new FakeBus(), log: silentLog };
  return { deps, handler: makeHandler(deps) };
}

const body = { userId: "u1", lessonId: "es-a1-07", completedAt: "2026-12-07T18:00:00Z", score: 92 };
const post = (b: unknown, key?: string) => ({
  routeKey: "POST /completions",
  body: JSON.stringify(b),
  headers: key ? { "idempotency-key": key } : {},
});

test("health route answers 200", async () => {
  const { handler } = setup();
  assert.equal((await handler({ routeKey: "GET /health" })).statusCode, 200);
});

test("unknown route answers 404", async () => {
  const { handler } = setup();
  assert.equal((await handler({ routeKey: "GET /nope" })).statusCode, 404);
});

test("rejects invalid input with a reason", async () => {
  const { handler } = setup();
  const res = await handler(post({ ...body, score: 140 }));
  assert.equal(res.statusCode, 400);
  assert.match(res.body, /score/);
});

test("records a completion once and publishes one event", async () => {
  const { handler, deps } = setup();
  assert.equal((await handler(post(body))).statusCode, 201);
  assert.equal(deps.events.published.length, 1);
  assert.equal([...deps.completions.items.values()][0]?.published, true);
});

test("drill 02: a retried request is a replay, not a second completion", async () => {
  const { handler, deps } = setup();
  await handler(post(body, "client-key-0001"));
  const again = await handler(post(body, "client-key-0001"));
  assert.equal(again.statusCode, 200);
  assert.deepEqual(JSON.parse(again.body), { idempotencyKey: "client-key-0001", replay: true });
  assert.equal(deps.events.published.length, 1);
});

test("same idempotency key with a different payload is a 409", async () => {
  const { handler } = setup();
  await handler(post(body, "client-key-0002"));
  const res = await handler(post({ ...body, score: 10 }, "client-key-0002"));
  assert.equal(res.statusCode, 409);
});

test("drill 03: publish fails after the write; the retry publishes it (no lost event)", async () => {
  const { handler, deps } = setup();
  deps.events.failNext = 1;
  const first = await handler(post(body, "client-key-0003"));
  assert.equal(first.statusCode, 503);
  assert.equal(deps.events.published.length, 0);
  assert.equal([...deps.completions.items.values()][0]?.published, false);

  const retry = await handler(post(body, "client-key-0003"));
  assert.equal(retry.statusCode, 200);
  assert.equal(deps.events.published.length, 1);
  assert.equal(deps.events.published[0]?.eventId, "client-key-0003");
  assert.equal([...deps.completions.items.values()][0]?.published, true);
});

test("streak route returns zeros for a new user", async () => {
  const { handler } = setup();
  const res = await handler({ routeKey: "GET /users/{userId}/streak", pathParameters: { userId: "nobody" } });
  assert.deepEqual(JSON.parse(res.body), { userId: "nobody", current: 0, longest: 0, lastDay: null });
});
