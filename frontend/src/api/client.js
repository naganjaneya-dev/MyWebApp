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

    if (error.response?.status === 401 && !isAuthenticationRequest && !originalRequest._retry) {
      originalRequest._retry = true;
      const refreshToken = localStorage.getItem('refresh_token');
      if (refreshToken) {
        try {
          const res = await axios.post(`${APIClient.defaults.baseURL}/auth/refresh`, {}, {
            headers: { 'Refresh-Token': refreshToken }
          });
          const newAccessToken = res.data.access_token;
          localStorage.setItem('access_token', newAccessToken);
          originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
          return APIClient(originalRequest);
        } catch (refreshError) {
          localStorage.clear();
          window.location.href = '/login';
          return Promise.reject(refreshError);
        }
      } else {
        localStorage.clear();
        window.location.href = '/login';
        return Promise.reject(error);
      }
    }
    return Promise.reject(error);
  }
);

export default APIClient;
