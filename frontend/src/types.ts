export type Role = "institution" | "officer" | "admin";

export type FdrStatus =
  | "Submitted"
  | "Under Verification"
  | "Active"
  | "Expiring"
  | "Matured"
  | "Renewed"
  | "Release Requested"
  | "Released";

export const FDR_STATUSES: FdrStatus[] = [
  "Submitted",
  "Under Verification",
  "Active",
  "Expiring",
  "Matured",
  "Renewed",
  "Release Requested",
  "Released",
];

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  institution_id?: number | null;
  phone?: string;
  designation?: string;
  is_senior?: boolean;
  last_login_at?: string;
  department?: string;
}

export interface FdrRecord {
  id: string;
  fdr_number: string;
  bank_name: string;
  account_holder: string;
  principal_amount: number;
  interest_rate: number;
  issue_date: string;
  maturity_date: string;
  status: FdrStatus;
  submitted_by?: string;
  department?: string;
  remarks?: string;
  discrepancy_flags?: string[];
  verification_source?: string;
  previous_instrument_id?: string;
  created_at?: string;
  updated_at?: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  message?: string;
  created_at?: string;
  read?: boolean;
}
