import type { Event } from "@sentry/nextjs";

const stackFramePattern = /^\s*at .+:\d+:\d+\)?$|^\S*@\S+:\d+:\d+$/;

/**
 * Copies an error keeping only its name, machine-readable code and stack frames.
 * Messages are dropped because Prisma validation errors print the query values,
 * and a preference id or voucher code is enough to open a customer's voucher.
 */
export function sanitizeError(error: unknown) {
  if (!(error instanceof Error)) return new Error("Non-error value thrown");

  const rawCode =
    "code" in error
      ? error.code
      : "errorCode" in error
        ? error.errorCode
        : undefined;
  const code =
    typeof rawCode === "string" && /^[A-Z][A-Z0-9_]{1,40}$/.test(rawCode)
      ? rawCode
      : undefined;

  const sanitized = new Error(
    code ? `Details removed (code ${code})` : "Details removed",
  );
  sanitized.name = error.name;

  // The message is embedded in the stack, so skip past it before picking frames.
  const stack = error.stack ?? "";
  const messageStart = stack.indexOf(error.message);
  const frames = stack
    .slice(messageStart < 0 ? 0 : messageStart + error.message.length)
    .split("\n")
    .filter((line) => stackFramePattern.test(line))
    // Browser frames of inline scripts can carry the page URL and its query.
    .map((line) => line.replace(/[?#].*?(?=:\d+:\d+\)?$)/, ""));
  sanitized.stack = [
    `${sanitized.name}: ${sanitized.message}`,
    ...frames,
  ].join("\n");

  return sanitized;
}

/**
 * Removes what the SDK attaches by itself and may hold voucher links: the query
 * string, cookies, body, router/referer headers and breadcrumbs.
 */
export function removeRequestIdentifiers(event: Event): Event {
  const userAgent = Object.entries(event.request?.headers ?? {}).find(
    ([name]) => name.toLowerCase() === "user-agent",
  );
  return {
    ...event,
    breadcrumbs: undefined,
    transaction: event.transaction?.split(/[?#]/)[0],
    request: event.request && {
      method: event.request.method,
      url: event.request.url?.split(/[?#]/)[0],
      headers: userAgent && Object.fromEntries([userAgent]),
    },
  };
}
