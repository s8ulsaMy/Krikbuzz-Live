import { apiRequest } from './apiClient.js';

export function signup({ name, email, password }) {
  return apiRequest('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ name, email, password }),
  });
}

export function login({ email, password }) {
  return apiRequest('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

export function fetchCurrentUser(token) {
  return apiRequest('/api/auth/me', {
    token,
  });
}
