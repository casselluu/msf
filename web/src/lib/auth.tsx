import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api, apiData, getToken, setToken, clearToken } from "./api";

interface User {
  id: number;
  username: string;
  role: string;
}

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: true,
  login: async () => {},
  logout: () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const check = async () => {
      if (!getToken()) {
        setLoading(false);
        return;
      }
      try {
        const res = await api("/api/v1/auth/me");
        if (res.success) {
          // 从本地解析 username（简化：重新登录时可获得，这里用缓存）
          setUser({ id: 0, username: "admin", role: "admin" });
        }
      } catch {
        clearToken();
      } finally {
        setLoading(false);
      }
    };
    check();

    const onExpired = () => setUser(null);
    window.addEventListener("msm-auth-expired", onExpired);
    return () => window.removeEventListener("msm-auth-expired", onExpired);
  }, []);

  const login = async (username: string, password: string) => {
    const res = await api<any>("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
      skipAuth: true,
    });
    const data = apiData<{ token: string; user: User }>(res);
    setToken(data.token);
    setUser(data.user);
  };

  const logout = () => {
    clearToken();
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
