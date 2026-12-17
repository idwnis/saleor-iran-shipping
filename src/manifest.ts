import { SETTINGS_KEY } from "./saleor/api.ts";

export const APP_IDENTIFIER = "saleor.iran-shipping";
export const APP_VERSION = "0.1.0";

const WEIGHT = "weight { unit value }";

/**
 * The settings travel inside each signed webhook, so no extra call is needed and they are never out of date.
 * Saleor refuses calculated prices (subtotalPrice) here, because they could call this webhook again; the goods are
 * priced from the lines before discounts, less the voucher.
 */
export const listMethodsQuery = `subscription { event { ... on ShippingListMethodsForCheckout {
  recipient { privateMetafield(key: "${SETTINGS_KEY}") }
  checkout {
    channel { currencyCode }
    shippingAddress { country { code } countryArea city }
    discount { amount }
    lines { quantity undiscountedTotalPrice { amount } variant { ${WEIGHT} product { ${WEIGHT} productType { ${WEIGHT} } } } }
  }
} } }`;

export function manifest(appUrl: string) {
  return {
    id: APP_IDENTIFIER,
    name: "ارسال ایرانی",
    version: APP_VERSION,
    about:
      "روش‌های ارسال با قیمت بر پایه استان، شهر و وزن، با تنظیمات داخل داشبورد. Iranian shipping by province, city and weight, set up inside the dashboard.",
    author: "idwnis",
    permissions: ["MANAGE_SHIPPING"],
    appUrl: `${appUrl}/dashboard`,
    tokenTargetUrl: `${appUrl}/api/register`,
    requiredSaleorVersion: ">=3.23 <4",
    brand: { logo: { default: `${appUrl}/static/logo.png` } },
    extensions: [
      {
        label: "روش‌های ارسال",
        identifier: "shipping-page",
        mount: "NAVIGATION_ORDERS",
        target: "APP_PAGE",
        permissions: ["MANAGE_SHIPPING"],
        url: "/methods",
      },
    ],
    webhooks: [
      {
        name: "List shipping methods",
        identifier: "list-shipping-methods",
        targetUrl: `${appUrl}/api/webhooks/list-shipping-methods`,
        query: listMethodsQuery,
        syncEvents: ["SHIPPING_LIST_METHODS_FOR_CHECKOUT"],
        isActive: true,
      },
    ],
  };
}
