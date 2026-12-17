import assert from "node:assert/strict";
import { test } from "node:test";
import { readCheckout } from "../src/checkout.ts";
import { daysUntilSent, offersFor, type Order } from "../src/quote.ts";
import { defaultSettings, type Method, readSettings } from "../src/settings.ts";

/** 10:00 and 17:00 in Tehran (UTC+3:30) on Wednesday 16 December 2026; Friday is the 18th. */
const wednesdayMorning = new Date("2026-12-16T06:30:00Z");
const wednesdayEvening = new Date("2026-12-16T13:30:00Z");
const thursdayEvening = new Date("2026-12-17T13:30:00Z");

const order = (countryArea: string, city: string, more: Partial<Order> = {}): Order => ({
  currency: "IRR",
  address: { country: "IR", countryArea, city },
  subtotal: 85_000_000,
  weightKg: 1,
  ...more,
});
const names = (offers: { id: string }[]) => offers.map(({ id }) => id);

test("Shiraz gets the free courier and pickup; the post is not offered there", () => {
  const offers = offersFor(defaultSettings(), order("استان فارس", "شیراز"), wednesdayMorning);
  assert.deepEqual(names(offers), ["courier", "pickup"]);
  assert.equal(offers[0]!.amount, 0);
  assert.equal(offers[0]!.maximum_delivery_days, 0);
  assert.match(offers[0]!.description, /ارسال امروز/);
});

test("another town gets Pishtaz post at 90,000 toman and pickup", () => {
  const offers = offersFor(defaultSettings(), order("استان تهران", "تهران"), wednesdayMorning);
  assert.deepEqual(names(offers), ["pickup", "post"]);
  assert.equal(offers[1]!.amount, 900_000);
  assert.equal(offers[1]!.currency, "IRR");
  assert.equal(offers[1]!.minimum_delivery_days, 2);
});

test("a town in Fars other than Shiraz gets the post", () => {
  assert.deepEqual(names(offersFor(defaultSettings(), order("استان فارس", "مرودشت"), wednesdayMorning)), ["pickup", "post"]);
});

test("addresses saved without tidying are still read", () => {
  assert.deepEqual(names(offersFor(defaultSettings(), order("Fars Province", "شيراز"), wednesdayMorning)), ["courier", "pickup"]);
  assert.deepEqual(names(offersFor(defaultSettings(), order("", "شیراز"), wednesdayMorning)), ["courier", "pickup"]);
});

test("orders after the cut-off are sent the next open day, and nothing is sent on Friday", () => {
  const evening = offersFor(defaultSettings(), order("استان فارس", "شیراز"), wednesdayEvening);
  assert.equal(evening[0]!.minimum_delivery_days, 1);
  assert.match(evening[0]!.description, /ارسال فردا/);
  const thursday = offersFor(defaultSettings(), order("استان فارس", "شیراز"), thursdayEvening);
  assert.equal(thursday[0]!.minimum_delivery_days, 2);
  assert.match(thursday[0]!.description, /ارسال شنبه/);
  const courier = defaultSettings().methods[0]!;
  assert.deepEqual(daysUntilSent(courier, new Date("2026-12-18T06:30:00Z")), { wait: 1, weekday: 6 });
});

test("before an address is given, only methods that serve every town are offered", () => {
  assert.deepEqual(names(offersFor(defaultSettings(), { ...order("", ""), address: null })), ["pickup"]);
});

test("other countries and other currencies get nothing", () => {
  assert.deepEqual(offersFor(defaultSettings(), { ...order("", "Berlin"), address: { country: "DE", countryArea: "", city: "Berlin" } }), []);
  assert.deepEqual(offersFor(defaultSettings(), order("استان فارس", "شیراز", { currency: "USD" })), []);
});

const post = (change: (method: Method) => void) => {
  const settings = defaultSettings();
  change(settings.methods[2]!);
  return readSettings(JSON.parse(JSON.stringify(settings)));
};

test("prices by weight and province, with started kilos counted whole", () => {
  const settings = post((method) => {
    method.price = {
      byWeight: true,
      toman: 60_000,
      perKg: 20_000,
      provinces: [{ province: "تهران", toman: 80_000, perKg: 30_000 }],
    };
  });
  const price = (countryArea: string, city: string, weightKg: number) =>
    offersFor(settings, order(countryArea, city, { weightKg }), wednesdayMorning).find(({ id }) => id === "post")!.amount / 10;
  assert.equal(price("استان اصفهان", "اصفهان", 0.4), 60_000);
  assert.equal(price("استان اصفهان", "اصفهان", 1), 60_000);
  assert.equal(price("استان اصفهان", "اصفهان", 2.1), 100_000);
  assert.equal(price("استان تهران", "تهران", 2.1), 140_000);
});

test("shipping is free above the amount set", () => {
  const settings = post((method) => void (method.freeAbove = 5_000_000));
  const amount = (subtotal: number) =>
    offersFor(settings, order("استان تهران", "تهران", { subtotal }), wednesdayMorning).find(({ id }) => id === "post")!.amount;
  assert.equal(amount(49_999_990), 900_000);
  assert.equal(amount(50_000_000), 0);
});

test("a method for chosen provinces skips the rest", () => {
  const settings = post((method) => {
    method.places = { everywhere: false, provinces: ["استان فارس", "استان بوشهر"], cities: [], except: ["استان فارس/شیراز"] };
  });
  const has = (countryArea: string, city: string) =>
    names(offersFor(settings, order(countryArea, city), wednesdayMorning)).includes("post");
  assert.equal(has("استان بوشهر", "بوشهر"), true);
  assert.equal(has("استان فارس", "کازرون"), true);
  assert.equal(has("استان فارس", "شیراز"), false);
  assert.equal(has("استان تهران", "تهران"), false);
});

test("the weight comes from the variant, else the product, else the product type", () => {
  const weight = (unit: string, value: number) => ({ unit, value });
  const line = (quantity: number, variant: any, product: any = null, type: any = null) => ({
    quantity,
    variant: { weight: variant, product: { weight: product, productType: { weight: type } } },
  });
  const read = readCheckout({
    channel: { currencyCode: "IRR" },
    shippingAddress: { country: { code: "IR" }, countryArea: "استان فارس", city: "شیراز" },
    discount: { amount: 200 },
    lines: [{ ...line(2, weight("G", 250)), undiscountedTotalPrice: { amount: 1200 } }, line(1, null, weight("KG", 1.5)), line(1, null, null, weight("LB", 1))],
  });
  assert.equal(Number(read.weightKg.toFixed(3)), 2.454);
  assert.equal(read.subtotal, 1000, "lines less the voucher");
  assert.equal(read.address?.city, "شیراز");
});
