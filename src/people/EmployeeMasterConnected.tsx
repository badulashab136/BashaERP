import { useCompany } from '../company/CompanyContext';
import { EmployeeMasterPage } from './EmployeeMasterPage';

export function EmployeeMasterConnected() {
  const { loading, company } = useCompany();
  if (loading) return <p className="empty">Loading…</p>;
  if (!company) return <p className="empty">No company selected.</p>;
  return <EmployeeMasterPage companyId={company.companyId} />;
}
