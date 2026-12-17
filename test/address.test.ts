import assert from "node:assert/strict";
import { test } from "node:test";
import {
  findCity,
  findProvince,
  normalizeIranAddress,
  normalizePhone,
  normalizePostalCode,
  provinces,
} from "../public/iran-address.js";

test("every province of Saleor is on the list, with its towns", () => {
  assert.equal(provinces.length, 31);
  assert.ok(provinces.every(({ name, cities }) => name.startsWith("استان ") && cities.length > 5));
  assert.ok(provinces.find(({ en }) => en === "Fars")?.cities.includes("شیراز"));
});

test("a province is found by any name people type", () => {
  for (const typed of ["فارس", "استان فارس", "  استان   فارس ", "Fars", "fars province", "FARS"]) {
    assert.equal(findProvince(typed)?.name, "استان فارس", typed);
  }
  assert.equal(findProvince("تهران")?.name, "استان تهران");
  assert.equal(findProvince("آذربايجان شرقي")?.name, "استان آذربایجان شرقی", "Arabic letters");
  assert.equal(findProvince("چهارمحال وبختیاری")?.name, "استان چهارمحال و بختیاری");
  assert.equal(findProvince("Esfahan")?.name, "استان اصفهان");
  assert.equal(findProvince("کهگیلویه")?.name, "استان کهگیلویه و بویراحمد");
  assert.equal(findProvince("نارنیا"), null);
  assert.equal(findProvince(""), null);
});

test("a town is found in its province, and alone when its name is used once in Iran", () => {
  assert.deepEqual(findCity("شيراز")?.city, "شیراز");
  assert.equal(findCity("شیراز")?.province.name, "استان فارس");
  assert.equal(findCity("شهر شیراز", "فارس")?.city, "شیراز");
  assert.equal(findCity("شیراز", "تهران"), null, "Shiraz is not in Tehran");
  assert.equal(findCity("اسلام‌شهر", "تهران")?.city, "اسلامشهر", "half-space");
});

test("postcodes and phone numbers get Latin digits", () => {
  assert.equal(normalizePostalCode("۷۱۳۴۵-۶۷۸۹۰"), "7134567890");
  assert.equal(normalizePostalCode("٧١٣٤٥٦٧٨٩٠"), "7134567890");
  assert.equal(normalizePostalCode("۱۲۳"), "123");
  assert.equal(normalizePhone("۰۹۱۲ ۳۴۵ ۶۷۸۹"), "+989123456789");
  assert.equal(normalizePhone("0098-912-345-6789"), "+989123456789");
  assert.equal(normalizePhone("۰۷۱۳۶۳۲۹۲۳۵"), "+987136329235");
  assert.equal(normalizePhone("+44 20 7946 0958"), "+44 20 7946 0958");
});

test("an address typed the Persian way becomes one Saleor accepts", () => {
  const typed = {
    firstName: "علي",
    lastName: "رضايي",
    streetAddress1: "خيابان زند، پلاک ۱۲",
    city: "شيراز",
    countryArea: "فارس",
    postalCode: "۷۱۳۴۵-۶۷۸۹۰",
    phone: "۰۹۱۷۱۲۳۴۵۶۷",
    country: "IR",
  };
  assert.deepEqual(normalizeIranAddress(typed), {
    firstName: "علی",
    lastName: "رضایی",
    streetAddress1: "خیابان زند، پلاک ۱۲",
    city: "شیراز",
    countryArea: "استان فارس",
    postalCode: "7134567890",
    phone: "+989171234567",
    country: "IR",
  });
  assert.equal(normalizeIranAddress({ country: "IR", city: "مرودشت", countryArea: "" }).countryArea, "استان فارس");
  assert.equal(normalizeIranAddress({ country_area: "Tehran", city: "تهران" }).country_area, "استان تهران");
  const german = { country: "DE", city: "Berlin", postalCode: "10115", countryArea: "" };
  assert.deepEqual(normalizeIranAddress(german), german);
});
