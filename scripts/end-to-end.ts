/**
 * Runs real checkouts in the channel "iran" of a LOCAL Saleor, as an anonymous shopper, and checks what this app
 * offers: Shiraz, another town, an address typed with Persian digits and a short province name, and a price
 * changed by the owner. Run npm run local-demo first. Leaves the settings as it found them.
 */
import assert from "node:assert/strict";
import { normalizeIranAddress } from "../public/iran-address.js";
import { APP_URL, appPageToken, saleor, signIn } from "./saleor.ts";

await signIn();
const staff = { Authorization: `Bearer ${await appPageToken("saleor.iran-shipping")}`, "Content-Type": "application/json" };

const { products } = await saleor(
  `{ products(first: 20, channel: "iran") { edges { node { name variants { id pricing { price { gross { amount } } } } } } } }`,
  {},
  true,
);
const variant = products.edges.flatMap(({ node }: any) => node.variants).find((v: any) => v.pricing?.price);
assert.ok(variant, 'No product is for sale in the channel "iran".');

const CHECKOUT = `id shippingAddress { countryArea city postalCode phone }
  shippingMethods { id name price { amount currency } minimumDeliveryDays maximumDeliveryDays description }`;
const typed = (countryArea: string, city: string) => ({
  firstName: "سارا",
  lastName: "آزمایشی",
  streetAddress1: "خیابان زند، پلاک ۱۲",
  city,
  countryArea,
  postalCode: "۷۱۳۴۵-۶۷۸۹۰",
  phone: "۰۹۱۷۱۲۳۴۵۶۷",
  country: "IR",
});
async function checkout(address: object) {
  const { checkoutCreate } = await saleor(
    `mutation($input: CheckoutCreateInput!) { checkoutCreate(input: $input) { checkout { ${CHECKOUT} } errors { field code } } }`,
    { input: { channel: "iran", email: "shopper@example.com", lines: [{ variantId: variant.id, quantity: 1 }], shippingAddress: address } },
    true,
  );
  return checkoutCreate;
}
const offers = (made: any) => made.checkout.shippingMethods.map((m: any) => `${m.name}: ${m.price.amount} ${m.price.currency}`);
const show = (title: string, lines: string[]) => console.log(`\n${title}\n${lines.map((line) => `  ${line}`).join("\n")}`);

/* 1. What Saleor does with the address as typed. */
const raw = await checkout(typed("فارس", "شيراز"));
assert.ok(raw.errors.length, "Saleor accepted «فارس»; the tidying is no longer needed.");
show("Typed as is («فارس», Persian digits):", [`Saleor refuses it: ${JSON.stringify(raw.errors)}`]);

/* 2. The same address, tidied as the frontend does. */
const shiraz = await checkout(normalizeIranAddress(typed("فارس", "شيراز")));
assert.deepEqual(shiraz.errors, []);
const saved = shiraz.checkout.shippingAddress;
assert.equal(saved.countryArea, "استان فارس");
assert.equal(saved.postalCode, "7134567890");
assert.equal(saved.phone, "+989171234567");
const shirazOffers = offers(shiraz);
show("Tidied, Shiraz:", [`saved as ${saved.countryArea}، ${saved.city}، ${saved.postalCode}، ${saved.phone}`, ...shirazOffers]);
assert.ok(shiraz.checkout.shippingMethods.some((m: any) => m.name === "پیک شیراز" && m.price.amount === 0));
assert.ok(!shiraz.checkout.shippingMethods.some((m: any) => m.name === "پست پیشتاز"));

/* 3. Another town. */
const tehran = await checkout(normalizeIranAddress(typed("Tehran", "تهران")));
assert.deepEqual(tehran.errors, []);
show("Tidied, Tehran:", offers(tehran));
const post = tehran.checkout.shippingMethods.find((m: any) => m.name === "پست پیشتاز");
assert.equal(post?.price.amount, 900_000);
assert.ok(!tehran.checkout.shippingMethods.some((m: any) => m.name === "پیک شیراز"));

/* 4. Choosing the post puts its price on the checkout. */
const { checkoutDeliveryMethodUpdate: chosen } = await saleor(
  `mutation($id: ID!, $method: ID!) { checkoutDeliveryMethodUpdate(id: $id, deliveryMethodId: $method) {
    checkout { shippingPrice { gross { amount } } totalPrice { gross { amount } } } errors { field code } } }`,
  { id: tehran.checkout.id, method: post.id },
  true,
);
assert.deepEqual(chosen.errors, []);
assert.equal(chosen.checkout.shippingPrice.gross.amount, 900_000);
show("Post chosen:", [`shipping ${chosen.checkout.shippingPrice.gross.amount} IRR, total ${chosen.checkout.totalPrice.gross.amount} IRR`]);

/* 5. The owner changes the price in the app; the next checkout gets it. */
const before = await (await fetch(`${APP_URL}/api/settings`, { headers: staff })).json();
const changed = structuredClone(before);
changed.methods.find((m: any) => m.id === "post").price.toman = 95_000;
const put = (settings: unknown) => fetch(`${APP_URL}/api/settings`, { method: "PUT", headers: staff, body: JSON.stringify(settings) });
assert.equal((await put(changed)).status, 200);
try {
  const again = await checkout(normalizeIranAddress(typed("تهران", "تهران")));
  const price = again.checkout.shippingMethods.find((m: any) => m.name === "پست پیشتاز")?.price.amount;
  show("After the owner set the post to 95,000 toman:", offers(again));
  assert.equal(price, 950_000);
} finally {
  assert.equal((await put(before)).status, 200);
}
console.log("\nAll end-to-end checks passed.");
