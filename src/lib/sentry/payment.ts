import * as Sentry from "@sentry/nextjs";

type Primitive = string | number | boolean;
type PaymentFlowContext = Record<string, unknown>;

type PaymentFlowStep =
  | "create_preference"
  | "fetch_preference"
  | "fetch_payment"
  | "payment_return"
  | "confirm_voucher"
  | "webhook";

const sensitiveKeyPattern =
  /authorization|cookie|email|name|phone|secret|signature|surname|token/i;

function stringifyPaymentContextValue(value: unknown): string {
  try {
    const serialized = JSON.stringify(value);
    return serialized ?? String(value);
  } catch {
    // Sentry context sanitization runs while handling payment errors. Never let
    // unusual metadata such as circular objects or bigint values mask the
    // original exception that we are trying to report.
    return "[unserializable]";
  }
}

function sanitizeContext(
  context?: PaymentFlowContext,
): Record<string, Primitive> {
  if (!context) return {};

  return Object.fromEntries(
    Object.entries(context).flatMap(([key, value]) => {
      if (sensitiveKeyPattern.test(key)) return [];

      if (
        typeof value === "string" ||
        typeof value === "number" ||
        typeof value === "boolean"
      ) {
        return [[key, value]];
      }

      if (value === null) {
        return [[key, "null"]];
      }

      if (value instanceof Date) {
        return [[key, value.toISOString()]];
      }

      // Avoid default `[object Object]` stringification in Sentry tags. JSON is
      // more useful during payment debugging and still passes through the
      // sensitive-key filter above before anything is attached to an event.
      return [[key, stringifyPaymentContextValue(value)]];
    }),
  );
}

function applyPaymentFlowScope(
  scope: Sentry.Scope,
  step: PaymentFlowStep,
  context?: PaymentFlowContext,
) {
  const safeContext = sanitizeContext(context);

  scope.setTag("payment.provider", "mercadopago");
  scope.setTag("payment.flow_step", step);
  scope.setContext("payment_flow", safeContext);

  for (const [key, value] of Object.entries(safeContext)) {
    scope.setTag(`payment.${key}`, value);
  }
}

/** Reports a payment error. Never throws, so it is safe in recovery paths. */
export function capturePaymentFlowException(
  error: unknown,
  step: PaymentFlowStep,
  context?: PaymentFlowContext,
) {
  try {
    Sentry.withScope((scope) => {
      applyPaymentFlowScope(scope, step, context);
      Sentry.captureException(error);
    });
  } catch {
    console.error(`Failed to report payment error at step "${step}"`);
  }
}

/**
 * Waits up to two seconds for queued events to be sent, before a serverless
 * response ends and the runtime may be frozen. Never rejects.
 */
export async function flushPaymentFlowEvents() {
  try {
    await Sentry.flush(2000);
  } catch {
    console.error("Failed to flush payment events");
  }
}

export function capturePaymentFlowMessage(
  message: string,
  step: PaymentFlowStep,
  context?: PaymentFlowContext,
  level: Sentry.SeverityLevel = "warning",
) {
  Sentry.withScope((scope) => {
    applyPaymentFlowScope(scope, step, context);
    scope.setLevel(level);
    Sentry.captureMessage(message);
  });
}

export async function startPaymentFlowSpan<T>(
  step: PaymentFlowStep,
  description: string,
  context: PaymentFlowContext | undefined,
  callback: () => Promise<T>,
): Promise<T> {
  return Sentry.startSpan(
    {
      name: `payment.${step}`,
      op: "payment.flow",
      attributes: {
        ...sanitizeContext(context),
        description,
      },
    },
    callback,
  );
}
