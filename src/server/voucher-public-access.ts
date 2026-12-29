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
export const INVALID_PHONE_MESSAGE = "Digite um telefone válido com DDD.";
export const WHATSAPP_RESEND_GENERIC_MESSAGE =
  "Se houver vouchers ativos para este número, enviamos no seu WhatsApp.";

const MAX_RESEND_VOUCHERS = 5;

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
  resendLimiter?: Pick<ReturnType<typeof createAttemptLimiter>, "reserve">;
  /** Finds by code only; deleted vouchers are rejected here. */
  findVoucher: (code: string) => Promise<Voucher | null>;
  /** Finds non-deleted active vouchers matching the phone's trailing digits. */
  findActiveVouchersByPhone?: (lastDigits: string) => Promise<Voucher[]>;
  syncPayment: (
    voucher: Voucher,
  ) => Promise<{ voucher: Voucher; syncError?: unknown }>;
  formatSuccessUrl: (preferenceId: string, paymentId: string) => string;
  /** Direct customer voucher link used in WhatsApp resend messages. */
  formatVoucherUrl?: (code: string, paymentId: string) => string;
  /** Public `/voucher` page URL used when a pending voucher has no payment yet. */
  lookupPageUrl?: string;
  /** Sends a WhatsApp message to the confirmed phone number. */
  sendWhatsApp?: (input: { phone: string; body: string }) => Promise<unknown>;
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

function formatDatePtBr(date: Date | null) {
  if (!date) return null;
  const day = String(date.getUTCDate()).padStart(2, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const year = date.getUTCFullYear();
  return `${day}/${month}/${year}`;
}

function buildWhatsAppResendBody(
  vouchers: Voucher[],
  formatVoucherUrl: (code: string, paymentId: string) => string,
  lookupPageUrl: string,
) {
  const lines = [
    "Olá 👋! Aqui estão seus vouchers ativos na Cachoeira das Araras:",
    "",
  ];

  for (const voucher of vouchers) {
    const dateLabel = formatDatePtBr(voucher.expires_at);
    const people = getPeopleCount(voucher);
    const isPaid = voucher.status !== "pending" && Boolean(voucher.payment_id);

    lines.push(`🎫 Código: *${voucher.code.toUpperCase()}*`);
    if (dateLabel) lines.push(`📅 Data: ${dateLabel}`);
    if (people > 0) {
      lines.push(`👥 ${people} ${people === 1 ? "pessoa" : "pessoas"}`);
    }

    if (isPaid && voucher.payment_id) {
      lines.push("✅ Status: Pagamento confirmado");
      lines.push(`🌐 ${formatVoucherUrl(voucher.code, voucher.payment_id)}`);
    } else {
      lines.push("⏳ Status: Aguardando pagamento");
      lines.push(`🌐 Consulte e finalize em: ${lookupPageUrl}`);
    }
    lines.push("");
  }

  lines.push("Entrada permitida entre 08h e 17h.");
  return lines.join("\n").trim();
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
  const resendLimiter =
    deps.resendLimiter ??
    createAttemptLimiter({ limit: 3, windowMs: 15 * 60 * 1000 });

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

    /** Refreshes all vouchers saved in this browser's cookie without leaking phones. */
    async refreshSavedList(cookie: string | undefined, clientIp: string) {
      const entries = parseSavedVouchers(cookie);
      if (entries.length === 0) {
        return { vouchers: [] as SavedVoucherSummary[], removedCodes: [] as string[] };
      }

      const vouchers: SavedVoucherSummary[] = [];
      const removedCodes: string[] = [];

      for (const entry of entries) {
        if (!/^[a-z0-9]{3,4}$/i.test(entry.code)) {
          removedCodes.push(entry.code);
          continue;
        }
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

      return { vouchers, removedCodes };
    },

    /**
     * Resends active voucher links to the buyer's WhatsApp. Always returns the
     * same generic confirmation message so it never reveals whether a phone has
     * purchases.
     */
    async resendVouchersByPhone({
      phone,
      clientIp,
    }: {
      phone: string;
      clientIp: string;
    }) {
      const normalized = normalizeBrazilianPhone(phone);
      if (!normalized) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: INVALID_PHONE_MESSAGE,
        });
      }

      const releaseIp = resendLimiter.reserve(`ip:${clientIp}`);
      if (!releaseIp) {
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: TOO_MANY_ATTEMPTS_MESSAGE,
        });
      }

      const releasePhone = resendLimiter.reserve(`phone:${normalized}`);
      if (!releasePhone) {
        releaseIp();
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: TOO_MANY_ATTEMPTS_MESSAGE,
        });
      }

      if (!deps.findActiveVouchersByPhone || !deps.sendWhatsApp) {
        return { message: WHATSAPP_RESEND_GENERIC_MESSAGE };
      }

      let candidates: Voucher[];
      try {
        candidates = await deps.findActiveVouchersByPhone(normalized.slice(-4));
      } catch (error) {
        releaseIp();
        releasePhone();
        throw error;
      }

      const matched = candidates
        .filter(
          (voucher) =>
            !voucher.deletedAt &&
            ["valid", "pending"].includes(voucher.status) &&
            phonesMatch(voucher.phone, normalized),
        )
        .slice(0, MAX_RESEND_VOUCHERS);

      if (matched.length === 0) {
        return { message: WHATSAPP_RESEND_GENERIC_MESSAGE };
      }

      const activeVouchers: Voucher[] = [];
      for (const candidate of matched) {
        const synced =
          candidate.status === "pending"
            ? (await deps.syncPayment(candidate)).voucher
            : candidate;
        if (
          !synced.deletedAt &&
          ["valid", "pending"].includes(synced.status)
        ) {
          activeVouchers.push(synced);
        }
      }

      if (activeVouchers.length === 0) {
        return { message: WHATSAPP_RESEND_GENERIC_MESSAGE };
      }

      const body = buildWhatsAppResendBody(
        activeVouchers,
        deps.formatVoucherUrl ??
          ((code, paymentId) => `/voucher?code=${code}&pid=${paymentId}`),
        deps.lookupPageUrl ?? "/voucher",
      );

      try {
        await deps.sendWhatsApp({ phone: normalized, body });
      } catch (error) {
        console.error("Failed to resend vouchers via WhatsApp:", error);
      }

      return { message: WHATSAPP_RESEND_GENERIC_MESSAGE };
    },
  };
}
