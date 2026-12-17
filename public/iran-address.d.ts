export interface Province {
  /** Saleor's own name, such as «استان فارس». */
  name: string;
  /** English name, such as "Fars". */
  en: string;
  cities: string[];
}
export const provinces: Province[];
export function latinDigits(text: unknown): string;
export function tidy(text: unknown): string;
export function findProvince(text: string | null | undefined): Province | null;
export function findCity(
  text: string | null | undefined,
  province?: Province | string | null,
): { province: Province; city: string } | null;
export function normalizePostalCode(text: string): string;
export function normalizePhone(text: string): string;
export function normalizeIranAddress<T extends object>(address: T): T;
