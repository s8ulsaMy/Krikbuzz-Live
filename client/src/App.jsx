import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary.jsx';
import { AppLayout } from './layouts/AppLayout.jsx';
import { MatchCentrePage } from './pages/MatchCentrePage.jsx';
import { useApiHealth } from './hooks/useApiHealth.js';

export function App() {
  const { status, error, retry } = useApiHealth();

  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AppLayout apiStatus={status}>
          <Routes>
            <Route
              path="/"
              element={
                <MatchCentrePage
                  apiStatus={status}
                  apiError={error}
                  onRetryHealth={retry}
                />
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AppLayout>
      </BrowserRouter>
    </ErrorBoundary>
  );
}

export default App;
