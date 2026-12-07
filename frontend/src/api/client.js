import axios from 'axios';

// Keep browser requests on the same origin. This lets Vite's development proxy
// and the production web server forward /api to the local API, including when
// the UI is opened through a Dev Tunnel from another device.
const configuredApiBaseUrl = String(import.meta.env.VITE_API_URL || '').trim().replace(/\/$/, '');
const apiBaseUrl = configuredApiBaseUrl || '/api';

const APIClient = axios.create({
  baseURL: apiBaseUrl,
  headers: {
    'Content-Type': 'application/json',
  },
});

let refreshPromise = null;

const clearAuthentication = () => {
  [
    'access_token',
    'refresh_token',
    'role',
    'account_role',
    'user_name',
    'user_email',
    'post_login_path',
    'must_change_password',
  ].forEach((key) => localStorage.removeItem(key));
  window.location.href = '/login';
};

// Request interceptor to attach JWT token
APIClient.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('access_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor to handle token refresh / unauthorized access
APIClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    const isAuthenticationRequest = originalRequest?.url?.startsWith('/auth/');

    if (error.response?.status === 401 && !isAuthenticationRequest && originalRequest && !originalRequest._retry) {
      originalRequest._retry = true;
      const refreshToken = localStorage.getItem('refresh_token');
      if (!refreshToken) {
        clearAuthentication();
        return Promise.reject(error);
      }

      if (!refreshPromise) {
        refreshPromise = axios.post(`${APIClient.defaults.baseURL}/auth/refresh`, {}, {
          headers: { 'Refresh-Token': refreshToken }
        }).then(({ data }) => {
          localStorage.setItem('access_token', data.access_token);
          return data.access_token;
        }).catch((refreshError) => {
          // Keep the session intact during network or server errors. Only an
          // explicitly rejected refresh token means the user must sign in again.
          if ([401, 403].includes(refreshError.response?.status)) clearAuthentication();
          throw refreshError;
        }).finally(() => {
          refreshPromise = null;
        });
      }

      try {
        const newAccessToken = await refreshPromise;
        originalRequest.headers = originalRequest.headers || {};
        originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
        return APIClient(originalRequest);
      } catch (refreshError) {
        return Promise.reject(refreshError);
      }
    }
    return Promise.reject(error);
  }
);

export default APIClient;
