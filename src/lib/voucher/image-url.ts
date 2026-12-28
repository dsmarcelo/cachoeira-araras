interface VoucherImageFields {
  name: string;
  quantity: string;
  price: number;
  status: string;
  code: string;
  expires_at: string;
}

/** URL of the shareable voucher image. It never carries the customer's phone. */
export function buildVoucherImageUrl(
  baseUrl: string,
  { name, quantity, price, status, code, expires_at }: VoucherImageFields,
) {
  const params = new URLSearchParams({
    name,
    quantity,
    price: String(price),
    expires_at,
    status,
    code,
  });
  return `${baseUrl}/api/og?${params.toString()}`;
}

/** Fields the image shows, or null when a required one is missing. Ignores any other parameter. */
export function readVoucherImageParams(params: URLSearchParams) {
  const name = params.get("name");
  const quantity = params.get("quantity");
  const status = params.get("status");
  const code = params.get("code");
  if (!name || !quantity || !status || !code) return null;
  return {
    name,
    quantity,
    status,
    code,
    price: Number(params.get("price") ?? undefined),
    expires_at: params.get("expires_at") ?? "",
  };
}
