interface VoucherImageFields {
  name: string;
  phone: string;
  quantity: string;
  price: number;
  status: string;
  code: string;
  expires_at: string;
}

/** URL of the shareable voucher image, which shows the buyer's formatted phone. */
export function buildVoucherImageUrl(
  baseUrl: string,
  { name, phone, quantity, price, status, code, expires_at }: VoucherImageFields,
) {
  const params = new URLSearchParams({
    name,
    phone,
    quantity,
    price: String(price),
    expires_at,
    status,
    code,
  });
  return `${baseUrl}/api/og?${params.toString()}`;
}

/** Fields the image shows, or null when a required one is missing. */
export function readVoucherImageParams(params: URLSearchParams) {
  const name = params.get("name");
  const phone = params.get("phone");
  const quantity = params.get("quantity");
  const status = params.get("status");
  const code = params.get("code");
  if (!name || !phone || !quantity || !status || !code) return null;
  return {
    name,
    phone,
    quantity,
    status,
    code,
    price: Number(params.get("price") ?? undefined),
    expires_at: params.get("expires_at") ?? "",
  };
}
