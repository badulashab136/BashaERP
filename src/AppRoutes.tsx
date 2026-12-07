import { Route, Routes } from 'react-router-dom';
import { Shell } from './shell/Shell';
import { CompanyProfilePage } from './company/CompanyProfilePage';

// All page content has been removed for now ("remove all the content except
// sidebar" — we're rebuilding from scratch). Every URL under the Shell just
// renders a blank content area for the moment, except Company Profile, which
// has been built and is mounted here too so it shows with the sidebar when
// reached from inside the app. (The standalone /company-profile route in
// App.tsx — outside the Shell, no login required — still exists separately.)
export function AppRoutes() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route path="company" element={<CompanyProfilePage />} />
        <Route path="*" element={null} />
      </Route>
    </Routes>
  );
}
