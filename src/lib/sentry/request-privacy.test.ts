import assert from "node:assert/strict";
import test from "node:test";
import type { Event } from "@sentry/nextjs";
import { removePrivateRequestData } from "./request-privacy.ts";

await test("removes bodies, cookies and credentials from events and spans", () => {
  const event: Event = {
    request: {
      method: "POST",
      url: "https://example.com/api/trpc",
      data: '{"phone":"11999999999"}',
      cookies: { voucher: "11999999999" },
      headers: { cookie: "voucher=11999999999", authorization: "x", "x-signature": "x", "user-agent": "test" },
    },
    contexts: {
      trace: {
        trace_id: "1",
        span_id: "1",
        data: { "http.request.header.cookie.voucher": "11999999999", "http.method": "POST" },
      },
    },
    spans: [
      {
        trace_id: "1",
        span_id: "2",
        start_timestamp: 0,
        data: { "http.response.header.set_cookie.voucher": "11999999999" },
      },
    ],
  };

  const cleaned = removePrivateRequestData(event);
  assert.ok(!JSON.stringify(cleaned).includes("11999999999"));
  assert.deepEqual(cleaned.request, {
    method: "POST",
    url: "https://example.com/api/trpc",
    headers: { "user-agent": "test" },
  });
  assert.equal(cleaned.contexts?.trace?.data?.["http.method"], "POST");
});
