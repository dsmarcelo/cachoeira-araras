/** Content of a single saved voucher entry in the browser cookie. */
export interface SavedVoucher {
  code: string;
  phone: string | null;
}

export const MAX_SAVED_VOUCHERS = 10;

interface SavedVoucherCookieV2 {
  v: 2;
  items: SavedVoucher[];
}

function normalizeCode(code: string) {
  return code.trim().toLowerCase();
}

function sanitizeEntries(entries: SavedVoucher[]): SavedVoucher[] {
  const seen = new Set<string>();
  const result: SavedVoucher[] = [];

  for (const entry of entries) {
    const code = normalizeCode(entry.code);
    if (!code || seen.has(code)) continue;
    seen.add(code);
    result.push({ code, phone: entry.phone });
    if (result.length >= MAX_SAVED_VOUCHERS) break;
  }

  return result;
}

/** Used only on the server: the phone must not reach browser JavaScript. */
export function serializeSavedVoucher(code: string, phone: string) {
  return JSON.stringify({ code, phone });
}

/** Serializes multiple saved vouchers for the httpOnly cookie. */
export function serializeSavedVouchers(vouchers: SavedVoucher[]): string {
  const payload: SavedVoucherCookieV2 = {
    v: 2,
    items: sanitizeEntries(vouchers),
  };
  return JSON.stringify(payload);
}

/**
 * Reads all saved vouchers from the cookie.
 * Supports:
 * - v2 format: `{ v: 2, items: [{ code, phone }, ...] }`
 * - v1 format: `{ code, phone }`
 * - legacy plain string: `"a1b2"` (treated as `{ code, phone: null }`)
 */
export function parseSavedVouchers(value: string | undefined): SavedVoucher[] {
  const raw = value?.trim();
  if (!raw) return [];

  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null) {
      if (
        "v" in parsed &&
        parsed.v === 2 &&
        "items" in parsed &&
        Array.isArray(parsed.items)
      ) {
        const rawItems: unknown[] = parsed.items;
        const items: SavedVoucher[] = [];
        for (const item of rawItems) {
          if (
            typeof item === "object" &&
            item !== null &&
            "code" in item &&
            typeof item.code === "string" &&
            item.code.trim().length > 0
          ) {
            const phone =
              "phone" in item && typeof item.phone === "string"
                ? item.phone
                : null;
            items.push({ code: item.code, phone });
          }
        }
        return sanitizeEntries(items);
      }

      if ("code" in parsed && typeof parsed.code === "string") {
        const phone =
          "phone" in parsed && typeof parsed.phone === "string"
            ? parsed.phone
            : null;
        return [{ code: parsed.code, phone }];
      }
    }
  } catch {
    // Not JSON: a plain code.
  }

  return [{ code: raw, phone: null }];
}

/**
 * Reads the primary saved voucher from the cookie (most recent entry).
 * Older cookies hold only the code, and a code such as "1234" is valid JSON,
 * so anything but the expected object is treated as a plain code.
 */
export function parseSavedVoucher(
  value: string | undefined,
): SavedVoucher | null {
  return parseSavedVouchers(value)[0] ?? null;
}

/** Adds or updates a voucher at the front of the device cookie list. */
export function upsertSavedVoucher(
  currentCookie: string | undefined,
  entry: { code: string; phone: string },
): string {
  const existing = parseSavedVouchers(currentCookie);
  const code = normalizeCode(entry.code);
  const withoutCurrent = existing.filter(
    (item) => normalizeCode(item.code) !== code,
  );
  return serializeSavedVouchers([{ code, phone: entry.phone }, ...withoutCurrent]);
}

/** Removes vouchers by code from the cookie, or returns null when none remain. */
export function removeSavedVouchers(
  currentCookie: string | undefined,
  codes: string[],
): string | null {
  const targets = new Set(codes.map(normalizeCode));
  const remaining = parseSavedVouchers(currentCookie).filter(
    (item) => !targets.has(normalizeCode(item.code)),
  );
  if (remaining.length === 0) return null;
  return serializeSavedVouchers(remaining);
}
