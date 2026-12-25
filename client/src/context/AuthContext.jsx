import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { setUnauthorizedHandler } from '../services/apiClient.js';
import * as authService from '../services/auth.service.js';

const AUTH_SESSION_KEY = 'krikbuzz:auth_token';

const AuthContext = createContext(null);

function readSessionToken() {
  try {
    if (typeof sessionStorage !== 'undefined') {
      return sessionStorage.getItem(AUTH_SESSION_KEY);
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeSessionToken(token) {
  try {
    if (typeof sessionStorage !== 'undefined') {
      if (token) {
        sessionStorage.setItem(AUTH_SESSION_KEY, token);
      } else {
        sessionStorage.removeItem(AUTH_SESSION_KEY);
      }
    }
  } catch {
    // ignore storage errors
  }
}

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => readSessionToken());
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(() => Boolean(readSessionToken()));
  const skipNextVerifyRef = useRef(false);

  const clearAuth = useCallback(() => {
    setToken(null);
    setUser(null);
    setLoading(false);
    writeSessionToken(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(clearAuth);
    return () => setUnauthorizedHandler(null);
  }, [clearAuth]);

  useEffect(() => {
    let active = true;
    if (!token) {
      setUser(null);
      setLoading(false);
      return undefined;
    }

    if (skipNextVerifyRef.current) {
      skipNextVerifyRef.current = false;
      setLoading(false);
      return undefined;
    }

    setLoading(true);
    authService
      .fetchCurrentUser(token)
      .then((res) => {
        if (!active) return;
        setUser(res?.user ?? null);
      })
      .catch(() => {
        if (!active) return;
        clearAuth();
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [token, clearAuth]);

  const login = useCallback(async ({ email, password }) => {
    const res = await authService.login({ email, password });
    skipNextVerifyRef.current = true;
    writeSessionToken(res.token);
    setToken(res.token);
    setUser(res.user);
    return res;
  }, []);

  const signup = useCallback(async ({ name, email, password }) => {
    const res = await authService.signup({ name, email, password });
    skipNextVerifyRef.current = true;
    writeSessionToken(res.token);
    setToken(res.token);
    setUser(res.user);
    return res;
  }, []);

  const logout = useCallback(() => {
    clearAuth();
  }, [clearAuth]);

  const value = useMemo(
    () => ({
      token,
      user,
      loading,
      isAuthenticated: Boolean(token && user),
      isAdmin: user?.role === 'admin',
      isFan: user?.role === 'fan',
      login,
      signup,
      logout,
    }),
    [token, user, loading, login, signup, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
