import { loadEmployees } from '../company/CompanyProfilePage';

/**
 * "Prepared By" on every print view is the person actually printing it — the
 * signed-in user — not a manually-typed field. We resolve their auth email to
 * an Employee record (same list Company Profile manages) to show a real name;
 * if no employee record matches, the email itself is shown so the line is
 * never blank.
 */
export function resolvePreparedBy(email: string | null | undefined): string {
  const trimmed = (email || '').trim();
  if (!trimmed) return '—';
  const match = loadEmployees().find(e => e.email.trim().toLowerCase() === trimmed.toLowerCase());
  return match?.nameEn || trimmed;
}

/** 'DD-MM-YYYY' to match every existing print view's date formatting. */
export function printDateToday(): string {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}-${mm}-${d.getFullYear()}`;
}
