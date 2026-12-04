import { Navigate, Route, Routes } from 'react-router-dom';
import { Shell } from './shell/Shell';
import CompanyProfilePage from './company/CompanyProfilePage';
import TeamPage from './company/TeamPage';
import BusinessMastersPage from './masters/BusinessMastersPage';
import AccountsPage from './accounts/AccountsPage';
import VATReturnPage from './accounting/VATReturnPage';
import ARAPAgingPage from './accounting/ARAPAgingPage';
import OrgChartPage from './orgchart/OrgChartPage';
import PurchaseOrderPage from './purchase/PurchaseOrderPage';
import GoodsInTransitPage from './purchase/GoodsInTransitPage';
import GRNPage from './purchase/GRNPage';
import PurchaseInvoicePage from './purchase/PurchaseInvoicePage';
import InventoryPage from './stock/InventoryPage';
import StockTransferPage from './stock/StockTransferPage';
import CycleCountPage from './stock/CycleCountPage';
import BatchExpiryPage from './stock/BatchExpiryPage';
import SalesOrderPage from './sales/SalesOrderPage';
import DeliveryNotePage from './sales/DeliveryNotePage';
import SalesInvoicePage from './sales/SalesInvoicePage';
import CreditNotePage from './sales/CreditNotePage';
import DispatchPage from './sales/DispatchPage';
import DriverPerformancePage from './sales/DriverPerformancePage';
import DriverAppPage from './sales/DriverAppPage';
import DriverMasterPage from './driver/DriverMasterPage';
import ChatPage from './chat/ChatPage';
import CustomerStatementPage from './sales/CustomerStatementPage';
import PriceListPage from './sales/PriceListPage';
import CostOfSalesPage from './sales/CostOfSalesPage';
export function AppRoutes() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route path="/company"       element={<CompanyProfilePage />} />
        <Route path="/team"          element={<TeamPage />} />
        <Route path="/masters"       element={<BusinessMastersPage />} />
        <Route path="/customer"      element={<Navigate to="/masters" replace />} />
        <Route path="/supplier"      element={<Navigate to="/masters" replace />} />
        <Route path="/accounts"      element={<AccountsPage />} />
        <Route path="/vat-return"    element={<VATReturnPage />} />
        <Route path="/ar-ap-aging"   element={<ARAPAgingPage />} />
        <Route path="/purchase-order" element={<PurchaseOrderPage />} />
        <Route path="/goods-in-transit" element={<GoodsInTransitPage />} />
        <Route path="/grn"           element={<GRNPage />} />
        <Route path="/purchase-invoice" element={<PurchaseInvoicePage />} />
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
        <Route path="/dispatch" element={<DispatchPage />} />
        <Route path="/driver-performance" element={<DriverPerformancePage />} />
        <Route path="/driver-app" element={<DriverAppPage />} />
        <Route path="/driver" element={<DriverMasterPage />} />
        <Route path="/customer-statement" element={<CustomerStatementPage />} />
        <Route path="/price-list" element={<PriceListPage />} />
        <Route path="/cost-of-sales" element={<CostOfSalesPage />} />
        <Route path="/chat" element={<ChatPage />} />
        <Route path="/orgchart"      element={<OrgChartPage />} />
        <Route path="*"              element={<Navigate to="/company" replace />} />
      </Route>
    </Routes>
  );
}
