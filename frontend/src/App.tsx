import { useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { getStoredUser } from "./api";
import { AppShell } from "./components";
import type { User } from "./types";
import type { ReactNode } from "react";
import {
  AdminPage, AuthPage, ClockPage, DashboardPage, FdrDetailPage, FdrRegisterPage,
  NotFoundPage, NotificationsPage, ProfilePage, ReportsPage, ReviewPage, SettingsPage, SubmitPage,
} from "./pages";

export default function App() {
  const [user, setUser] = useState<User | null>(() => getStoredUser());
  const location = useLocation();
  function Protected({ children }: { children: ReactNode }) {
    return user ? <>{children}</> : <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  function RoleProtected({ children, allowed }: { children: ReactNode; allowed: string[] }) {
    if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
    return allowed.includes(user.role) ? <>{children}</> : <Navigate to="/dashboard" replace />;
  }
  function AuthOnly({ mode }: { mode: "login" | "signup" }) {
    return user ? <Navigate to="/dashboard" replace /> : <AuthPage mode={mode} onAuthenticated={setUser} />;
  }
  return <Routes>
    <Route path="/login" element={<AuthOnly mode="login" />} />
    <Route path="/signup" element={<AuthOnly mode="signup" />} />
    <Route path="/" element={user ? <Navigate to="/dashboard" replace /> : <Navigate to="/login" replace />} />
    <Route element={<Protected><AppShell user={user!} onSignOut={() => setUser(null)} /></Protected>}>
      <Route path="/dashboard" element={<DashboardPage user={user!} />} />
      <Route path="/fdrs" element={<FdrRegisterPage />} />
      <Route path="/fdrs/:id" element={<FdrDetailPage user={user!} />} />
      <Route path="/submit" element={<RoleProtected allowed={["institution"]}><SubmitPage user={user!} /></RoleProtected>} />
      <Route path="/review" element={<RoleProtected allowed={["officer", "admin"]}><ReviewPage /></RoleProtected>} />
      <Route path="/reports" element={<ReportsPage />} />
      <Route path="/clock" element={<RoleProtected allowed={["admin"]}><ClockPage /></RoleProtected>} />
      <Route path="/notifications" element={<NotificationsPage />} />
      <Route path="/profile" element={<ProfilePage user={user!} onUserUpdated={setUser} />} />
      <Route path="/settings" element={<SettingsPage />} />
      <Route path="/admin" element={<RoleProtected allowed={["admin"]}><AdminPage currentUserId={user?.id ?? ""} /></RoleProtected>} />
    </Route>
    <Route path="*" element={<NotFoundPage />} />
  </Routes>;
}
