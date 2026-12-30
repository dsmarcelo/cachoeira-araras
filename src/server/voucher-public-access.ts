import { timingSafeEqual } from "node:crypto";

import type { Voucher } from "@prisma/client";
import { TRPCError } from "@trpc/server";

import { getVoucherLookupOutcome } from "../lib/voucher/lookup-result.ts";
import {
  parseSavedVoucher,
  parseSavedVouchers,
} from "../lib/voucher/saved-voucher.ts";

export const VOUCHER_NOT_FOUND_MESSAGE = "Código ou telefone não encontrado.";
export const TOO_MANY_ATTEMPTS_MESSAGE =
  "Muitas tentativas. Aguarde alguns minutos e tente novamente.";

/**
 * Digits of a Brazilian phone with area code (10 or 11), or null when it is not
 * one. Drops the country code and one leading trunk zero.
 */
export function normalizeBrazilianPhone(phone: string) {
  const digits = phone.replace(/\D/g, "").replace(/^0/, "");
  const hasCountryCode =
    (digits.length === 12 || digits.length === 13) && digits.startsWith("55");
  const local = hasCountryCode ? digits.slice(2) : digits;
  return local.length === 10 || local.length === 11 ? local : null;
}

/** Constant-time comparison of two digit strings with at least 10 digits. */
function sameDigits(a: string | null, b: string | null) {
  if (!a || !b || a.length < 10 || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

/**
 * Compares two phones in any accepted format. Identical digits also match, so a
 * purchase stored with extra digits still works in the buyer's own browser.
 */
export function phonesMatch(a: string, b: string) {
  return (
    sameDigits(normalizeBrazilianPhone(a), normalizeBrazilianPhone(b)) ||
    sameDigits(a.replace(/\D/g, ""), b.replace(/\D/g, ""))
  );
}

/**
 * Client address used by the attempt limiter. Vercel overwrites these headers
 * with the real client IP. Requests without one share a single "unknown" bucket.
 */
export function getClientIp(headers: Headers) {
  const candidates = [
    headers.get("x-forwarded-for")?.split(",")[0],
    headers.get("x-real-ip"),
  ];
  return candidates.map((ip) => ip?.trim()).find(Boolean) ?? "unknown";
}

/**
 * Counts failed attempts per client in fixed windows, in the memory of this
 * server instance only: other instances count separately and a cold start resets it.
 *
 * `reserve` takes an attempt before the lookup, so parallel requests cannot pass
 * the limit, and returns a function that gives it back when the attempt did not
 * fail. It returns null when the client is blocked.
 */
export function createAttemptLimiter({
  limit = 10,
  windowMs = 15 * 60 * 1000,
  maxClients = 10_000,
  now = Date.now,
} = {}) {
  // Insertion order is also window start order, so the first entry is the oldest.
  const clients = new Map<string, { startedAt: number; used: number }>();

  return {
    get size() {
      return clients.size;
    },
    reserve(client: string) {
      for (const [key, { startedAt }] of clients) {
        if (now() - startedAt < windowMs) break;
        clients.delete(key);
      }

      let entry = clients.get(client);
      if (!entry) {
        const oldest = clients.keys().next();
        if (clients.size >= maxClients && !oldest.done) {
          clients.delete(oldest.value);
        }
        entry = { startedAt: now(), used: 0 };
        clients.set(client, entry);
      }
      if (entry.used >= limit) return null;

      const reserved = entry;
      reserved.used += 1;
      return () => {
        reserved.used -= 1;
        if (reserved.used === 0 && clients.get(client) === reserved) {
          clients.delete(client);
        }
      };
    },
  };
}

interface VoucherAccessInput {
  code: string;
  phone: string;
  clientIp: string;
}

interface VoucherPublicAccessDeps {
  limiter: Pick<ReturnType<typeof createAttemptLimiter>, "reserve">;
  /** Finds by code only; deleted vouchers are rejected here. */
  findVoucher: (code: string) => Promise<Voucher | null>;
  syncPayment: (
    voucher: Voucher,
  ) => Promise<{ voucher: Voucher; syncError?: unknown }>;
  formatSuccessUrl: (preferenceId: string, paymentId: string) => string;
  /** Payment link, asked for only when the voucher is pending. Null if unavailable. */
  getCheckoutUrl: (preferenceId: string) => Promise<string | null>;
}

function voucherNotFound() {
  return new TRPCError({
    code: "NOT_FOUND",
    message: VOUCHER_NOT_FOUND_MESSAGE,
  });
}

function getPeopleCount(voucher: Voucher) {
  return (
    voucher.adults +
    voucher.elderly +
    voucher.adults_pool +
    voucher.elderly_pool
  );
}

export type SavedVoucherSummary =
  | {
      type: "phone-needed";
      code: string;
    }
  | ({
      code: string;
      syncWarning: string | null;
      expiresAt: Date | null;
      peopleCount: number;
      voucherStatus: string;
    } & ReturnType<typeof getVoucherLookupOutcome>);

/**
 * Public voucher lookups. Both need the code and the purchase phone to match, and
 * neither returns the phone.
 */
export function createVoucherPublicAccess(deps: VoucherPublicAccessDeps) {
  async function findMatch({ code, phone, clientIp }: VoucherAccessInput) {
    const release = deps.limiter.reserve(clientIp);
    if (!release) {
      throw new TRPCError({
        code: "TOO_MANY_REQUESTS",
        message: TOO_MANY_ATTEMPTS_MESSAGE,
      });
    }

    let voucher: Voucher | null;
    try {
      voucher = await deps.findVoucher(code.trim().toLowerCase());
    } catch (error) {
      // An unavailable database is not a wrong code or phone.
      release();
      throw error;
    }

    if (!voucher || voucher.deletedAt || !phonesMatch(voucher.phone, phone)) {
      return null;
    }
    release();
    return voucher;
  }

  async function resolveMatchedVoucher(match: Voucher) {
    const { voucher, syncError } = await deps.syncPayment(match);
    if (voucher.deletedAt) throw voucherNotFound();

    const isPending = voucher.status === "pending";
    const outcome = getVoucherLookupOutcome({
      voucherStatus: voucher.status,
      successUrl:
        !isPending && voucher.payment_id
          ? deps.formatSuccessUrl(voucher.preference_id, voucher.payment_id)
          : null,
      checkoutUrl: isPending
        ? await deps.getCheckoutUrl(voucher.preference_id)
        : null,
    });

    return {
      voucher,
      result: {
        code: voucher.code,
        syncWarning: syncError
          ? "Não foi possível atualizar o pagamento. Tente novamente."
          : null,
        ...outcome,
      },
    };
  }

  async function reconcilePayment(input: VoucherAccessInput) {
    const match = await findMatch(input);
    if (!match) throw voucherNotFound();

    const { result } = await resolveMatchedVoucher(match);
    return result;
  }

  return {
    reconcilePayment,

    /** Same lookup with the primary code and phone saved in the buyer's cookie. */
    async refreshSaved(cookie: string | undefined, clientIp: string) {
      const saved = parseSavedVoucher(cookie);
      if (!saved) return { type: "none" as const };
      const { code, phone } = saved;
      if (!/^[a-z0-9]{3,4}$/i.test(code)) throw voucherNotFound();
      if (phone === null) return { type: "phone-needed" as const, code };
      return await reconcilePayment({ code, phone, clientIp });
    },

    /**
     * Refreshes the vouchers saved in this browser's cookie without leaking phones.
     * Every voucher costs database and Mercado Pago calls, so pages that show only
     * the most recent one leave `all` off. The caller removes `removedCodes`.
     */
    async refreshSavedList(
      cookie: string | undefined,
      clientIp: string,
      { all }: { all: boolean },
    ) {
      // A malformed cookie is read as one long code that can contain the phone, so
      // it is ignored and never returned.
      const entries = parseSavedVouchers(cookie).filter(({ code }) =>
        /^[a-z0-9]{3,4}$/i.test(code),
      );
      const vouchers: SavedVoucherSummary[] = [];
      const removedCodes: string[] = [];

      for (const entry of entries) {
        if (!all && vouchers.length > 0) break;
        if (entry.phone === null) {
          vouchers.push({ type: "phone-needed", code: entry.code });
          continue;
        }

        const match = await findMatch({
          code: entry.code,
          phone: entry.phone,
          clientIp,
        });
        if (!match) {
          removedCodes.push(entry.code);
          continue;
        }

        try {
          const { voucher, result } = await resolveMatchedVoucher(match);
          vouchers.push({
            ...result,
            expiresAt: voucher.expires_at,
            peopleCount: getPeopleCount(voucher),
            voucherStatus: voucher.status,
          });
        } catch (error) {
          if (error instanceof TRPCError && error.code === "NOT_FOUND") {
            removedCodes.push(entry.code);
            continue;
          }
          throw error;
        }
      }

      return {
        vouchers,
        removedCodes,
        savedCount: entries.length - removedCodes.length,
      };
    },
  };
}
