import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import apiClient, {
  clearTokens,
  getAccessToken,
  getRefreshToken,
  setAuthFailureHandler,
  setTokens,
  subscribeTokenChange,
} from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const navigate = useNavigate();
  const [user, setUser] = useState(null);
  const [accessToken, setAccessToken] = useState(() => getAccessToken());
  const [isLoading, setIsLoading] = useState(() => Boolean(getAccessToken() || getRefreshToken()));

  useEffect(() => {
    const unsubscribe = subscribeTokenChange((nextToken) => {
      setAccessToken(nextToken);
    });

    const handleStorage = (event) => {
      if (event.key === 'relay_access_token') {
        setAccessToken(event.newValue || null);
      } else if (event.key === null) {
        setAccessToken(null);
      }
    };

    window.addEventListener('storage', handleStorage);
    return () => {
      unsubscribe();
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  useEffect(() => {
    setAuthFailureHandler((reason) => {
      setUser(null);
      setAccessToken(null);
      navigate('/login', {
        replace: true,
        state: reason ? { authNotice: reason } : undefined,
      });
    });
    return () => setAuthFailureHandler(null);
  }, [navigate]);

  useEffect(() => {
    let active = true;
    const token = getAccessToken();
    const refresh = getRefreshToken();

    if (!token && !refresh) {
      setIsLoading(false);
      return;
    }

    apiClient
      .get('/api/auth/me/')
      .then((res) => {
        if (!active) return;
        setUser(res.data);
        setAccessToken(getAccessToken());
      })
      .catch(() => {
        if (!active) return;
        clearTokens();
        setUser(null);
        setAccessToken(null);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async ({ email, password }) => {
    const response = await apiClient.post('/api/auth/login/', { email, password });
    const { user: nextUser, access, refresh } = response.data;
    setTokens({ access, refresh });
    setUser(nextUser);
    setAccessToken(access);
    return nextUser;
  }, []);

  const register = useCallback(async ({ email, password, first_name = '', username = '' }) => {
    const payload = { email, password };
    if (first_name.trim()) payload.first_name = first_name.trim();
    if (username.trim()) payload.username = username.trim();

    const response = await apiClient.post('/api/auth/register/', payload);
    const { user: nextUser, access, refresh } = response.data;
    setTokens({ access, refresh });
    setUser(nextUser);
    setAccessToken(access);
    return nextUser;
  }, []);

  const logout = useCallback(() => {
    clearTokens();
    setUser(null);
    setAccessToken(null);
    navigate('/login', { replace: true });
  }, [navigate]);

  return (
    <AuthContext.Provider
      value={{
        user,
        accessToken,
        isAuthenticated: Boolean(user && accessToken),
        isLoading,
        login,
        register,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
