import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { api, TOKEN_KEY, setUnauthorizedHandler } from '../services/api.js';

const THEME_KEY = 'webscraper_theme';
const URL_HISTORY_KEY = 'webscraper_url_history';
const AppContext = createContext(null);

function readStoredList(key) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function AppProvider({ children }) {
  const [user, setUser] = useState(null);
  const [limits, setLimits] = useState({ plan: 'Free', dailyMax: 15, usedToday: 0, remaining: 15 });
  const [authChecking, setAuthChecking] = useState(true);
  const [theme, setTheme] = useState(() => localStorage.getItem(THEME_KEY) || 'light');
  const [urlHistory, setUrlHistory] = useState(() => readStoredList(URL_HISTORY_KEY));

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  const clearAuth = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    setUser(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    const res = await api.get('/auth/me');
    setUser(res.data.user);
    if (res.data.limits) setLimits(res.data.limits);
    const prefTheme = res.data.user?.preferences?.theme;
    if (prefTheme === 'dark' || prefTheme === 'light') setTheme(prefTheme);
    return res.data;
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(clearAuth);
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) {
      setAuthChecking(false);
      return;
    }
    refreshProfile()
      .catch(() => clearAuth())
      .finally(() => setAuthChecking(false));
  }, [clearAuth, refreshProfile]);

  const toggleTheme = () => {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    if (user) {
      api.patch('/auth/preferences', { theme: next }).catch(() => {});
    }
  };

  const addUrlHistory = useCallback((url) => {
    setUrlHistory((prev) => {
      const next = [url, ...prev.filter((u) => u !== url)].slice(0, 8);
      localStorage.setItem(URL_HISTORY_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const clearUrlHistory = useCallback(() => {
    localStorage.removeItem(URL_HISTORY_KEY);
    setUrlHistory([]);
  }, []);

  return (
    <AppContext.Provider
      value={{
        user,
        setUser,
        limits,
        refreshProfile,
        authChecking,
        theme,
        toggleTheme,
        urlHistory,
        addUrlHistory,
        clearUrlHistory,
        clearAuth,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export const useApp = () => useContext(AppContext);
