import type { Event } from "@sentry/nextjs";

const cookieAttributePattern = /^http\.(request|response)\.header\.(set_)?cookie/;

function removeCookieAttributes(data: Record<string, unknown> | undefined) {
  if (!data) return;
  for (const key of Object.keys(data)) {
    if (cookieAttributePattern.test(key)) delete data[key];
  }
}

/**
 * Removes request bodies, cookies and credentials that the SDK attaches to
 * server events and transactions, because they can hold a customer's phone.
 */
export function removePrivateRequestData<T extends Event>(event: T): T {
  if (event.request) {
    delete event.request.data;
    delete event.request.cookies;
    if (event.request.headers) {
      delete event.request.headers.authorization;
      delete event.request.headers.cookie;
      delete event.request.headers["x-signature"];
    }
  }
  removeCookieAttributes(event.contexts?.trace?.data);
  event.spans?.forEach((span) => removeCookieAttributes(span.data));
  return event;
}
