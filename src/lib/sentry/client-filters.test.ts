import assert from "node:assert/strict";
import test from "node:test";
import type { ErrorEvent, StackFrame } from "@sentry/nextjs";
import { shouldDropClientSentryEvent } from "./client-filters.ts";

const appFrame = { filename: "app:///_next/static/chunks/0example.js" };
const appAbsPathFrame = {
  filename: "app:///example",
  abs_path: "https://example.com/_next/static/chunks/0example.js",
};
const pageFrame = { filename: "app:///example" };
const androidLoggerFrame = {
  filename: "app://navigation_performance_logger_android",
};
const iframeFrame = { ...pageFrame, function: "sendMessageToIFrames" };

// The app chunk is in the second thread, so every thread has to be checked.
const appThreads = {
  values: [{ id: 1 }, { id: 2, stacktrace: { frames: [appFrame] } }],
};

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

/** An error reported by Sentry's `addEventListener` wrapper. */
function listenerErrorEvent(value: string, frames: StackFrame[]): ErrorEvent {
  return {
    type: undefined,
    exception: {
      values: [
        {
          type: "Error",
          value,
          mechanism: {
            type: "auto.browser.browserapierrors.addEventListener",
            handled: false,
          },
          stacktrace: { frames },
        },
      ],
    },
  };
}

const dropped = {
  // Real shape of CACHOEIRA-ARARAS-K and -Y: the first frame is Sentry's wrapper.
  "Android logger listener wrapped by Sentry": listenerErrorEvent(
    javaObjectGone,
    [appFrame, androidLoggerFrame, androidLoggerFrame],
  ),
  "headless crawler bootstrap": errorEvent(
    "Cannot read properties of undefined (reading 'toLowerCase')",
    [{ filename: "<obscura:bootstrap>" }, { filename: "<script>" }],
    "TypeError",
  ),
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
  "app listener wrapped by Sentry": listenerErrorEvent(javaObjectGone, [
    appFrame,
    appFrame,
    androidLoggerFrame,
  ]),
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
  "noise message with an app chunk in a thread": {
    ...errorEvent(javaObjectGone, [pageFrame]),
    threads: appThreads,
  },
  "frameless noise message with an app chunk in a thread": {
    type: undefined,
    message: tabNotFound,
    threads: appThreads,
  },
  "denied URL with an app chunk in a thread": {
    ...errorEvent("Example failure", [androidLoggerFrame]),
    threads: appThreads,
  },
  "noise message with an app chunk only in abs_path": errorEvent(
    javaObjectGone,
    [appAbsPathFrame],
  ),
  "noise message with an app chunk only in a thread abs_path": {
    ...errorEvent(javaObjectGone, [pageFrame]),
    threads: { values: [{ stacktrace: { frames: [appAbsPathFrame] } }] },
  },
  "error whose linked cause comes from the Android logger": {
    type: undefined,
    exception: {
      values: [
        {
          value: "Example cause",
          stacktrace: { frames: [androidLoggerFrame] },
        },
        { value: "Example failure", stacktrace: { frames: [pageFrame] } },
      ],
    },
  },
  "iframe postMessage error with the injected function only in a linked cause":
    {
      type: undefined,
      exception: {
        values: [
          { value: "Example cause", stacktrace: { frames: [iframeFrame] } },
          { value: iframePostMessage, stacktrace: { frames: [pageFrame] } },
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
