// Entry point for the HTTP API. Keep business logic out of this file:
// put it in pure functions you can test without AWS.

export interface HttpEvent {
  routeKey: string;
  body?: string;
  headers?: Record<string, string | undefined>;
  requestContext?: { requestId?: string };
}

export interface HttpResult {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

const json = (statusCode: number, body: unknown): HttpResult => ({
  statusCode,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export async function handler(event: HttpEvent): Promise<HttpResult> {
  const requestId = event.requestContext?.requestId ?? "local";
  console.log(JSON.stringify({ level: "info", service: "lesson-progress", requestId, route: event.routeKey }));
  switch (event.routeKey) {
    case "GET /health":
      return json(200, { status: "ok", service: "lesson-progress" });
    default:
      return json(404, { error: "not_found" });
  }
}
