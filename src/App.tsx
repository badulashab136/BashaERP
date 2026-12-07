import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './auth/AuthProvider';
import { RequireAuth } from './auth/RequireAuth';
import { CompanyProvider } from './company/CompanyContext';
import { CompanyGate } from './company/CompanyGate';
import { PasswordGate } from './auth/PasswordGate';
import { AppRoutes } from './AppRoutes';
import { CompanyProfilePage } from './company/CompanyProfilePage';

// The Company Profile preview is reachable directly, without signing in —
// it's a standalone build-in-progress page (its own localStorage state, no
// Supabase tie-in yet), so it sits outside the auth/company gate stack below.
// Everything else in the app still requires a signed-in session + company.
function GatedApp() {
  return (
    <AuthProvider>
      <RequireAuth>
        <CompanyProvider>
          <PasswordGate>
            <CompanyGate>
              <AppRoutes />
            </CompanyGate>
          </PasswordGate>
        </CompanyProvider>
      </RequireAuth>
    </AuthProvider>
  );
}

export function App() {
  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/company-profile" element={<CompanyProfilePage />} />
        <Route path="/*" element={<GatedApp />} />
      </Routes>
    </BrowserRouter>
  );
}
