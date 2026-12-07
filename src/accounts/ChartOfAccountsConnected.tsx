import { useCompany } from '../company/CompanyContext';
import { ChartOfAccountsPage } from './ChartOfAccountsPage';

// Same wrapper pattern as CompanyProfileConnected: supplies the signed-in
// company's id from context, so ChartOfAccountsPage itself doesn't need to
// assume a CompanyProvider ancestor.
export function ChartOfAccountsConnected() {
  const { loading, company } = useCompany();
  if (loading) return <p className="empty">Loading…</p>;
  if (!company) return <p className="empty">No company selected.</p>;
  return <ChartOfAccountsPage companyId={company.companyId} />;
}
