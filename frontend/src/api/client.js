import axios from 'axios';

export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').replace(/\/+$/, '');
export const WS_BASE_URL = (import.meta.env.VITE_WS_BASE_URL || 'ws://localhost:8000').replace(/\/+$/, '');

const ACCESS_KEY = 'relay_access_token';
const REFRESH_KEY = 'relay_refresh_token';

const tokenListeners = new Set();
let authFailureHandler = null;
let refreshPromise = null;

export function getAccessToken() {
  try {
    return localStorage.getItem(ACCESS_KEY);
  } catch {
    return null;
  }
}

export function getRefreshToken() {
  try {
    return localStorage.getItem(REFRESH_KEY);
  } catch {
    return null;
  }
}

export function setTokens({ access, refresh }) {
  try {
    if (access) localStorage.setItem(ACCESS_KEY, access);
    if (refresh) localStorage.setItem(REFRESH_KEY, refresh);
  } catch {
    // Ignore storage quota/access errors
  }
  tokenListeners.forEach((listener) => listener(access || null));
}

export function clearTokens() {
  try {
    localStorage.removeItem(ACCESS_KEY);
    localStorage.removeItem(REFRESH_KEY);
  } catch {
    // Ignore storage access errors
  }
  tokenListeners.forEach((listener) => listener(null));
}

export function subscribeTokenChange(listener) {
  tokenListeners.add(listener);
  return () => tokenListeners.delete(listener);
}

export function setAuthFailureHandler(handler) {
  authFailureHandler = handler;
}

export function triggerAuthFailure(reason) {
  clearTokens();
  if (typeof authFailureHandler === 'function') {
    authFailureHandler(reason);
  }
}

const apiClient = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 15000,
});

const PUBLIC_AUTH_PATHS = ['/api/auth/login/', '/api/auth/register/', '/api/auth/token/refresh/'];

apiClient.interceptors.request.use(
  (config) => {
    const url = config.url || '';
    const isPublicAuth = PUBLIC_AUTH_PATHS.some((path) => url.includes(path));
    if (!isPublicAuth) {
      const token = getAccessToken();
      if (token) {
        config.headers = config.headers || {};
        config.headers.Authorization = `Bearer ${token}`;
      }
    }
    return config;
  },
  (error) => Promise.reject(error),
);

async function performTokenRefresh() {
  const refresh = getRefreshToken();
  if (!refresh) {
    throw new Error('No refresh token available');
  }

  const response = await axios.post(
    `${API_BASE_URL}/api/auth/token/refresh/`,
    { refresh },
    { headers: { 'Content-Type': 'application/json' }, timeout: 10000 },
  );

  const nextAccess = response.data?.access;
  const nextRefresh = response.data?.refresh;
  if (!nextAccess) {
    throw new Error('Invalid token refresh response');
  }

  setTokens({ access: nextAccess, refresh: nextRefresh });
  return nextAccess;
}

export function refreshAccessToken() {
  if (!refreshPromise) {
    refreshPromise = performTokenRefresh().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    const status = error.response?.status;
    const url = originalRequest?.url || '';
    const isPublicAuth = PUBLIC_AUTH_PATHS.some((path) => url.includes(path));

    if (status === 401 && originalRequest && !originalRequest._retry && !isPublicAuth) {
      originalRequest._retry = true;

      try {
        const newAccessToken = await refreshAccessToken();
        originalRequest.headers = originalRequest.headers || {};
        originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
        return apiClient(originalRequest);
      } catch (refreshError) {
        triggerAuthFailure('Your session expired. Please sign in again.');
        return Promise.reject(refreshError);
      }
    }

    return Promise.reject(error);
  },
);

export function extractApiError(error, fallback = 'Something went wrong. Please try again.') {
  const data = error?.response?.data;
  if (!data) {
    if (error?.code === 'ERR_NETWORK' || error?.message === 'Network Error') {
      return 'Unable to reach the Relay server. Verify the backend is running on http://localhost:8000.';
    }
    return error?.message || fallback;
  }

  if (typeof data === 'string') return data;
  if (typeof data.detail === 'string') return data.detail;
  if (Array.isArray(data.non_field_errors) && data.non_field_errors.length > 0) {
    return data.non_field_errors[0];
  }

  // Flatten field-level DRF validation errors into a readable message
  const messages = [];
  for (const [field, value] of Object.entries(data)) {
    const label = field.replace(/_/g, ' ');
    if (Array.isArray(value) && value.length > 0) {
      messages.push(`${label}: ${value[0]}`);
    } else if (typeof value === 'string') {
      messages.push(`${label}: ${value}`);
    }
  }
  return messages.length > 0 ? messages.join(' ') : fallback;
}

export default apiClient;
