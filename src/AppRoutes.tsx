import { Navigate, Route, Routes } from 'react-router-dom';
import { Shell } from './shell/Shell';
import DashboardPage from './dashboard/DashboardPage';
import CompanyProfilePage from './company/CompanyProfilePage';
import TeamPage from './company/TeamPage';
import BusinessMastersPage from './masters/BusinessMastersPage';
import ImportDataPage from './masters/ImportDataPage';
import AccountsPage from './accounts/AccountsPage';
import VATReturnPage from './accounting/VATReturnPage';
import ARAPAgingPage from './accounting/ARAPAgingPage';
import ReceiptVoucherPage from './accounting/ReceiptVoucherPage';
import PaymentVoucherPage from './accounting/PaymentVoucherPage';
import OrgChartPage from './orgchart/OrgChartPage';
import PurchasingPage from './purchase/PurchasingPage';
import InventoryPage from './stock/InventoryPage';
import StockTransferPage from './stock/StockTransferPage';
import CycleCountPage from './stock/CycleCountPage';
import BatchExpiryPage from './stock/BatchExpiryPage';
import SalesOrderPage from './sales/SalesOrderPage';
import DeliveryNotePage from './sales/DeliveryNotePage';
import SalesInvoicePage from './sales/SalesInvoicePage';
import CreditNotePage from './sales/CreditNotePage';
import DispatchManagementPage from './sales/DispatchManagementPage';
import ChatPage from './chat/ChatPage';
import CustomerStatementPage from './sales/CustomerStatementPage';
import PriceListPage from './sales/PriceListPage';
import CostOfSalesPage from './sales/CostOfSalesPage';
export function AppRoutes() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route path="/dashboard"     element={<DashboardPage />} />
        <Route path="/company"       element={<CompanyProfilePage />} />
        <Route path="/team"          element={<TeamPage />} />
        <Route path="/masters"       element={<BusinessMastersPage />} />
        <Route path="/import-data"   element={<ImportDataPage />} />
        <Route path="/customer"      element={<Navigate to="/masters" replace />} />
        <Route path="/supplier"      element={<Navigate to="/masters" replace />} />
        <Route path="/accounts"      element={<AccountsPage />} />
        <Route path="/vat-return"    element={<VATReturnPage />} />
        <Route path="/ar-ap-aging"   element={<ARAPAgingPage />} />
        <Route path="/receipt-voucher" element={<ReceiptVoucherPage />} />
        <Route path="/payment-voucher" element={<PaymentVoucherPage />} />
        <Route path="/purchasing"    element={<PurchasingPage />} />
        <Route path="/purchase-order" element={<Navigate to="/purchasing" replace />} />
        <Route path="/goods-in-transit" element={<Navigate to="/purchasing" replace />} />
        <Route path="/grn"           element={<Navigate to="/purchasing" replace />} />
        <Route path="/purchase-invoice" element={<Navigate to="/purchasing" replace />} />
        <Route path="/inventory"     element={<InventoryPage />} />
        <Route path="/stock-transfer" element={<StockTransferPage />} />
        <Route path="/cycle-count" element={<CycleCountPage />} />
        <Route path="/batch-expiry" element={<BatchExpiryPage />} />
        <Route path="/stockitem"        element={<Navigate to="/masters" replace />} />
        <Route path="/stock-on-hand"    element={<Navigate to="/inventory" replace />} />
        <Route path="/stock-position"   element={<Navigate to="/inventory" replace />} />
        <Route path="/stock-adjustment" element={<Navigate to="/inventory" replace />} />
        <Route path="/sales-order" element={<SalesOrderPage />} />
        <Route path="/delivery-note" element={<DeliveryNotePage />} />
        <Route path="/sales-invoice" element={<SalesInvoicePage />} />
        <Route path="/credit-note" element={<CreditNotePage />} />
        <Route path="/dispatch-management" element={<DispatchManagementPage />} />
        <Route path="/dispatch" element={<Navigate to="/dispatch-management" replace />} />
        <Route path="/driver-performance" element={<Navigate to="/dispatch-management" replace />} />
        <Route path="/driver-app" element={<Navigate to="/dispatch-management" replace />} />
        <Route path="/driver" element={<Navigate to="/dispatch-management" replace />} />
        <Route path="/customer-statement" element={<CustomerStatementPage />} />
        <Route path="/price-list" element={<PriceListPage />} />
        <Route path="/cost-of-sales" element={<CostOfSalesPage />} />
        <Route path="/chat" element={<ChatPage />} />
        <Route path="/orgchart"      element={<OrgChartPage />} />
        <Route path="*"              element={<Navigate to="/dashboard" replace />} />
      </Route>
    </Routes>
  );
}
