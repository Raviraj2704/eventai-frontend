import axios from 'axios';

// Determine API base URL based on environment
const getOriginURL = () => {
  const raw = import.meta.env.VITE_BACKEND_URL || import.meta.env.VITE_API_BASE_URL;
  return (raw || (import.meta.env.DEV
    ? 'http://localhost:8000'
    : 'https://eventai-backend-8txu.onrender.com')).replace(/\/+$/, '');
};

const getBaseURL = () => {
  const base = getOriginURL();
  return base.endsWith('/api/v1') ? base : `${base}/api/v1`;
};

// Silent non-blocking warm-up so Render + TLS are ready before first user action
if (typeof window !== 'undefined' && !import.meta.env.DEV) {
  const pingOrigin = getOriginURL().replace(/\/api\/v1$/, '');
  fetch(`${pingOrigin}/ping`, { method: 'GET', mode: 'cors', keepalive: true }).catch(() => {});
}

// ============================================
// CLIENT-SIDE CACHE (0ms Tab Switches + Deduplication)
// ============================================
const apiCache = new Map();
const pendingRequests = new Map();
const CACHE_TTL = 60 * 1000;        // 60s hard TTL
const REVALIDATE_AFTER = 15 * 1000; // Background refresh after 15s

const CACHEABLE_ENDPOINTS = [
  '/sessions',
  '/speakers',
  '/announcements',
  '/partnerships',
  '/challenges',
  '/leaderboard',
  '/resources',
  '/connections/contacts',
  '/auth/me',
  '/session-admin/me/roles',
  '/session-hub/days',
];

export const clearApiCache = () => {
  apiCache.clear();
  pendingRequests.clear();
};

const buildCacheKey = (url, config) => {
  const params = config?.params ? JSON.stringify(config.params) : '';
  return `${url || ''}|${params}`;
};

// Create axios instance
const apiClient = axios.create({
  baseURL: getBaseURL(),
  timeout: Number(import.meta.env.VITE_API_TIMEOUT) || 60000,
  headers: {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
  },
  withCredentials: false,
});

// ============================================
// REQUEST INTERCEPTOR
// ============================================
apiClient.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('access_token');
    const url = config.url || '';
    const isPublicEndpoint =
      url.includes('/auth/login') ||
      url.includes('/auth/register') ||
      url.includes('/auth/forgot-password') ||
      url.includes('/auth/request-password-reset') ||
      url.includes('/auth/reset-password') ||
      url.includes('/health') ||
      url.includes('/ping');

    // Cancel protected requests cleanly before hitting the network if no token exists
    if (!token && !isPublicEndpoint) {
      return Promise.reject({ status: 401, silent: true, cancelledNoToken: true });
    }

    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    // Clear client cache immediately on any write/mutation
    const method = (config.method || 'get').toLowerCase();
    if (method !== 'get' && method !== 'head' && method !== 'options') {
      clearApiCache();
    }

    return config;
  },
  (error) => Promise.reject(error)
);

// Global flag outside the interceptor to prevent 401 spam loops
let isLoggingOut = false;

// ============================================
// RESPONSE INTERCEPTOR
// ============================================
apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    // Swallow pre-cancelled unauthenticated requests silently
    if (error?.silent || error?.cancelledNoToken) {
      return Promise.reject(error);
    }

    const currentPath = window.location.pathname;
    const isPublicPage = currentPath === '/login' || currentPath === '/' || currentPath === '/register';

    const status = error.response ? error.response.status : null;
    const data = error.response ? error.response.data : null;

    // Handle 401 Unauthorized - token expired or invalid
    if (status === 401) {
      if (!isLoggingOut) {
        isLoggingOut = true;
        clearApiCache();

        // Clear all auth data completely to break loops
        Object.keys(localStorage)
          .filter((key) => key.startsWith('event'))
          .forEach((key) => localStorage.removeItem(key));

        localStorage.removeItem('access_token');
        localStorage.removeItem('refresh_token');
        localStorage.removeItem('user');
        localStorage.removeItem('user_id');

        if (!isPublicPage) {
          window.dispatchEvent(new Event('auth-token-expired'));
          setTimeout(() => { isLoggingOut = false; }, 2000);

          return Promise.reject({
            status: 401,
            silent: true,
            message: 'Session expired. Please login again.',
            data,
          });
        }
      }
      return Promise.reject({ status: 401, silent: true });
    }

    if (status === 403) {
      return Promise.reject({
        status: 403,
        message: 'You do not have permission to access this resource.',
        data,
      });
    }

    if (status === 404) {
      return Promise.reject({
        status: 404,
        message: 'Resource not found.',
        data,
      });
    }

    if (status === 422) {
      return Promise.reject({
        status: 422,
        message: 'Validation error. Please check your input.',
        errors: data?.detail || data?.errors,
        data,
      });
    }

    if (status >= 500) {
      return Promise.reject({
        status,
        message: 'Server error. Please try again later.',
        data,
      });
    }

    if (!isPublicPage) {
      return Promise.reject({
        status,
        message: data?.message || error.response?.statusText || 'An error occurred',
        data,
      });
    }
    return Promise.reject({ silent: true });
  }
);

// ============================================
// UTILITY FUNCTIONS
// ============================================

export function generateRequestId() {
  return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

export const clearAuthData = () => {
  clearApiCache();
  Object.keys(localStorage)
    .filter((key) => key.startsWith('event'))
    .forEach((key) => localStorage.removeItem(key));

  localStorage.removeItem('access_token');
  localStorage.removeItem('refresh_token');
  localStorage.removeItem('user');
  localStorage.removeItem('user_id');
};

export const setAuthToken = (token) => {
  clearApiCache();
  if (token) {
    localStorage.setItem('access_token', token);
    apiClient.defaults.headers.common['Authorization'] = `Bearer ${token}`;
  }
};

export const getAuthToken = () => localStorage.getItem('access_token');
export const isAuthenticated = () => !!getAuthToken();
export const getAPIBaseURL = () => getBaseURL();

// ============================================
// CACHED GET WITH STALE-WHILE-REVALIDATE
// ============================================
const originalGet = apiClient.get;

apiClient.get = async (url, config) => {
  const isBinary = config?.responseType && config.responseType !== 'json';
  const bypass = Boolean(config?.noCache);
  const shouldCache =
    !isBinary &&
    !bypass &&
    CACHEABLE_ENDPOINTS.some((endpoint) => url?.includes(endpoint));

  if (!shouldCache) {
    return originalGet.call(apiClient, url, config);
  }

  const key = buildCacheKey(url, config);
  const cached = apiCache.get(key);
  const now = Date.now();

  if (cached && now - cached.timestamp < CACHE_TTL) {
    // Silently refresh in background if older than 15s
    if (now - cached.timestamp > REVALIDATE_AFTER && !pendingRequests.has(key)) {
      const bgPromise = originalGet
        .call(apiClient, url, config)
        .then((res) => {
          apiCache.set(key, { response: res, timestamp: Date.now() });
          pendingRequests.delete(key);
          return res;
        })
        .catch(() => {
          pendingRequests.delete(key);
        });
      pendingRequests.set(key, bgPromise);
    }
    return Promise.resolve(cached.response);
  }

  if (pendingRequests.has(key)) {
    return pendingRequests.get(key);
  }

  const requestPromise = originalGet
    .call(apiClient, url, config)
    .then((response) => {
      apiCache.set(key, { response, timestamp: Date.now() });
      pendingRequests.delete(key);
      return response;
    })
    .catch((error) => {
      pendingRequests.delete(key);
      throw error;
    });

  pendingRequests.set(key, requestPromise);
  return requestPromise;
};

export default apiClient;
