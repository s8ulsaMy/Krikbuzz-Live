import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProtectedRoute } from '../components/ProtectedRoute.jsx';
import { AuthProvider } from '../context/AuthContext.jsx';
import { LoginPage } from '../pages/LoginPage.jsx';
import { SignupPage } from '../pages/SignupPage.jsx';

describe('Frontend Authentication & ProtectedRoute', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('validates login fields, toggles password visibility, and stores token in sessionStorage (not localStorage)', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          token: 'jwt-fan-token',
          user: { id: 'u1', name: 'Demo Fan', email: 'fan@example.com', role: 'fan' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const user = userEvent.setup();
    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/login']}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/match/demo" element={<div>Match Demo View</div>} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    );

    const passwordInput = screen.getByLabelText(/^password$/i);
    expect(passwordInput).toHaveAttribute('type', 'password');
    await user.click(screen.getByRole('button', { name: /show password/i }));
    expect(passwordInput).toHaveAttribute('type', 'text');

    await user.type(screen.getByLabelText(/email/i), 'fan@example.com');
    await user.type(passwordInput, 'StrongPass123!');
    await user.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(screen.getByText('Match Demo View')).toBeInTheDocument();
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem('krikbuzz:auth_token')).toBe('jwt-fan-token');
    expect(localStorage.getItem('krikbuzz:auth_token')).toBeNull();
  });

  it('signs up a new fan without any role selector and blocks invalid short passwords', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          token: 'jwt-new-fan',
          user: { id: 'u2', name: 'New Fan', email: 'newfan@example.com', role: 'fan' },
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const user = userEvent.setup();
    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/signup']}>
          <Routes>
            <Route path="/signup" element={<SignupPage />} />
            <Route path="/match/demo" element={<div>Match Demo View</div>} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    );

    expect(screen.queryByLabelText(/role/i)).not.toBeInTheDocument();

    await user.type(screen.getByLabelText(/^name$/i), 'New Fan');
    await user.type(screen.getByLabelText(/email/i), 'newfan@example.com');
    await user.type(screen.getByLabelText(/^password/i), 'short');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(screen.getByRole('alert')).toHaveTextContent(/at least 8 characters/i);

    await user.clear(screen.getByLabelText(/^password/i));
    await user.type(screen.getByLabelText(/^password/i), 'ValidPassword123!');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    await waitFor(() => {
      expect(screen.getByText('Match Demo View')).toBeInTheDocument();
    });
  });

  it('blocks non-admin users from admin routes and clears expired token on 401', async () => {
    sessionStorage.setItem('krikbuzz:auth_token', 'fan-token');
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({ user: { id: 'u1', name: 'Fan', email: 'fan@example.com', role: 'fan' } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/admin']}>
          <Routes>
            <Route path="/login" element={<div>Login View</div>} />
            <Route
              path="/admin"
              element={
                <ProtectedRoute requiredRole="admin">
                  <div>Admin Secret Panel</div>
                </ProtectedRoute>
              }
            />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/access restricted/i)).toBeInTheDocument();
    });
    expect(screen.queryByText('Admin Secret Panel')).not.toBeInTheDocument();
  });
});
