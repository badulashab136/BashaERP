import { useCompany } from '../company/CompanyContext';
import { ImportDataPage } from './ImportDataPage';

export function ImportDataConnected() {
  const { loading, company } = useCompany();
  if (loading) return <p className="empty">Loading…</p>;
  if (!company) return <p className="empty">No company selected.</p>;
  return <ImportDataPage companyId={company.companyId} />;
}
