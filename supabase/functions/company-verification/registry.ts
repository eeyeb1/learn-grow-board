/** Same rule as the database's normalise_company_number: digits are padded to eight. */
export function normaliseNumber(value: string): string | null {
  const v = value.replace(/\s/g, '').toUpperCase();
  if (/^\d{1,8}$/.test(v)) return v.padStart(8, '0');
  return /^[A-Z0-9]{2}\d{5}[0-9A-Z]$/.test(v) ? v : null;
}
type Address = Record<string, string | undefined> | undefined;
export const formatAddress = (a: Address) => a ? ['care_of', 'premises', 'address_line_1', 'address_line_2', 'locality', 'region', 'postal_code', 'country'].map((k) => a[k]).filter(Boolean).join(', ') : '';
// deno-lint-ignore no-explicit-any
export const toSearchResult = (c: any) => ({ company_number: String(c.company_number ?? ''), company_name: String(c.title ?? ''), company_status: String(c.company_status ?? ''), company_type: String(c.company_type ?? ''), incorporated_on: c.date_of_creation ?? null, registered_office: String(c.address_snippet ?? formatAddress(c.address)) });
// deno-lint-ignore no-explicit-any
export const toProfile = (c: any) => ({ company_number: String(c.company_number ?? ''), company_name: String(c.company_name ?? ''), company_status: String(c.company_status ?? ''), company_type: String(c.type ?? ''), incorporated_on: c.date_of_creation ?? null, registered_office: formatAddress(c.registered_office_address), sic_codes: Array.isArray(c.sic_codes) ? c.sic_codes.slice(0, 6).map(String) : [] });
// deno-lint-ignore no-explicit-any
export const toOfficer = (o: any) => ({ name: String(o.name ?? ''), role: String(o.officer_role ?? '').replace(/-/g, ' '), appointed_on: o.appointed_on ?? null });
