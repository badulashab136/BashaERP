import { useCompany } from './CompanyContext';
import { CompanyProfilePage } from './CompanyProfilePage';

// Thin wrapper so CompanyProfilePage itself doesn't have to assume a
// CompanyProvider ancestor — the standalone /company-profile route (no
// login required) renders CompanyProfilePage directly with no companyId,
// so it still falls back to localStorage there.
export function CompanyProfileConnected() {
  const { loading, company, reload } = useCompany();
  if (loading) return <p className="empty">Loading…</p>;
  if (!company) return <p className="empty">No company selected.</p>;
  // Refresh membership data after a save so the header's company name/logo
  // (which come from this same companies row) pick up the change right away.
  return <CompanyProfilePage companyId={company.companyId} onSaved={reload} />;
}
