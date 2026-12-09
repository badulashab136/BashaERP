import { Route, Routes } from 'react-router-dom';
import { Shell } from './shell/Shell';
import { CompanyProfileConnected } from './company/CompanyProfileConnected';
import { ChartOfAccountsConnected } from './accounts/ChartOfAccountsConnected';
import { BusinessMastersConnected } from './masters/BusinessMastersConnected';
import { EmployeeMasterConnected } from './people/EmployeeMasterConnected';
import { ImportDataConnected } from './importdata/ImportDataConnected';
import { PurchasingConnected } from './purchase/PurchasingConnected';
import { StyleGuidePage } from './settings/StyleGuidePage';
import { PurchaseOrderPrint } from './purchase/PurchaseOrderPrint';

// All page content has been removed for now ("remove all the content except
// sidebar" — we're rebuilding from scratch). Every URL under the Shell just
// renders a blank content area for the moment, except Company Profile, which
// has been built and is mounted here too so it shows with the sidebar when
// reached from inside the app — and saves to Supabase (via the signed-in
// company's id), unlike the standalone /company-profile route in App.tsx
// (outside the Shell, no login required, localStorage-only) which still
// exists separately.
export function AppRoutes() {
  return (
    <Routes>
      {/* Outside the Shell: the print view is a bare A4 page with no sidebar,
          but still inside the auth and company gates so it can read the
          document and the company's branding. */}
      <Route path="print/po/:id" element={<PurchaseOrderPrint />} />
      <Route element={<Shell />}>
        <Route path="company" element={<CompanyProfileConnected />} />
        <Route path="accounts" element={<ChartOfAccountsConnected />} />
        <Route path="masters" element={<BusinessMastersConnected />} />
        <Route path="employees" element={<EmployeeMasterConnected />} />
        <Route path="import-data" element={<ImportDataConnected />} />
        <Route path="purchasing" element={<PurchasingConnected />} />
        <Route path="style-guide" element={<StyleGuidePage />} />
        <Route path="*" element={null} />
      </Route>
    </Routes>
  );
}
