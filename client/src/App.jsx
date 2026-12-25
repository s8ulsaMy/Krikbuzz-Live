import { BrowserRouter, Navigate, Outlet, Route, Routes, useParams } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary.jsx';
import { ProtectedRoute } from './components/ProtectedRoute.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import { MatchRealtimeProvider } from './context/MatchRealtimeContext.jsx';
import { useApiHealth } from './hooks/useApiHealth.js';
import { AppLayout } from './layouts/AppLayout.jsx';
import { AdminPage } from './pages/AdminPage.jsx';
import { HomePage } from './pages/HomePage.jsx';
import { LeaderboardPage } from './pages/LeaderboardPage.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { MatchCentrePage } from './pages/MatchCentrePage.jsx';
import { PredictionsPage } from './pages/PredictionsPage.jsx';
import { ScorecardPage } from './pages/ScorecardPage.jsx';
import { SignupPage } from './pages/SignupPage.jsx';

function MatchRouteShell() {
  const { matchId } = useParams();
  return (
    <MatchRealtimeProvider matchId={matchId}>
      <Outlet />
    </MatchRealtimeProvider>
  );
}

export function AppRoutes() {
  const { status, error, retry } = useApiHealth();

  return (
    <AppLayout apiStatus={status}>
      <Routes>
        <Route
          path="/"
          element={<HomePage apiStatus={status} apiError={error} onRetryHealth={retry} />}
        />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />

        <Route path="/match/:matchId" element={<MatchRouteShell />}>
          <Route index element={<MatchCentrePage />} />
          <Route path="scorecard" element={<ScorecardPage />} />
          <Route path="predictions" element={<PredictionsPage />} />
          <Route path="leaderboard" element={<LeaderboardPage />} />
        </Route>

        <Route
          path="/admin"
          element={
            <ProtectedRoute requiredRole="admin">
              <AdminPage />
            </ProtectedRoute>
          }
        />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AppLayout>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}

export default App;
