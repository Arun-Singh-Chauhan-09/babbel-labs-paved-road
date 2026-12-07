import { test } from "node:test";
import assert from "node:assert/strict";
import { handler } from "../src/handler.ts";

test("health route answers 200", async () => {
  const res = await handler({ routeKey: "GET /health" });
  assert.equal(res.statusCode, 200);
});

test("unknown route answers 404", async () => {
  const res = await handler({ routeKey: "GET /nope" });
  assert.equal(res.statusCode, 404);
});
