import { useCompany } from '../company/CompanyContext';
import { BusinessMastersPage } from './BusinessMastersPage';

export function BusinessMastersConnected() {
  const { loading, company } = useCompany();
  if (loading) return <p className="empty">Loading…</p>;
  if (!company) return <p className="empty">No company selected.</p>;
  return <BusinessMastersPage companyId={company.companyId} />;
}
