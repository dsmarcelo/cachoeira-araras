import type { ErrorEvent, Exception } from "@sentry/nextjs";

/**
 * Script URLs injected by third-party browsers, webviews and headless crawlers.
 *
 * Do not pass this list to `Sentry.init({ denyUrls })`: the SDK applies
 * `denyUrls` before `beforeSend` and only looks at the top frame, so it could
 * drop an event that also has one of our chunks in its stack.
 */
export const CLIENT_SENTRY_DENY_URLS = [
  /^app:\/\/navigation_performance_logger_android\b/,
  /^<obscura:bootstrap>$/,
];

const APP_CHUNK_PATH = "/_next/static/chunks/";

const SENTRY_WRAPPER_MECHANISM = "auto.browser.browserapierrors.";

const NOISE_MESSAGES = new Set([
  "Error invoking postMessage: Java object is gone",
  "Invalid call to runtime.sendMessage(). Tab not found.",
]);

// Too generic to drop by message alone: also requires the injected function.
const IFRAME_POST_MESSAGE_ERROR =
  "null is not an object (evaluating 'e.contentWindow.postMessage')";
const IFRAME_POST_MESSAGE_FUNCTION = "sendMessageToIFrames";

/**
 * Stack frames without Sentry's own event listener wrapper. Sentry wraps every
 * listener on the page, including injected ones, and the wrapper is bundled in
 * one of our chunks: it is the outermost (first) frame of the errors it reports.
 */
function getOriginFrames({ mechanism, stacktrace }: Exception) {
  const frames = stacktrace?.frames ?? [];
  return mechanism?.type?.startsWith(SENTRY_WRAPPER_MECHANISM)
    ? frames.slice(1)
    : frames;
}

/**
 * Used in the client `beforeSend` to discard known third-party browser noise.
 * Events with any frame from our own chunks, in any exception or thread, are
 * always kept, whatever their message or other frames are. Sentry's listener
 * wrapper does not count as one of our frames.
 */
export function shouldDropClientSentryEvent(event: ErrorEvent) {
  const exceptions = event.exception?.values ?? [];

  // Exceptions and threads are the only stack containers in a Sentry event.
  const hasAppChunk = [
    ...exceptions.flatMap(getOriginFrames),
    ...(event.threads?.values ?? []).flatMap(
      ({ stacktrace }) => stacktrace?.frames ?? [],
    ),
  ].some(({ filename, abs_path }) =>
    [filename, abs_path].some((path) => path?.includes(APP_CHUNK_PATH)),
  );
  if (hasAppChunk) return false;

  // Linked causes come first, so the last exception is the reported error.
  // Drop rules only look at that one: a noisy cause is not enough.
  const reported = exceptions.at(-1);
  const frames = reported?.stacktrace?.frames ?? [];

  if (
    frames.some(({ filename }) =>
      CLIENT_SENTRY_DENY_URLS.some((url) => filename && url.test(filename)),
    )
  ) {
    return true;
  }

  const message = reported?.value ?? event.message;
  if (!message) return false;

  return (
    NOISE_MESSAGES.has(message) ||
    (message === IFRAME_POST_MESSAGE_ERROR &&
      frames.some((frame) => frame.function === IFRAME_POST_MESSAGE_FUNCTION))
  );
}
