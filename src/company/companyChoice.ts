// One company the signed-in user belongs to, with the role they hold in it.
export interface Membership {
  companyId: string;
  name: string;
  vatNumber: string | null;
  role: string;
  logoUrl: string | null;
}

// What to show after sign-in: the create form, a list to pick from, or the company to open.
export type CompanyChoice =
  | { kind: 'none' }
  | { kind: 'pick' }
  | { kind: 'open'; companyId: string };

// Decides the screen. A remembered company wins if the user still belongs to it.
// With one company, that company opens directly. With several and none remembered, the user picks.
export function chooseCompany(memberships: Membership[], storedId: string | null): CompanyChoice {
  if (memberships.length === 0) return { kind: 'none' };
  const remembered = memberships.find((m) => m.companyId === storedId);
  if (remembered) return { kind: 'open', companyId: remembered.companyId };
  if (memberships.length === 1) return { kind: 'open', companyId: memberships[0].companyId };
  return { kind: 'pick' };
}

// Saudi VAT numbers are 15 digits. The field is optional, but if filled it must be exactly that.
const VAT_PATTERN = /^\d{15}$/;

// Checks the create-company form. Returns the first problem as a short message, or null when valid.
export function companyFormError(name: string, vatNumber: string): string | null {
  if (!name.trim()) return 'Enter the company name.';
  const vat = vatNumber.trim();
  if (vat && !VAT_PATTERN.test(vat)) return 'VAT number must be 15 digits.';
  return null;
}
