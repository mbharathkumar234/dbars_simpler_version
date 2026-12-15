import { createContext, useContext, useState, useEffect, ReactNode } from "react";
import { apiFetch } from "../lib/apiClient";

export interface User {
  id: string;
  email: string;
  name: string;
  role: "commuter" | "admin" | "depot_manager" | "conductor" | "driver";
  preferred_lang?: string;
  phone?: string;
  reliability?: number;
}


type Session = { access_token: string; refresh_token: string; user: User };

interface AuthContextType {
  acceptSession: (data: Session) => void;
  user: User | null;
  token: string | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (data: RegisterData) => Promise<void>;
  logout: () => void;
  isAdmin: boolean;
  isDepot: boolean;
  isConductor: boolean;
  isAuthenticated: boolean;
}

interface RegisterData {
  code: string;
  email: string;
  name: string;
  password: string;
  phone?: string;
  preferred_lang?: string;
  role?: string;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  token: null,
  loading: true,
  acceptSession: () => {},
  login: async () => {},
  register: async () => {},
  logout: () => {},
  isAdmin: false,
  isDepot: false,
  isConductor: false,
  isAuthenticated: false,
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(() => localStorage.getItem("bmtc-token"));
  const [loading, setLoading] = useState(true);

  // Restore a saved session once. Sign-in already returns the current user.
  useEffect(() => {
    if (!token || user) {
      setLoading(false);
      return;
    }
    let current = true;
    fetchMe(token)
      .then(profile => {
        if (!current) return;
        if (profile) setUser(profile);
        else {
          localStorage.removeItem("bmtc-token");
          localStorage.removeItem("bmtc-refresh");
          setToken(null);
        }
      })
      .catch(() => { /* A temporary outage should not erase a saved session. */ })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [token, user]);

  useEffect(() => {
    if (!token || !user) return;
    let last = 0;
    const visit = () => {
      if (document.hidden || Date.now() - last < 120000) return;
      last = Date.now();
      void apiFetch("/auth/me/activity", {
        method: "POST", headers: { Authorization: "Bearer " + token },
      }).catch(() => {});
    };
    visit();
    const timer = window.setInterval(visit, 120000);
    document.addEventListener("visibilitychange", visit);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", visit);
    };
  }, [token, user?.id]);

  const acceptSession = (data: Session) => {
    localStorage.setItem("bmtc-token", data.access_token);
    localStorage.setItem("bmtc-refresh", data.refresh_token);
    setToken(data.access_token);
    setUser(data.user);
    window.dispatchEvent(new Event("dbars:signed-in"));
  };

  const login = async (email: string, password: string) => {
    const res = await apiFetch(`/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: "Login failed" }));
      throw new Error(err.detail || "Login failed");
    }
    const data = await res.json();
    acceptSession(data);
  };

  const register = async (regData: RegisterData) => {
    const res = await apiFetch(`/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(regData),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: "Registration failed" }));
      throw new Error(typeof err.detail === "string" ? err.detail : "Check your name, email, password and six-digit code.");
    }
    const data = await res.json();
    acceptSession(data);
  };

  const logout = () => {
    localStorage.removeItem("bmtc-token");
    localStorage.removeItem("bmtc-refresh");
    setToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        acceptSession,
        login,
        register,
        logout,
        isAdmin: user?.role === "admin",
        isDepot: user?.role === "depot_manager",
        isConductor: user?.role === "conductor",
        isAuthenticated: !!user,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

async function fetchMe(token: string): Promise<User | null> {
  const res = await apiFetch(`/auth/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 401 || res.status === 403) return null;
  if (!res.ok) throw new Error("Account service unavailable");
  const data = await res.json();
  return data.user || data;
}

export const useAuth = () => useContext(AuthContext);
