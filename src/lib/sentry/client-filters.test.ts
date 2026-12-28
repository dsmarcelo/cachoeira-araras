import assert from "node:assert/strict";
import test from "node:test";
import type { ErrorEvent, StackFrame } from "@sentry/nextjs";
import { shouldDropClientSentryEvent } from "./client-filters.ts";

const appFrame = { filename: "app:///_next/static/chunks/0example.js" };
const pageFrame = { filename: "app:///example" };
const androidLoggerFrame = {
  filename: "app://navigation_performance_logger_android",
};
const iframeFrame = { ...pageFrame, function: "sendMessageToIFrames" };

const javaObjectGone = "Error invoking postMessage: Java object is gone";
const tabNotFound = "Invalid call to runtime.sendMessage(). Tab not found.";
const iframePostMessage =
  "null is not an object (evaluating 'e.contentWindow.postMessage')";

function errorEvent(
  value: string,
  frames: StackFrame[] = [],
  type = "Error",
): ErrorEvent {
  return {
    type: undefined,
    exception: { values: [{ type, value, stacktrace: { frames } }] },
  };
}

const dropped = {
  "Android navigation performance logger": errorEvent("Example failure", [
    androidLoggerFrame,
  ]),
  "Android webview bridge gone": errorEvent(javaObjectGone, [pageFrame]),
  "injected iframe messaging": errorEvent(
    iframePostMessage,
    [iframeFrame],
    "TypeError",
  ),
  "extension tab not found": errorEvent(tabNotFound),
  "noise reported as a plain message": {
    type: undefined,
    message: tabNotFound,
  },
} satisfies Record<string, ErrorEvent>;

for (const [name, event] of Object.entries(dropped)) {
  await test(`drops ${name}`, () => {
    assert.equal(shouldDropClientSentryEvent(event), true);
  });
}

const kept = {
  "app chunk error": errorEvent("Example failure", [appFrame]),
  "app chunk error with the Android logger on top": errorEvent(
    "Example failure",
    [appFrame, androidLoggerFrame],
  ),
  "app chunk error with a webview bridge message": errorEvent(javaObjectGone, [
    appFrame,
    pageFrame,
  ]),
  "app chunk error with a tab not found message": errorEvent(tabNotFound, [
    appFrame,
  ]),
  "app chunk error with injected iframe messaging": errorEvent(
    iframePostMessage,
    [appFrame, iframeFrame],
  ),
  "noise whose linked cause comes from an app chunk": {
    type: undefined,
    exception: {
      values: [
        { value: "Example cause", stacktrace: { frames: [appFrame] } },
        { value: javaObjectGone, stacktrace: { frames: [pageFrame] } },
      ],
    },
  },
  "iframe postMessage error without the injected function": errorEvent(
    iframePostMessage,
    [pageFrame],
    "TypeError",
  ),
  AbortError: errorEvent("The operation was aborted.", [], "AbortError"),
  "toLowerCase error": errorEvent(
    "Cannot read properties of undefined (reading 'toLowerCase')",
    [pageFrame],
    "TypeError",
  ),
  "redacted Server Components error": errorEvent(
    "An error occurred in the Server Components render. The specific message is omitted in production builds to avoid leaking sensitive details.",
  ),
  "event without exception or message": { type: undefined },
} satisfies Record<string, ErrorEvent>;

for (const [name, event] of Object.entries(kept)) {
  await test(`keeps ${name}`, () => {
    assert.equal(shouldDropClientSentryEvent(event), false);
  });
}
