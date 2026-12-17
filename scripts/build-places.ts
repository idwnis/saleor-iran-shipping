/**
 * Builds public/iran-places.js from the census files in data/.
 *
 * Source: ahmadazizi/iran-cities, release 3.0 (Mordad 1399), made from the Statistical Centre of Iran's
 * country divisions. MIT licence, kept in data/LICENSE-iran-cities. Only towns (shahr_type 0) are kept: the
 * other rows are districts of big cities, such as «آبادان ۱».
 *
 * Province names are Saleor's own (google-i18n-address), the only ones Saleor accepts in country_area.
 */
import { readFile, writeFile } from "node:fs/promises";

/** In the order of Saleor's list, which is also the order of the census list. */
const SALEOR = [
  ["استان آذربایجان شرقی", "East Azerbaijan"],
  ["استان آذربایجان غربی", "West Azerbaijan"],
  ["استان اردبیل", "Ardabil"],
  ["استان اصفهان", "Isfahan"],
  ["استان البرز", "Alborz"],
  ["استان ایلام", "Ilam"],
  ["استان بوشهر", "Bushehr"],
  ["استان تهران", "Tehran"],
  ["استان چهارمحال و بختیاری", "Chaharmahal and Bakhtiari"],
  ["استان خراسان جنوبی", "South Khorasan"],
  ["استان خراسان رضوی", "Razavi Khorasan"],
  ["استان خراسان شمالی", "North Khorasan"],
  ["استان خوزستان", "Khuzestan"],
  ["استان زنجان", "Zanjan"],
  ["استان سمنان", "Semnan"],
  ["استان سیستان و بلوچستان", "Sistan and Baluchestan"],
  ["استان فارس", "Fars"],
  ["استان قزوین", "Qazvin"],
  ["استان قم", "Qom"],
  ["استان کردستان", "Kurdistan"],
  ["استان کرمان", "Kerman"],
  ["استان کرمانشاه", "Kermanshah"],
  ["استان کهگیلویه و بویراحمد", "Kohgiluyeh and Boyer-Ahmad"],
  ["استان گلستان", "Golestan"],
  ["استان گیلان", "Gilan"],
  ["استان لرستان", "Lorestan"],
  ["استان مازندران", "Mazandaran"],
  ["استان مرکزی", "Markazi"],
  ["استان هرمزگان", "Hormozgan"],
  ["استان همدان", "Hamadan"],
  ["استان یزد", "Yazd"],
] as const;

const rows = async (file: string) =>
  (await readFile(new URL(`../data/${file}`, import.meta.url), "utf8"))
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.split(","));
const tidy = (text: string) => text.replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/\s+/g, " ").trim();
const bare = (text: string) => tidy(text).replace(/^استان /, "").replace(/[\s‌]/g, "");

const census = await rows("ostan.csv");
if (census.length !== SALEOR.length) throw new Error("The census has another number of provinces.");
const provinces = SALEOR.map(([name, en], index) => {
  const [id, censusName] = census[index]!;
  if (bare(censusName!) !== bare(name)) throw new Error(`${censusName} is not ${name}`);
  return { id: id!, name, en, cities: [] as string[] };
});
for (const [, name, type, provinceId] of await rows("shahr.csv")) {
  if (type !== "0") continue;
  provinces.find(({ id }) => id === provinceId)!.cities.push(tidy(name!));
}
const order = new Intl.Collator("fa");
const output = provinces.map(({ name, en, cities }) => ({
  name,
  en,
  cities: [...new Set(cities)].sort(order.compare),
}));

await writeFile(
  new URL("../public/iran-places.js", import.meta.url),
  `// Made by scripts/build-places.ts. Do not edit by hand.
// Iran's provinces and towns: ahmadazizi/iran-cities 3.0, from the Statistical Centre of Iran (1399). MIT licence.
// Province names are the ones Saleor accepts.
export const provinces = ${JSON.stringify(output)};
`,
);
console.log(`${output.length} provinces, ${output.reduce((sum, { cities }) => sum + cities.length, 0)} towns`);
