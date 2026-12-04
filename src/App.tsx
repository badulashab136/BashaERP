import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from './auth/AuthProvider';
import { RequireAuth } from './auth/RequireAuth';
import { CompanyProvider } from './company/CompanyContext';
import { CompanyGate } from './company/CompanyGate';
import { PasswordGate } from './auth/PasswordGate';
import { AppRoutes } from './AppRoutes';

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <RequireAuth>
          <CompanyProvider>
            <PasswordGate>
              <CompanyGate>
                <AppRoutes />
              </CompanyGate>
            </PasswordGate>
          </CompanyProvider>
        </RequireAuth>
      </BrowserRouter>
    </AuthProvider>
  );
}
