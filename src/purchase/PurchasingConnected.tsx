import { useCompany } from '../company/CompanyContext';
import { PurchasingPage } from './PurchasingPage';

export function PurchasingConnected() {
  const { loading, company } = useCompany();
  if (loading) return <p className="empty">Loading…</p>;
  if (!company) return <p className="empty">No company selected.</p>;
  return <PurchasingPage companyId={company.companyId} />;
}
