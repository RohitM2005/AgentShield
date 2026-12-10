import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, getDefaultRouteForRole, useAuth } from './auth/AuthContext';
import { ProtectedRoute } from './auth/ProtectedRoute';
import { ToastProvider } from './components/ui/Toast';
import { AgentsPage } from './pages/console/AgentsPage';
import { ApprovalsPage } from './pages/console/ApprovalsPage';
import { AuditPage } from './pages/console/AuditPage';
import { OverviewPage } from './pages/console/OverviewPage';
import { PlaygroundPage } from './pages/console/PlaygroundPage';
import { PoliciesPage } from './pages/console/PoliciesPage';
import { RequestsPage } from './pages/console/RequestsPage';
import { DesignPreviewPage } from './pages/DesignPreviewPage';
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';

function ConsoleIndexRedirect() {
  const { isAuthenticated, user } = useAuth();
  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace />;
  }
  return <Navigate to={getDefaultRouteForRole(user.role)} replace />;
}

export function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/preview" element={<DesignPreviewPage />} />
            <Route path="/app" element={<ConsoleIndexRedirect />} />

            <Route
              path="/app/overview"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <OverviewPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/app/agents"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <AgentsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/app/requests"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <RequestsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/app/approvals"
              element={
                <ProtectedRoute allowedRoles={['ADMIN', 'APPROVER']}>
                  <ApprovalsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/app/audit"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <AuditPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/app/policies"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <PoliciesPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/app/playground"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <PlaygroundPage />
                </ProtectedRoute>
              }
            />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </ToastProvider>
    </AuthProvider>
  );
}

export default App;
