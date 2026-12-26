import axios from 'axios';

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export const api = axios.create({
  baseURL: API_BASE ? `${API_BASE}/api` : '/api',
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

export function getStoredToken() {
  try {
    return localStorage.getItem('krikbuzz_token');
  } catch {
    return null;
  }
}

export function setStoredToken(token) {
  try {
    if (token) {
      localStorage.setItem('krikbuzz_token', token);
    } else {
      localStorage.removeItem('krikbuzz_token');
    }
  } catch {
    // ignore storage failures
  }
}

api.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401 && error.response?.data?.code === 'INVALID_TOKEN') {
      setStoredToken(null);
      window.dispatchEvent(new Event('krikbuzz:auth-expired'));
    }
    return Promise.reject(error);
  }
);

export function getWsBaseUrl() {
  const explicit = import.meta.env.VITE_WS_URL;
  if (explicit) return explicit.replace(/\/$/, '');

  if (API_BASE) {
    const wsProtocol = API_BASE.startsWith('https://') ? 'wss://' : 'ws://';
    const host = API_BASE.replace(/^https?:\/\//, '');
    return `${wsProtocol}${host}/ws`;
  }

  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export function extractApiError(err, fallback = 'Something went wrong. Please try again.') {
  return err?.response?.data?.error || err?.message || fallback;
}
