import { Route, Routes } from 'react-router-dom';
import { Shell } from './shell/Shell';

// All page content has been removed for now ("remove all the content except
// sidebar" — we're rebuilding from scratch). Every URL under the Shell just
// renders a blank content area for the moment.
export function AppRoutes() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route path="*" element={null} />
      </Route>
    </Routes>
  );
}
