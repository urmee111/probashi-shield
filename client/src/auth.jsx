import { createContext, startTransition, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import api, { DEMO_PASSWORD, TOKEN_KEY, USER_KEY, clearLegacySession, clearSession, readToken } from './api';

const AuthContext = createContext(null);

function revokeToken() {
  const token = readToken();
  if (token) api.post('/auth/logout', null, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
}

function storedUser() {
  clearLegacySession();
  try {
    return readToken() ? JSON.parse(sessionStorage.getItem(USER_KEY)) : null;
  } catch {
    return null;
  }
}

export function homeFor(role) {
  return { nominee: '/sharing', admin: '/admin', caseworker: '/complaints', agency: '/risk' }[role] ?? '/forensics';
}

// Where a signed-in person goes from the login page: back to the page that sent them there, or their role's home.
export function landingFor(role, location) {
  return (location.pathname === '/login' && location.state?.from) || homeFor(role);
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(storedUser);
  const [switching, setSwitching] = useState(null);
  const navigate = useNavigate();
  const location = useLocation();

  // Clears every trace of the session and resets the URL, so the next sign-in never inherits this page. The user
  // and the URL change in one transition: the router updates in a transition of its own, so otherwise the old
  // page would render once without a user and send itself to the login page as the place to come back to.
  const endSession = useCallback((path) => {
    clearSession();
    startTransition(() => {
      setUser(null);
      navigate(path, { replace: true });
    });
  }, [navigate]);

  // Signing out also revokes the token on the server. The token is passed explicitly because the session is
  // cleared straight away; a failed request still signs out locally.
  const logout = useCallback(() => {
    revokeToken();
    endSession('/');
  }, [endSession]);

  useEffect(() => {
    const expired = () => endSession('/login');
    window.addEventListener('ps:session-expired', expired);
    return () => window.removeEventListener('ps:session-expired', expired);
  }, [endSession]);

  // Revalidate a stored session once on load.
  useEffect(() => {
    if (!readToken()) return;
    api.get('/auth/me')
      .then(({ data }) => {
        sessionStorage.setItem(USER_KEY, JSON.stringify(data.user));
        setUser(data.user);
      })
      .catch(() => {});
  }, []);

  const login = useCallback(async (email, password) => {
    const { data } = await api.post('/auth/login', { email, password });
    clearLegacySession();
    sessionStorage.setItem(TOKEN_KEY, data.token);
    sessionStorage.setItem(USER_KEY, JSON.stringify(data.user));
    startTransition(() => {
      setUser(data.user);
      navigate(landingFor(data.user.role, location), { replace: true });
    });
    return data.user;
  }, [navigate, location]);

  const register = useCallback(async ({ name, email, password }) => {
    await api.post('/auth/register', { name, email, password });
    return login(email, password);
  }, [login]);

  const switchTo = useCallback(async (email) => {
    setSwitching(email);
    try {
      revokeToken();
      return await login(email, DEMO_PASSWORD);
    } finally {
      setSwitching(null);
    }
  }, [login]);

  const value = useMemo(() => ({ user, login, logout, register, switchTo, switching }),
    [user, login, logout, register, switchTo, switching]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
