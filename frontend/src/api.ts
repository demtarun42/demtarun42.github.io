import type { FdrRecord, FdrStatus, Role, User } from "./types";

const API_BASE = (import.meta.env.VITE_API_BASE_URL || "http://localhost:8000").replace(/\/$/, "");
const TOKEN_KEY = "sanchay.access_token";
const USER_KEY = "sanchay.user";

type ApiUser = {
  id: number;
  full_name: string;
  email: string;
  role: Role;
  institution_id: number | null;
  institution_name?: string | null;
  is_senior?: boolean;
  phone?: string | null;
  designation?: string | null;
  last_login_at?: string | null;
};

type ApiFdr = {
  id: number;
  fdr_number: string;
  account_holder: string;
  bank_name: string;
  principal: number | string;
  interest_rate: number | string;
  start_date: string;
  maturity_date: string;
  status: FdrStatus;
  created_by_id: number;
  institution_id: number;
  created_at: string;
  updated_at: string;
  discrepancy_flags?: string[];
  discrepancy_notes?: string | null;
  scrutiny_remarks?: string | null;
  previous_instrument_id?: number | null;
  verification_source?: string;
};

export function getToken() {
  return sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY);
}

export function getStoredUser(): User | null {
  try {
    const raw = sessionStorage.getItem(USER_KEY) || localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

export function saveSession(token: string, user: User, remember = true) {
  const storage = remember ? localStorage : sessionStorage;
  const otherStorage = remember ? sessionStorage : localStorage;
  otherStorage.removeItem(TOKEN_KEY);
  otherStorage.removeItem(USER_KEY);
  storage.setItem(TOKEN_KEY, token);
  storage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(USER_KEY);
}

function mapUser(raw: ApiUser): User {
  return {
    id: String(raw.id),
    name: raw.full_name,
    email: raw.email,
    role: raw.role,
    department: raw.institution_name || raw.designation || "",
    institution_id: raw.institution_id,
    phone: raw.phone || "",
    designation: raw.designation || "",
    is_senior: Boolean(raw.is_senior),
    last_login_at: raw.last_login_at || undefined,
  };
}

function mapFdr(raw: ApiFdr): FdrRecord {
  return {
    id: String(raw.id),
    fdr_number: raw.fdr_number,
    bank_name: raw.bank_name,
    account_holder: raw.account_holder,
    principal_amount: Number(raw.principal),
    interest_rate: Number(raw.interest_rate),
    issue_date: raw.start_date,
    maturity_date: raw.maturity_date,
    status: raw.status,
    submitted_by: String(raw.created_by_id),
    department: String(raw.institution_id),
    remarks: raw.scrutiny_remarks || raw.discrepancy_notes || "",
    discrepancy_flags: raw.discrepancy_flags || [],
    verification_source: raw.verification_source || "Declared",
    previous_instrument_id: raw.previous_instrument_id ? String(raw.previous_instrument_id) : undefined,
    created_at: raw.created_at,
    updated_at: raw.updated_at,
  };
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (typeof window !== "undefined" && window.location.hostname.endsWith(".github.io")) {
    const method = (init.method || "GET").toUpperCase();
    if (path === "/api/auth/login" && method === "POST") {
      const body = JSON.parse(String(init.body || "{}")) as { email?: string; role?: Role };
      const role: Role = body.role || "institution";
      return {
        access_token: "github-pages-demo-session",
        user: {
          id: role === "admin" ? 1 : role === "officer" ? 2 : 3,
          full_name: role === "admin" ? "Demo Administrator" : role === "officer" ? "Demo Officer" : "PSIT Kanpur",
          email: body.email || `${role}@sanchay.demo`,
          role,
          institution_id: role === "institution" ? 1 : null,
          institution_name: role === "institution" ? "PSIT Kanpur" : null,
          is_senior: false,
        },
      } as T;
    }
    if (path === "/api/auth/signup" && method === "POST") {
      const body = JSON.parse(String(init.body || "{}")) as { full_name?: string; email?: string; institution_name?: string };
      return {
        access_token: "github-pages-demo-session",
        user: {
          id: 3,
          full_name: body.full_name || "Demo Institution",
          email: body.email || "institution@sanchay.demo",
          role: "institution",
          institution_id: 1,
          institution_name: body.institution_name || "Demo Institution",
          is_senior: false,
        },
      } as T;
    }
    if (path === "/api/dashboard") {
      return {
        summary: { total_fdrs: 6, total_value: 12500000, active: 3, expiring: 1, pending_verification: 2 },
        by_status: { Active: 3, Expiring: 1, Submitted: 2 },
        recent_fdrs: [],
        monthly_submissions: [
          { month: "Aug", submitted: 2, verified: 1 },
          { month: "Sep", submitted: 3, verified: 2 },
          { month: "Oct", submitted: 1, verified: 1 },
        ],
      } as T;
    }
    if (path === "/api/notifications") return [] as T;
    if (path === "/api/reports/fdrs") {
      return {
        summary: { total_fdrs: 6, total_value: 12500000, active: 3, matured: 1, released: 1 },
        by_status: [
          { status: "Active", count: 3 },
          { status: "Expiring", count: 1 },
          { status: "Submitted", count: 2 },
        ],
        monthly: [
          { month: "Aug", submitted: 2, verified: 1 },
          { month: "Sep", submitted: 3, verified: 2 },
          { month: "Oct", submitted: 1, verified: 1 },
        ],
      } as T;
    }
    if (path === "/api/admin/overview") {
      return { users: 6, institutions: 3, departments: 3, total_fdrs: 6, pending_verification: 2, service_status: "Demo mode" } as T;
    }
    if (path === "/api/admin/users") return [] as T;
    if (path === "/api/clock") return { frozen_at: null, now: new Date().toISOString() } as T;
    if (path === "/api/audit/verify") return { valid: true, checked_events: 12 } as T;
    if (path.startsWith("/api/fdrs")) return (path === "/api/fdrs" ? [] : {}) as T;
    if (path.startsWith("/api/users/me")) return { id: 3, full_name: "Demo Institution", email: "institution@sanchay.demo", role: "institution", institution_id: 1, institution_name: "PSIT Kanpur" } as T;
  }

  const headers = new Headers(init.headers);
  if (!(init.body instanceof FormData) && init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, { ...init, headers });
  } catch {
    throw new Error(`Can't reach the Sanchay FDR service at ${API_BASE}. Check the backend connection and try again.`);
  }

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const payload = await response.json();
      message = payload.detail || payload.message || payload.error || message;
      if (Array.isArray(message)) {
        message = message.map((entry: { msg?: string } | string) => typeof entry === "string" ? entry : entry.msg).join(", ");
      }
    } catch {
      // Keep the useful HTTP status message when the server does not return JSON.
    }
    const error = new Error(message) as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export async function signIn(email: string, password: string, role: Role): Promise<{ access_token: string; user: User }> {
  const result = await request<{ access_token: string; user: ApiUser }>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password, role }),
  });
  if (!result.access_token || !result.user) throw new Error("The sign-in response did not include a session and account profile.");
  return { access_token: result.access_token, user: mapUser(result.user) };
}

export async function signUp(data: { name: string; email: string; password: string; institution_name: string; aicte_id: string }) {
  const result = await request<{ access_token: string; user: ApiUser }>("/api/auth/signup", {
    method: "POST",
    body: JSON.stringify({
      full_name: data.name,
      email: data.email,
      password: data.password,
      institution_name: data.institution_name,
      aicte_id: data.aicte_id,
    }),
  });
  return { access_token: result.access_token, user: mapUser(result.user) };
}

export async function getDashboard() {
  const raw = await request<{
    summary?: {
      total_fdrs?: number;
      total_value?: number | string;
      active?: number;
      expiring?: number;
      pending_verification?: number;
    };
    by_status?: Partial<Record<FdrStatus, number>>;
    recent_fdrs?: ApiFdr[];
    monthly_submissions?: Array<{ month: string; submitted: number; verified?: number }>;
  }>("/api/dashboard");
  return {
    ...raw,
    summary: raw.summary && { ...raw.summary, total_value: Number(raw.summary.total_value || 0) },
    recent_fdrs: (raw.recent_fdrs || []).map(mapFdr),
  };
}

function collection<T>(response: T[] | { items?: T[]; results?: T[] }): T[] {
  return Array.isArray(response) ? response : response.items || response.results || [];
}

export async function getFdrs(search = "", status = "") {
  const params = new URLSearchParams();
  if (search.trim()) params.set("search", search.trim());
  if (status) params.append("status", status);
  const query = params.toString();
  const result = await request<ApiFdr[] | { items?: ApiFdr[]; results?: ApiFdr[] }>(`/api/fdrs${query ? `?${query}` : ""}`);
  return collection(result).map(mapFdr);
}

export async function getReviewQueue() {
  const params = new URLSearchParams();
  params.append("status", "Submitted");
  params.append("status", "Under Verification");
  const result = await request<ApiFdr[] | { items?: ApiFdr[]; results?: ApiFdr[] }>(`/api/fdrs?${params}`);
  return collection(result).map(mapFdr);
}

export async function getFdr(id: string) {
  return mapFdr(await request<ApiFdr>(`/api/fdrs/${encodeURIComponent(id)}`));
}

export async function submitFdr(data: Omit<FdrRecord, "id" | "status" | "created_at" | "updated_at">) {
  const raw = await request<ApiFdr>("/api/fdrs", {
    method: "POST",
    body: JSON.stringify({
      fdr_number: data.fdr_number,
      account_holder: data.account_holder,
      bank_name: data.bank_name,
      principal: data.principal_amount,
      interest_rate: data.interest_rate,
      start_date: data.issue_date,
      maturity_date: data.maturity_date,
    }),
  });
  return mapFdr(raw);
}

export async function uploadFdrDocument(id: string, file: File) {
  const data = new FormData();
  data.append("file", file);
  return request<{ id: number; filename: string; encrypted: boolean }>(`/api/fdrs/${encodeURIComponent(id)}/uploads`, {
    method: "POST",
    body: data,
  });
}

export async function setFdrStatus(
  id: string,
  status: FdrStatus,
  comment: string,
  dates: { start_date: string; maturity_date: string } | undefined = undefined,
) {
  return mapFdr(await request<ApiFdr>(`/api/fdrs/${encodeURIComponent(id)}/transition`, {
    method: "POST",
    body: JSON.stringify({ status, comment: comment || "Reviewed in the portal.", ...dates }),
  }));
}

export async function verifyFdr(
  record: FdrRecord,
  comment: string,
  bankData: { bank_reference: string; bank_name: string; principal: number; maturity_date: string },
) {
  return request<{ matched: boolean; discrepancies: string[]; verifier: string; fdr: ApiFdr }>(`/api/fdrs/${encodeURIComponent(record.id)}/verify`, {
    method: "POST",
    body: JSON.stringify({
      ...bankData,
      comment: comment || "Bank details checked against the local simulated registry.",
    }),
  });
}

export async function getNotifications() {
  const result = await request<Array<{ id: number; message: string; created_at: string; is_read: boolean; escalated: boolean }> | { items?: Array<{ id: number; message: string; created_at: string; is_read: boolean; escalated: boolean }> }>("/api/notifications");
  return collection(result).map((item) => ({
    id: String(item.id),
    title: item.escalated ? "Senior officer escalation" : "FDR maturity reminder",
    message: item.message,
    created_at: item.created_at,
    read: item.is_read,
  }));
}

export async function getReports() {
  return request<{
    summary?: { total_fdrs?: number; total_value?: number | string; active?: number; matured?: number; released?: number };
    by_status?: Array<{ status: FdrStatus; count: number }>;
    monthly?: Array<{ month: string; submitted: number; verified?: number }>;
  }>("/api/reports/fdrs");
}

export async function updateProfile(data: Partial<User>) {
  const raw = await request<ApiUser>("/api/users/me", {
    method: "PATCH",
    body: JSON.stringify({ full_name: data.name, phone: data.phone, designation: data.designation }),
  });
  return mapUser(raw);
}

export async function updateSettings(data: Record<string, unknown>) {
  return request("/api/users/me/settings", {
    method: "PATCH",
    body: JSON.stringify({ notification_preferences: data }),
  });
}

export async function getAdminStats() {
  return request<{ users?: number; institutions?: number; departments?: number; total_fdrs?: number; pending_verification?: number; service_status?: string }>("/api/admin/overview");
}

export async function getAdminUsers() {
  return request<Array<{ id: number; full_name: string; email: string; role: Role; is_active: boolean; is_senior: boolean }>>("/api/admin/users");
}

export async function createStaffUser(data: { full_name: string; email: string; password: string; role: "officer" | "admin"; is_senior: boolean }) {
  return request("/api/admin/users", { method: "POST", body: JSON.stringify(data) });
}

export async function setUserActive(id: number, active: boolean) {
  return request(`/api/admin/users/${id}/active?active=${active}`, { method: "PATCH" });
}

export async function resetUserPassword(id: number, password: string) {
  return request(`/api/admin/users/${id}/reset-password`, { method: "POST", body: JSON.stringify({ password }) });
}

export async function getClock() {
  return request<{ frozen_at: string | null; now: string }>("/api/clock");
}

export async function setClock(frozen_at: string | null) {
  return request<{ frozen_at: string | null; now: string }>("/api/clock", {
    method: "PUT",
    body: JSON.stringify({ frozen_at }),
  });
}

export async function processNotifications(daysBefore = 30) {
  return request("/api/notifications/process?days_before=" + daysBefore, { method: "POST" });
}

export async function verifyAuditChain() {
  return request<{ valid: boolean; checked_events: number; first_invalid_event_id?: number | null }>("/api/audit/verify");
}

export function formatDate(value?: string) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function formatMoney(value?: number | string) {
  const amount = Number(value);
  if (value === undefined || value === null || Number.isNaN(amount)) return "—";
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(amount);
}

export function logout() {
  const token = getToken();
  if (token) void request("/api/auth/logout", { method: "POST" });
  clearSession();
}
