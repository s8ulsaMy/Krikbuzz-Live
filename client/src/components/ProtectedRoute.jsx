import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { LoadingSpinner } from './LoadingSpinner.jsx';

export function ProtectedRoute({ children, requiredRole = null }) {
  const { isAuthenticated, user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="card" style={{ marginTop: '1rem' }}>
        <LoadingSpinner label="Verifying session..." />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  if (requiredRole && user?.role !== requiredRole) {
    return (
      <section className="card" aria-labelledby="access-denied-heading">
        <h1 id="access-denied-heading" className="card-title">
          Access Restricted
        </h1>
        <p className="muted">
          You do not have permission to view this page. Administrator privileges are required.
        </p>
      </section>
    );
  }

  return children;
}
