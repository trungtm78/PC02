import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { createAppQueryClient } from '@/lib/queryClient';
import LoginPage from '@/pages/auth/LoginPage';
import TwoFaPage from '@/pages/auth/TwoFaPage';
import TwoFaSetupPage from '@/pages/auth/TwoFaSetupPage';
import ForgotPasswordPage from '@/pages/auth/ForgotPasswordPage';
import FirstLoginChangePasswordPage from '@/pages/auth/FirstLoginChangePasswordPage';
import EnrollPage from '@/pages/auth/EnrollPage';
import NotFoundPage from '@/pages/NotFoundPage';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { MainLayout } from '@/layouts/MainLayout';
import { FeatureFlagsProvider, FEATURE_MODULES } from '@/lib/features';
import { CompositeModalProvider } from '@/features/_shared/modals/CompositeModalProvider';
import { useAuthHydration } from '@/hooks/useAuthHydration';
import { useXoaKhoDemKhiDoiTaiKhoan } from '@/hooks/useXoaKhoDemKhiDoiTaiKhoan';

const queryClient = createAppQueryClient();

// Compute route elements ONCE at module scope so React Router never sees
// new element identities on re-render. Without this, every App re-render
// (e.g. FeatureFlagsProvider loading) creates new <Route> elements →
// React Router unmounts the active page → user sees blank flash → remount.
const featureRouteElements = FEATURE_MODULES.flatMap((f) => f.renderRoutes());

/**
 * Phải nằm BÊN TRONG `QueryClientProvider` để đọc được kho đệm — đặt ở `App()` thì
 * `useQueryClient` không thấy provider nào.
 */
function DonKhoDemKhiDoiTaiKhoan() {
  useXoaKhoDemKhiDoiTaiKhoan();
  return null;
}

function App() {
  // Hydrates user profile from /auth/me whenever a token exists without a cached profile.
  // Single source of truth — Login/2FA/refresh only manage tokens.
  useAuthHydration();
  return (
    <QueryClientProvider client={queryClient}>
      <DonKhoDemKhiDoiTaiKhoan />
      <BrowserRouter>
        <Routes>
          {/* Public routes */}
          <Route path="/login" element={<LoginPage />} />
          <Route path="/auth/2fa" element={<TwoFaPage />} />
          <Route path="/auth/2fa-setup" element={<TwoFaSetupPage />} />
          <Route path="/auth/first-login-change-password" element={<FirstLoginChangePasswordPage />} />
          <Route path="/auth/enroll" element={<EnrollPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />

          {/* Protected routes under MainLayout — every page below comes
              from a feature module in src/features/*. Adding a new screen
              means creating a new folder there; do NOT add <Route> here.

              Note on flag gating: frontend routes are NOT hidden when a
              feature flag is off. The backend guard returns 404 on API
              calls for disabled features, and `useMenuSections` hides the
              sidebar entry, so users can't navigate there normally. Direct
              URL navigation still mounts the shell, but every API call
              404s. This is intentional — it keeps routing static so
              react-router doesn't remount trees on flag refresh. */}
          <Route
            element={
              <ProtectedRoute>
                <FeatureFlagsProvider>
                  <CompositeModalProvider>
                    <MainLayout />
                  </CompositeModalProvider>
                </FeatureFlagsProvider>
              </ProtectedRoute>
            }
          >
            {featureRouteElements}
            {/* Unknown address: say so inside the layout. Signed out, ProtectedRoute still leads to the sign-in page. */}
            <Route path="*" element={<NotFoundPage />} />
          </Route>

          {/* Redirects */}
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

export default App;
