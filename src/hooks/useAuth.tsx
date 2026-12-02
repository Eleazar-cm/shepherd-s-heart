import { createContext, useContext, useEffect, useState, ReactNode } from "react";
import { api, ApiError, getToken, setToken } from "@/lib/api";

export type Role =
  | "admin"
  | "pastor"
  | "finance"
  | "family_head"
  | "aux_secretary"
  | "guest_preacher"
  | "staff"
  | "media_publicity";

export interface AuthUser {
  id: string;
  username: string;
  displayName: string | null;
  roles: Role[];
}

interface AuthCtx {
  user: AuthUser | null;
  loading: boolean;
  rolesLoading: boolean;
  roles: Role[];
  isStaff: boolean;
  isFinance: boolean;
  isPastor: boolean;
  isAdmin: boolean;
  isFamilyHead: boolean;
  isAuxSecretary: boolean;
  isGuestPreacher: boolean;
  /** Media & Publicity team — a narrow role limited to Calendar, Documents & Media, Sunday Schedule, Groups. */
  isMediaPublicity: boolean;
  /** True if the user holds any role beyond plain "member" (staff/finance/pastor/family_head/aux_secretary/guest_preacher/admin). */
  isElevated: boolean;
  hasRole: (role: Role) => boolean;
  login: (username: string, pin: string) => Promise<AuthUser>;
  signOut: () => void;
}

const Ctx = createContext<AuthCtx | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setLoading(false);
      return;
    }
    api
      .get<{ user: AuthUser }>("/auth/me")
      .then(({ user: me }) => setUser(me))
      .catch(() => setToken(null))
      .finally(() => setLoading(false));
  }, []);

  const login = async (username: string, pin: string) => {
    const { token, user: loggedInUser } = await api.post<{ token: string; user: AuthUser }>("/auth/login", {
      username,
      pin,
    });
    setToken(token);
    setUser(loggedInUser);
    return loggedInUser;
  };

  const signOut = () => {
    setToken(null);
    setUser(null);
  };

  const roles = user?.roles ?? [];
  const isStaff = roles.includes("admin") || roles.includes("staff") || roles.includes("pastor");
  const isFinance = roles.includes("admin") || roles.includes("finance");
  const isPastor = roles.includes("admin") || roles.includes("pastor");
  const isAdmin = roles.includes("admin");
  const isFamilyHead = roles.includes("family_head");
  const isAuxSecretary = roles.includes("aux_secretary");
  const isGuestPreacher = roles.includes("guest_preacher");
  const isMediaPublicity = roles.includes("media_publicity");
  const isElevated = isStaff || isFinance || isFamilyHead || isAuxSecretary || isGuestPreacher;
  const hasRole = (role: Role) => roles.includes(role);

  return (
    <Ctx.Provider
      value={{
        user, loading, rolesLoading: false, roles,
        isStaff, isFinance, isPastor, isAdmin, isFamilyHead, isAuxSecretary, isGuestPreacher, isMediaPublicity, isElevated, hasRole,
        login, signOut,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export const useAuth = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAuth must be used within AuthProvider");
  return c;
};

export { ApiError };
