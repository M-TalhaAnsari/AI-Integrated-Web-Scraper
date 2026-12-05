import axios from 'axios';

export const TOKEN_KEY = 'webscraper_token';

export const api = axios.create({
  baseURL: 'http://localhost:5000/api',
});

let onUnauthorized = null;
export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn;
}

api.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401 && onUnauthorized && !err.config?.url?.includes('/auth/login')) {
      onUnauthorized();
    }
    return Promise.reject(err);
  }
);
