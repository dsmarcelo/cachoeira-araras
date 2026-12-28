/** Content of the voucher cookie. `phone` is null when it was saved without one. */
interface SavedVoucher {
  code: string;
  phone: string | null;
}

/** Used only on the server: the phone must not reach browser JavaScript. */
export function serializeSavedVoucher(code: string, phone: string) {
  return JSON.stringify({ code, phone });
}

/**
 * Reads the voucher cookie. Older cookies hold only the code, and a code such
 * as "1234" is valid JSON, so anything but the expected object is a plain code.
 */
export function parseSavedVoucher(
  value: string | undefined,
): SavedVoucher | null {
  const raw = value?.trim();
  if (!raw) return null;

  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "code" in parsed &&
      typeof parsed.code === "string"
    ) {
      const phone =
        "phone" in parsed && typeof parsed.phone === "string"
          ? parsed.phone
          : null;
      return { code: parsed.code, phone };
    }
  } catch {
    // Not JSON: a plain code.
  }
  return { code: raw, phone: null };
}
