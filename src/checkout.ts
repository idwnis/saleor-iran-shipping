/** Reads the checkout Saleor sends with the webhook. */
import type { Order } from "./quote.ts";

interface Weight {
  unit: string;
  value: number;
}
export interface CheckoutPayload {
  channel?: { currencyCode: string } | null;
  shippingAddress?: { country: { code: string }; countryArea: string; city: string } | null;
  discount?: { amount: number } | null;
  lines?: {
    quantity: number;
    undiscountedTotalPrice?: { amount: number } | null;
    variant: { weight: Weight | null; product: { weight: Weight | null; productType: { weight: Weight | null } } } | null;
  }[];
}

const KILOS: Record<string, number> = { G: 0.001, KG: 1, TONNE: 1000, LB: 0.45359237, OZ: 0.028349523125 };
const kilos = (weight: Weight | null | undefined) => (weight ? weight.value * (KILOS[weight.unit.toUpperCase()] ?? 0) : 0);

/** The weight follows Saleor's own rule: the variant's, else the product's, else the product type's. */
export function readCheckout(checkout: CheckoutPayload | null | undefined): Order {
  const address = checkout?.shippingAddress;
  return {
    currency: checkout?.channel?.currencyCode ?? "",
    address: address ? { country: address.country.code, countryArea: address.countryArea, city: address.city } : null,
    subtotal: Math.max(
      0,
      (checkout?.lines ?? []).reduce((sum, line) => sum + (line.undiscountedTotalPrice?.amount ?? 0), 0) -
        (checkout?.discount?.amount ?? 0),
    ),
    weightKg: (checkout?.lines ?? []).reduce((sum, { quantity, variant }) => {
      const each = variant?.weight ?? variant?.product.weight ?? variant?.product.productType.weight;
      return sum + quantity * kilos(each);
    }, 0),
  };
}
