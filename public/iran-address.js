/**
 * Tidies an Iranian address before it is sent to Saleor, and finds its province and town.
 *
 * Saleor accepts only its own province names («استان فارس», or «Fars Province»), keeps postcodes and phone
 * numbers exactly as typed, and has no list of towns. Shops call normalizeIranAddress() on the address
 * before checkoutCreate, checkoutShippingAddressUpdate or accountAddressCreate. The shipping app uses the same
 * functions to read addresses that were saved without it.
 *
 * Works in browsers and in Node. No dependencies.
 */
import { provinces } from "./iran-places.js";

export { provinces };

/** Persian (۱۲۳) and Arabic (١٢٣) digits become Latin ones. */
export const latinDigits = (text) => String(text ?? "").replace(/[۰-۹٠-٩]/g, (digit) => String(digit.charCodeAt(0) & 0xf));

/** Arabic letters become Persian ones and spaces are made single. Digits stay as typed. Meant for text that is kept. */
export const tidy = (text) =>
  String(text ?? "")
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[ۀة]/g, "ه")
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** For comparing only: no spaces, no half-spaces, no hamza seats, no case. */
const key = (text) =>
  latinDigits(tidy(text))
    .toLowerCase()
    .replace(/[أإٱ]/g, "ا")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ی")
    .replace(/[\s‌‍\-_.,،()]/g, "");

const PROVINCE_WORDS = /^(استان|ostan|province)|(استان|ostan|province)$/g;
const provinceKey = (text) => key(text).replace(PROVINCE_WORDS, "");

/** Other spellings people type. */
const ALIASES = {
  esfahan: "Isfahan",
  kordestan: "Kurdistan",
  khorasanrazavi: "Razavi Khorasan",
  khorasanejonubi: "South Khorasan",
  khorasaneshomali: "North Khorasan",
  azarbayjanesharghi: "East Azerbaijan",
  azarbayjanegharbi: "West Azerbaijan",
  آذربایجانشرقی: "East Azerbaijan",
  آذربایجانغربی: "West Azerbaijan",
  آذربایجانشرق: "East Azerbaijan",
  آذربایجانغرب: "West Azerbaijan",
  خراسان: "Razavi Khorasan",
  چهارمحال: "Chaharmahal and Bakhtiari",
  کهگیلویه: "Kohgiluyeh and Boyer-Ahmad",
  سیستان: "Sistan and Baluchestan",
  بلوچستان: "Sistan and Baluchestan",
};

const byKey = new Map();
for (const province of provinces) {
  byKey.set(provinceKey(province.name), province);
  byKey.set(provinceKey(province.en), province);
}
for (const [alias, en] of Object.entries(ALIASES)) byKey.set(alias, provinces.find((one) => one.en === en));

/** The province of a name such as «فارس», «استان فارس», "Fars" or "Fars Province"; null when unknown. */
export function findProvince(text) {
  if (!text) return null;
  return byKey.get(provinceKey(text)) ?? null;
}

const townsByKey = new Map();
for (const province of provinces) {
  for (const city of province.cities) {
    const found = townsByKey.get(key(city)) ?? [];
    found.push({ province, city });
    townsByKey.set(key(city), found);
  }
}
const CITY_WORDS = /^(شهر|shahr|city)|(شهر|city)$/g;

/**
 * The town of a name, in the given province when there is one. Without a province, a town name that exists in
 * one province only gives that province too. Null when unknown.
 */
export function findCity(text, province = null) {
  if (!text) return null;
  const wanted = typeof province === "string" ? findProvince(province) : province;
  for (const candidate of [key(text), key(text).replace(CITY_WORDS, "")]) {
    const found = (townsByKey.get(candidate) ?? []).filter((one) => !wanted || one.province === wanted);
    if (found.length === 1 || (found.length && wanted)) return found[0];
  }
  return null;
}

/** Ten digits, without the dash. Anything else is returned with Latin digits, for Saleor to refuse. */
export function normalizePostalCode(text) {
  const latin = latinDigits(text).trim();
  const digits = latin.replace(/[\s-]/g, "");
  return /^\d{10}$/.test(digits) ? digits : latin;
}

/** «۰۹۱۲ ۳۴۵ ۶۷۸۹» becomes +989123456789. Numbers that are not Iranian stay as they are, with Latin digits. */
export function normalizePhone(text) {
  const latin = latinDigits(text).trim();
  const digits = latin.replace(/[\s()\-.]/g, "");
  const match = /^(?:\+98|0098|98|0)?(9\d{9}|[1-8]\d{9})$/.exec(digits);
  return match ? `+98${match[1]}` : latin;
}

/**
 * Returns a copy of a Saleor address input with its Iranian parts tidied. Addresses of other countries come
 * back unchanged. Works with both spellings Saleor uses: countryArea / country_area and postalCode / postal_code.
 */
export function normalizeIranAddress(address) {
  const country = address.country?.code ?? address.country;
  if (country && String(country).toUpperCase() !== "IR") return { ...address };
  const out = { ...address };
  const field = (camel, snake) => (snake in address && !(camel in address) ? snake : camel);
  const area = field("countryArea", "country_area");
  const postal = field("postalCode", "postal_code");

  let province = findProvince(address[area]);
  const town = findCity(address.city, province);
  if (!province && town) province = town.province;
  if (province) out[area] = province.name;
  if (address.city) out.city = town ? town.city : tidy(address.city);
  if (address[postal]) out[postal] = normalizePostalCode(address[postal]);
  if (address.phone) out.phone = normalizePhone(address.phone);
  for (const name of ["firstName", "lastName", "first_name", "last_name", "companyName", "company_name",
    "streetAddress1", "streetAddress2", "street_address_1", "street_address_2", "cityArea", "city_area"]) {
    if (typeof address[name] === "string") out[name] = tidy(address[name]);
  }
  if (country) out.country = typeof address.country === "string" ? "IR" : address.country;
  return out;
}
