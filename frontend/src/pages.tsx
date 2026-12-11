import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowRight, ArrowUpRight, BadgeCheck, Bell, Building2, CalendarDays, Check, ChevronRight,
  CircleDollarSign, Clock3, FileCheck2, FilePlus2, Filter, Landmark, Mail, Plus, Search,
  ShieldCheck, Sparkles, Users,
} from "lucide-react";
import type { FormEvent } from "react";
import {
  Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import * as api from "./api";
import { Button, EmptyState, InlineNotice, LoadState, LoadingState, PageHeader, StatusPill, roleLabel } from "./components";
import { FDR_STATUSES } from "./types";
import type { FdrRecord, FdrStatus, Role, User } from "./types";

function useResource<T>(load: () => Promise<T>, dependencies: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    load().then((result) => { if (active) setData(result); })
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : "Something went wrong."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
    // Call-site dependencies explicitly control each resource's refresh lifecycle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...dependencies, refresh]);
  return { data, error, loading, retry: () => setRefresh((n) => n + 1) };
}

function StatCard({ label, value, icon: Icon, color, detail }: { label: string; value: string | number; icon: typeof FileCheck2; color: string; detail: string }) {
  return <div className="stat-card"><div className="stat-top"><span>{label}</span><span className={`stat-icon stat-${color}`}><Icon size={18} /></span></div><strong className="stat-value">{value}</strong><div className="stat-delta"><span className="delta-bullet" />{detail}</div></div>;
}

function Fact({ label, value }: { label: string; value: string }) {
  return <div><small>{label}</small><b>{value}</b></div>;
}

function FdrCard({ record }: { record: FdrRecord }) {
  return <article className="fdr-record-card fdr-card">
    <div className="fdr-record-meta"><span className="discipline-label"><Landmark size={13} />{record.bank_name}</span><StatusPill status={record.status} /></div>
    <h2>FDR {record.fdr_number}</h2>
    <p>{record.account_holder} · Due {api.formatDate(record.maturity_date)}</p>
    <div className="fdr-record-footer"><div className="institution-line"><CircleDollarSign size={14} />Principal amount</div><div className="fdr-record-value">{api.formatMoney(record.principal_amount)} · {record.interest_rate}% p.a.</div></div>
    <div className="fdr-record-bottom"><small className="record-date">Issued {api.formatDate(record.issue_date)}</small><Link to={`/fdrs/${encodeURIComponent(record.id)}`} className="text-link">View FDR <ArrowRight size={14} /></Link></div>
  </article>;
}

export function DashboardPage({ user }: { user: User }) {
  const result = useResource(() => api.getDashboard());
  const summary = result.data?.summary ?? {
    total_fdrs: 0,
    total_value: 0,
    active: 0,
    expiring: 0,
    pending_verification: 0,
  };
  const recent = result.data?.recent_fdrs || [];
  const chartData = result.data?.monthly_submissions || [];
  return <>
    <PageHeader eyebrow={new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" }).toUpperCase()} title={`Welcome back, ${user.name.split(" ")[0]}`} description="Your fixed deposit register, verification queue and maturity outlook." action={<Link className="button button-primary" to="/submit"><Plus size={17} /> Register an FDR</Link>} />
    <div className="welcome-strip"><div className="welcome-copy"><span className="welcome-icon"><Sparkles size={17} /></span><div><strong>A single, trusted view of your deposits.</strong><p>Track fixed deposit receipts from submission through maturity and release.</p></div></div><span className="welcome-art" aria-hidden="true">स</span></div>
    {result.loading ? <LoadingState label="Loading your FDR dashboard…" /> : result.error ? <LoadState error={result.error} retry={result.retry} /> : <>
      <section className="stats-grid" aria-label="FDR register summary">
        <StatCard label="Registered FDRs" value={summary.total_fdrs ?? 0} icon={FileCheck2} color="green" detail="In the register" />
        <StatCard label="Principal value" value={api.formatMoney(summary.total_value)} icon={CircleDollarSign} color="blue" detail="Total recorded deposits" />
        <StatCard label="Active deposits" value={summary.active ?? 0} icon={BadgeCheck} color="amber" detail={`${summary.expiring ?? 0} nearing maturity`} />
        <StatCard label="Awaiting verification" value={summary.pending_verification ?? 0} icon={Clock3} color="violet" detail="Submitted for review" />
      </section>
      <div className="dashboard-grid">
        <section className="panel chart-panel"><div className="panel-heading"><div><h2>FDR submissions</h2><p>Monthly deposits registered and verified</p></div><span className="chart-period">This year <ChevronRight size={14} /></span></div>
          {chartData.length ? <div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><BarChart data={chartData} margin={{ top: 10, right: 12, left: -22, bottom: 0 }}><CartesianGrid stroke="#eef1ed" vertical={false} /><XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill: "#858c85", fontSize: 12 }} dy={10} /><YAxis axisLine={false} tickLine={false} tick={{ fill: "#858c85", fontSize: 11 }} /><Tooltip cursor={{ fill: "#f4f7f3" }} /><Bar dataKey="submitted" name="Submitted" fill="#287c56" radius={[5, 5, 0, 0]} maxBarSize={34} /><Bar dataKey="verified" name="Verified" fill="#d2e7d8" radius={[5, 5, 0, 0]} maxBarSize={34} /></BarChart></ResponsiveContainer></div> : <EmptyState icon={FileCheck2} title="No submission activity yet" detail="Monthly FDR activity will appear here when register records are available." /> }
        </section>
        <section className="panel activity-panel"><div className="panel-heading"><div><h2>Recently registered</h2><p>Latest FDRs in your register</p></div><Link to="/fdrs" className="text-link">View register <ArrowRight size={14} /></Link></div>
          {recent.length ? <div className="activity-list">{recent.slice(0, 5).map((record) => <Link className="activity-item" to={`/fdrs/${encodeURIComponent(record.id)}`} key={record.id}><span className="activity-mark"><Landmark size={15} /></span><div><b>FDR {record.fdr_number}</b><p>{record.bank_name} · {api.formatMoney(record.principal_amount)}</p><small>{api.formatDate(record.created_at)}</small></div><StatusPill status={record.status} /></Link>)}</div> : <EmptyState icon={FileCheck2} title="Your register is ready" detail="Submitted fixed deposit receipts will appear here." />}
        </section>
      </div>
      <section className="panel quick-links"><div className="panel-heading"><div><h2>Quick actions</h2><p>Manage FDR records and upcoming work</p></div></div><div className="quick-link-grid"><QuickLink to="/fdrs" icon={Landmark} title="Open FDR register" text="Find deposits by number or bank" />{user.role === "institution" && <QuickLink to="/submit" icon={FilePlus2} title="Register a deposit" text="Add a fixed deposit receipt" />}{user.role === "admin" && <QuickLink to="/clock" icon={Clock3} title="Simulated Clock" text="Advance the demo system date" />}</div></section>
    </>}
  </>;
}

function QuickLink({ to, icon: Icon, title, text }: { to: string; icon: typeof FileCheck2; title: string; text: string }) {
  return <Link to={to} className="quick-link"><span className="quick-icon"><Icon size={19} /></span><span><b>{title}</b><small>{text}</small></span><ArrowUpRight size={16} className="quick-arrow" /></Link>;
}

export function FdrRegisterPage() {
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState(params.get("q") || "");
  const [submittedQuery, setSubmittedQuery] = useState(params.get("q") || "");
  const [status, setStatus] = useState(params.get("status") || "");
  const result = useResource(() => api.getFdrs(submittedQuery, status), [submittedQuery, status]);
  function search(event: FormEvent) {
    event.preventDefault();
    setSubmittedQuery(query);
    setParams({ ...(query ? { q: query } : {}), ...(status ? { status } : {}) });
  }
  function clearFilters() {
    setQuery(""); setSubmittedQuery(""); setStatus(""); setParams({});
  }
  return <>
    <PageHeader eyebrow="FIXED DEPOSIT REGISTER" title="FDR register" description="Find and track fixed deposit receipts across banks, owners and maturity dates." action={<Link className="button button-primary" to="/submit"><Plus size={17} /> Register an FDR</Link>} />
    <div className="repository-tools"><form className="repository-search" onSubmit={search}><Search size={18} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search FDR number, bank or account holder…" /><Button type="submit">Search</Button></form><select className="filter-select" aria-label="Filter by FDR status" value={status} onChange={(e) => { setStatus(e.target.value); setParams({ ...(query ? { q: query } : {}), ...(e.target.value ? { status: e.target.value } : {}) }); }}><option value="">All statuses</option>{FDR_STATUSES.map((item) => <option key={item}>{item}</option>)}</select><button className="button button-secondary" onClick={clearFilters}><Filter size={16} /> Clear</button></div>
    {result.loading ? <LoadingState label="Loading the FDR register…" /> : result.error ? <LoadState error={result.error} retry={result.retry} /> : result.data?.length ? <><div className="results-meta"><b>{result.data.length} FDR {result.data.length === 1 ? "record" : "records"}</b><span>Filtered by bank, holder, number and status</span></div><div className="repository-grid">{result.data.map((record) => <FdrCard key={record.id} record={record} />)}</div></> : <EmptyState icon={Landmark} title={submittedQuery || status ? "No FDRs match these filters" : "No fixed deposits in the register yet"} detail={submittedQuery || status ? "Try another FDR number, bank, holder or status." : "Register a fixed deposit receipt to start tracking its lifecycle."} action={!submittedQuery && !status && <Link className="button button-secondary" to="/submit"><Plus size={16} /> Register an FDR</Link>} />}
  </>;
}

export function FdrDetailPage({ user }: { user: User }) {
  const { id = "" } = useParams();
  const result = useResource(() => api.getFdr(id), [id]);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionMessage, setActionMessage] = useState("");
  const [actionError, setActionError] = useState("");
  const [renewalStart, setRenewalStart] = useState("");
  const [renewalMaturity, setRenewalMaturity] = useState("");
  if (result.loading) return <><PageHeader title="FDR details" /><LoadingState /></>;
  if (result.error) return <><PageHeader title="FDR details" /><LoadState error={result.error} retry={result.retry} /></>;
  const record = result.data!;
  async function updateStatus(status: FdrStatus, dates?: { start_date: string; maturity_date: string }) {
    setActionBusy(true); setActionMessage(""); setActionError("");
    try {
      await api.setFdrStatus(record.id, status, status === "Release Requested" ? "Institution requested release/refund for this matured instrument." : "Institution submitted an FDR renewal.", dates);
      setActionMessage(`FDR status updated to ${status}.`);
      result.retry();
    } catch (reason) { setActionError(reason instanceof Error ? reason.message : "Could not update this FDR."); }
    finally { setActionBusy(false); }
  }
  const canRequestRelease = user.role === "institution" && record.status === "Matured";
  const canRenew = user.role === "institution" && ["Expiring", "Matured"].includes(record.status);
  const canCompleteRelease = ["officer", "admin"].includes(user.role) && record.status === "Release Requested";
  return <><PageHeader eyebrow={`FIXED DEPOSIT · ${record.fdr_number}`} title={record.bank_name} description="FDR record and lifecycle details." action={<Link to="/fdrs" className="button button-secondary">Back to register</Link>} /><section className="panel detail-panel"><StatusPill status={record.status} /><div className="detail-facts fdr-facts"><Fact label="FDR number" value={record.fdr_number} /><Fact label="Account holder" value={record.account_holder} /><Fact label="Principal amount" value={api.formatMoney(record.principal_amount)} /><Fact label="Interest rate" value={`${record.interest_rate}% p.a.`} /><Fact label="Issue date" value={api.formatDate(record.issue_date)} /><Fact label="Maturity date" value={api.formatDate(record.maturity_date)} /><Fact label="Verification source" value={record.verification_source || "Declared"} /><Fact label="Previous instrument" value={record.previous_instrument_id || "—"} /></div>{record.remarks && <div className="fdr-remarks"><small>Scrutiny remarks</small><p>{record.remarks}</p></div>}{record.discrepancy_flags?.length ? <div className="discrepancy-list" role="alert"><b>Discrepancy flags</b><ul>{record.discrepancy_flags.map((flag) => <li key={flag}>{flag}</li>)}</ul></div> : null}</section>{actionError && <InlineNotice>{actionError}</InlineNotice>}{actionMessage && <InlineNotice tone="success">{actionMessage}</InlineNotice>}{(canRequestRelease || canRenew || canCompleteRelease) && <section className="panel lifecycle-actions"><div><h2>Next action</h2><p>Record a commented request or reviewer decision. SANCHAY does not transfer funds.</p></div>{canRequestRelease && <Button variant="secondary" disabled={actionBusy} onClick={() => updateStatus("Release Requested")}>Request release / refund</Button>}{canRenew && <div className="renewal-fields"><label className="field-label">Renewal issue date<input aria-label="Renewal issue date" type="date" value={renewalStart} onChange={(event) => setRenewalStart(event.target.value)} /></label><label className="field-label">New maturity date<input aria-label="New maturity date" type="date" value={renewalMaturity} onChange={(event) => setRenewalMaturity(event.target.value)} /></label><Button disabled={actionBusy || !renewalStart || !renewalMaturity} onClick={() => updateStatus("Renewed", { start_date: renewalStart, maturity_date: renewalMaturity })}>Request renewal</Button></div>}{canCompleteRelease && <Button disabled={actionBusy} onClick={() => updateStatus("Released")}><Check size={15} /> Approve release decision</Button>}</section>}</>;
}

export function SubmitPage({ user }: { user: User }) {
  const [state, setState] = useState<"editing" | "sending" | "success">("editing");
  const [error, setError] = useState("");
  const [fdrNumber, setFdrNumber] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const values = Object.fromEntries(formData.entries());
    setError(""); setState("sending");
    try {
      if (String(values.maturity_date) <= String(values.issue_date)) {
        throw new Error("The maturity date must be after the issue date.");
      }
      const file = values.document instanceof File && values.document.size ? values.document : undefined;
      if (file && file.size > 5 * 1024 * 1024) throw new Error("The document must be no larger than 5 MB.");
      const record = await api.submitFdr({
        fdr_number: String(values.fdr_number),
        bank_name: String(values.bank_name),
        account_holder: String(values.account_holder),
        principal_amount: Number(values.principal_amount),
        interest_rate: Number(values.interest_rate),
        issue_date: String(values.issue_date),
        maturity_date: String(values.maturity_date),
        submitted_by: user.name,
        department: user.department,
        remarks: String(values.remarks || ""),
      });
      setFdrNumber(record.fdr_number || String(values.fdr_number));
      if (file) {
        try {
          await api.uploadFdrDocument(record.id, file);
        } catch (reason) {
          setError(`FDR ${record.fdr_number} was submitted, but its document upload failed: ${reason instanceof Error ? reason.message : "unknown error"}`);
        }
      }
      setState("success");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to register this FDR.");
      setState("editing");
    }
  }
  if (state === "success") return <section className="success-panel"><span className="success-icon"><Check size={26} /></span><div className="eyebrow">FDR SUBMITTED</div><h1>Your receipt is in the verification queue.</h1><p>FDR {fdrNumber} has been registered with status <b>Submitted</b>. Follow its progress in the FDR register.</p>{error && <InlineNotice>{error}</InlineNotice>}<div className="success-actions"><Link className="button button-primary" to="/fdrs">Open FDR register <ArrowRight size={16} /></Link><button className="button button-secondary" onClick={() => { setError(""); setState("editing"); }}>Register another</button></div></section>;
  return <>
    <PageHeader eyebrow="FIXED DEPOSIT REGISTER" title="Register an FDR" description="Enter the receipt details exactly as shown on the bank-issued fixed deposit receipt." />
    <div className="form-layout"><form className="panel fdr-registration-form" onSubmit={submit}>
      <div className="form-section-heading"><span>01</span><div><h2>Receipt details</h2><p>Bank identification and deposit terms.</p></div></div>
      {error && <InlineNotice>{error}</InlineNotice>}
      <div className="form-row"><label className="field-label">FDR number <span>*</span><input name="fdr_number" required maxLength={60} placeholder="Enter the receipt number" /></label><label className="field-label">Bank name <span>*</span><input name="bank_name" required placeholder="Bank or financial institution" /></label></div>
      <label className="field-label">Account holder <span>*</span><input name="account_holder" required defaultValue={user.name} placeholder="Name on the deposit receipt" /></label>
      <div className="form-row"><label className="field-label">Principal amount (₹) <span>*</span><input name="principal_amount" type="number" min="1" step="0.01" required placeholder="e.g. 250000" /></label><label className="field-label">Interest rate (% p.a.) <span>*</span><input name="interest_rate" type="number" min="0" max="100" step="0.01" required placeholder="e.g. 7.25" /></label></div>
      <div className="form-row"><label className="field-label">Issue date <span>*</span><input name="issue_date" type="date" required /></label><label className="field-label">Maturity date <span>*</span><input name="maturity_date" type="date" required /></label></div>
      <div className="form-section-heading form-section-spaced"><span>02</span><div><h2>Register details</h2><p>Record ownership and any relevant notes.</p></div></div>
      <div className="form-row"><label className="field-label">Department<input name="department" defaultValue={user.department || ""} placeholder="Department or unit" /></label><label className="field-label">Submitted by<input name="submitted_by" defaultValue={user.name} required /></label></div>
      <label className="field-label">Remarks<textarea name="remarks" maxLength={1000} rows={3} placeholder="Optional notes for the verification officer" /></label>
      <label className="field-label">Supporting document<input name="document" type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" /><small>PDF, PNG or JPEG; maximum 5 MB. File type is checked from its contents.</small></label>
      <InlineNotice tone="success">OCR autofill is optional. If Tesseract is unavailable, enter the receipt details manually.</InlineNotice>
      <div className="form-footer"><p>Fields marked <span>*</span> are required. New entries start at <b>Submitted</b>.</p><Button type="submit" disabled={state === "sending"}>{state === "sending" ? <><span className="button-spinner" /> Submitting…</> : <>Submit for verification <ArrowRight size={16} /></>}</Button></div>
    </form><aside className="submission-aside"><div className="aside-tip"><span><ShieldCheck size={18} /></span><h3>Before you submit</h3><ul><li>Use the exact FDR number printed by the bank.</li><li>Check principal, rate and dates against the receipt.</li><li>Submitted records are verified before becoming Active.</li></ul></div><div className="aside-tip muted-tip"><CalendarDays size={18} /><h3>FDR lifecycle</h3><p>Submitted → Under Verification → Active. The register keeps maturity, renewal and release status visible.</p></div></aside></div>
  </>;
}

export function ReviewPage() {
  const result = useResource(() => api.getReviewQueue());
  const [selected, setSelected] = useState<FdrRecord | null>(null);
  const [note, setNote] = useState("");
  const [bankReference, setBankReference] = useState("");
  const [bankName, setBankName] = useState("");
  const [bankPrincipal, setBankPrincipal] = useState("");
  const [bankMaturity, setBankMaturity] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  async function changeStatus(status: FdrStatus) {
    if (!selected) return;
    setBusy(true); setNotice("");
    try {
      if (status === "Active") {
        const verification = await api.verifyFdr(selected, note, {
          bank_reference: bankReference,
          bank_name: bankName,
          principal: Number(bankPrincipal),
          maturity_date: bankMaturity,
        });
        const findings = verification.discrepancies.length ? ` Flags: ${verification.discrepancies.join("; ")}.` : "";
        setNotice(`Simulated bank verification ${verification.matched ? "matched" : "found discrepancies"}.${findings}`);
      } else {
        await api.setFdrStatus(selected.id, status, note);
        setNotice(`FDR moved to ${status}.`);
      }
      setSelected(null); setNote(""); result.retry();
    } catch (reason) { setNotice(reason instanceof Error ? reason.message : "Could not update the FDR status."); }
    finally { setBusy(false); }
  }
  return <>
    <PageHeader eyebrow="VERIFICATION DESK" title="FDR verification" description="Verify submitted receipt details and advance records through the approved lifecycle." />
    {notice && <InlineNotice tone={notice.startsWith("FDR moved") ? "success" : "error"}>{notice}</InlineNotice>}
    {result.loading ? <LoadingState label="Loading the verification queue…" /> : result.error ? <LoadState error={result.error} retry={result.retry} /> : <div className="review-layout"><section className="panel review-queue"><div className="panel-heading"><div><h2>Needs verification</h2><p>{result.data?.length || 0} FDRs in the queue</p></div><span className="queue-count">{result.data?.length || 0}</span></div>{result.data?.length ? result.data.map((record) => <button className={`queue-item ${selected?.id === record.id ? "queue-item-selected" : ""}`} key={record.id} onClick={() => { setSelected(record); setNote(""); setBankReference(record.fdr_number); setBankName(record.bank_name); setBankPrincipal(String(record.principal_amount)); setBankMaturity(record.maturity_date); }}><span className="queue-icon"><Landmark size={18} /></span><span className="queue-text"><b>{record.fdr_number} · {record.bank_name}</b><small>{record.account_holder} · {api.formatMoney(record.principal_amount)}</small><span><StatusPill status={record.status} /><small>Matures {api.formatDate(record.maturity_date)}</small></span></span><ChevronRight size={17} /></button>) : <EmptyState icon={BadgeCheck} title="Verification queue is clear" detail="FDRs with Submitted or Under Verification status will appear here." />}</section>
      <section className="panel review-detail">{selected ? <><div className="review-detail-head"><div className="eyebrow">FDR {selected.fdr_number}</div><StatusPill status={selected.status} /></div><h2>{selected.bank_name}</h2><p className="detail-abstract">Declared values and bank-confirmed values are stored separately. This demo uses a simulated local registry only.</p><div className="detail-facts"><Fact label="Account holder" value={selected.account_holder} /><Fact label="Declared principal" value={api.formatMoney(selected.principal_amount)} /><Fact label="Interest rate" value={`${selected.interest_rate}% p.a.`} /><Fact label="Issue date" value={api.formatDate(selected.issue_date)} /><Fact label="Maturity date" value={api.formatDate(selected.maturity_date)} /><Fact label="Declaration source" value="Institution-declared" /></div>{selected.discrepancy_flags?.length ? <div className="discrepancy-list" role="alert"><b>Discrepancy flags</b><ul>{selected.discrepancy_flags.map((flag) => <li key={flag}>{flag}</li>)}</ul></div> : null}{selected.status === "Under Verification" && <div className="simulated-bank-fields"><b>Simulated bank values · no bank connection</b><div className="form-row"><label className="field-label">Bank reference<input value={bankReference} onChange={(event) => setBankReference(event.target.value)} /></label><label className="field-label">Bank name<input value={bankName} onChange={(event) => setBankName(event.target.value)} /></label></div><div className="form-row"><label className="field-label">Confirmed principal<input type="number" step="0.01" value={bankPrincipal} onChange={(event) => setBankPrincipal(event.target.value)} /></label><label className="field-label">Confirmed maturity<input type="date" value={bankMaturity} onChange={(event) => setBankMaturity(event.target.value)} /></label></div></div>}<label className="field-label review-note">Reviewer comment <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="Add a comment to this review action" required /></label><div className="review-actions">{selected.status === "Submitted" && <Button variant="secondary" disabled={busy || !note.trim()} onClick={() => changeStatus("Under Verification")}>Start verification</Button>}{selected.status === "Under Verification" && <Button disabled={busy || !note.trim() || !bankReference || !bankName || !bankPrincipal || !bankMaturity} onClick={() => changeStatus("Active")}><Check size={15} /> Compare with simulated bank data</Button>}</div></> : <EmptyState icon={FileCheck2} title="Select an FDR to verify" detail="Choose a record from the queue to review its receipt and status history." />}</section></div>}
  </>;
}

export function ReportsPage() {
  const result = useResource(() => api.getReports());
  const summary = result.data?.summary || {};
  const monthly = result.data?.monthly || [];
  const statuses = result.data?.by_status || [];
  const palette = ["#287c56", "#d9a441", "#718eb4", "#bc775e", "#8ba88a", "#aaa2c5", "#548a82", "#9d705e"];
  return <>
    <PageHeader eyebrow="REGISTER INSIGHTS" title="FDR reports" description="Track deposit balances, lifecycle status and monthly verification." action={<button className="button button-secondary" onClick={() => window.print()}>Print report</button>} />
    {result.loading ? <LoadingState label="Preparing FDR reports…" /> : result.error ? <LoadState error={result.error} retry={result.retry} /> : <>
      <div className="stats-grid report-stats"><StatCard label="Registered FDRs" value={summary.total_fdrs ?? 0} icon={FileCheck2} color="green" detail="All recorded deposits" /><StatCard label="Principal value" value={api.formatMoney(summary.total_value)} icon={CircleDollarSign} color="blue" detail="Total deposited" /><StatCard label="Active" value={summary.active ?? 0} icon={BadgeCheck} color="amber" detail="Currently earning interest" /><StatCard label="Matured / released" value={(summary.matured ?? 0) + (summary.released ?? 0)} icon={Clock3} color="violet" detail="Completed lifecycle" /></div>
      <div className="reports-grid"><section className="panel"><div className="panel-heading"><div><h2>FDR submissions</h2><p>Monthly submissions and verifications</p></div></div>{monthly.length ? <div className="report-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={monthly} margin={{ top: 10, right: 12, left: -18, bottom: 0 }}><CartesianGrid stroke="#eef1ed" vertical={false} /><XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill: "#858c85", fontSize: 12 }} dy={8} /><YAxis axisLine={false} tickLine={false} tick={{ fill: "#858c85", fontSize: 11 }} /><Tooltip /><Bar dataKey="submitted" name="Submitted" fill="#287c56" radius={[5, 5, 0, 0]} /><Bar dataKey="verified" name="Verified" fill="#bbdac5" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer></div> : <EmptyState icon={FileCheck2} title="No report data yet" detail="FDR submission activity will appear when records are available." />}</section>
        <section className="panel"><div className="panel-heading"><div><h2>Lifecycle status</h2><p>Current FDR distribution</p></div></div>{statuses.length ? <div className="discipline-chart"><ResponsiveContainer width="100%" height="75%"><PieChart><Pie data={statuses} dataKey="count" nameKey="status" innerRadius={62} outerRadius={92} paddingAngle={4}>{statuses.map((_, index) => <Cell key={index} fill={palette[index % palette.length]} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer><div className="discipline-legend">{statuses.map((item, index) => <div key={item.status}><i style={{ backgroundColor: palette[index % palette.length] }} /><span>{item.status}</span><b>{item.count}</b></div>)}</div></div> : <EmptyState icon={FileCheck2} title="No lifecycle data" detail="Status totals will appear once FDRs are registered." />}</section></div>
    </>}
  </>;
}

export function NotificationsPage() {
  const result = useResource(() => api.getNotifications());
  return <><PageHeader eyebrow="YOUR ACCOUNT" title="Notifications" description="Updates about FDR submissions, verification and maturity." />{result.loading ? <LoadingState /> : result.error ? <LoadState error={result.error} retry={result.retry} /> : result.data?.length ? <section className="panel notification-list">{result.data.map((item) => <article className="notification-item" key={item.id}><span className={`notification-icon ${item.read ? "" : "notification-unread"}`}><Bell size={17} /></span><div><h2>{item.title}</h2><p>{item.message || "You have a new FDR register update."}</p><small>{api.formatDate(item.created_at)}</small></div>{!item.read && <span className="unread-label">New</span>}</article>)}</section> : <EmptyState icon={Bell} title="No notifications yet" detail="FDR verification and maturity updates will appear here." />}</>;
}

export function ClockPage() {
  const result = useResource(() => api.getClock());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [demoDate, setDemoDate] = useState("");
  async function updateClock(reset = false) {
    setBusy(true); setError("");
    try {
      if (!reset && !demoDate) throw new Error("Choose a demonstration date first.");
      await api.setClock(reset ? null : `${demoDate}T12:00:00Z`);
      result.retry();
    }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to update the simulated clock."); }
    finally { setBusy(false); }
  }
  return <><PageHeader eyebrow="ADMINISTRATOR · SIMULATION" title="Simulated Clock" description="Advance the fictional system date to demonstrate reminders, maturity transitions and escalations." />{result.loading ? <LoadingState label="Loading the simulated clock…" /> : result.error ? <LoadState error={result.error} retry={result.retry} /> : <section className="panel clock-panel clock-page"><span className="clock-illustration"><Clock3 size={22} /></span><h2>Demo system date</h2><p>Current simulated date: <b>{new Date(result.data!.now).toLocaleString()}</b></p>{result.data!.frozen_at && <div className="clock-confirmation">Simulated date override is active.</div>}{error && <InlineNotice>{error}</InlineNotice>}<label className="field-label">Advance to<input aria-label="Advance simulated date to" type="date" value={demoDate} onChange={(event) => setDemoDate(event.target.value)} /></label><div className="clock-actions"><Button disabled={busy || !demoDate} onClick={() => updateClock()}>Advance date</Button><Button variant="secondary" disabled={busy || !result.data!.frozen_at} onClick={() => updateClock(true)}>Use real system date</Button></div><p className="prototype-note">This control affects demo records only; no bank or payment action occurs.</p></section>}</>;
}

export function AdminPage({ currentUserId }: { currentUserId: string }) {
  const result = useResource(() => api.getAdminStats());
  const users = useResource(() => api.getAdminUsers());
  const [audit, setAudit] = useState<{ valid: boolean; checked_events: number } | null>(null);
  const [auditError, setAuditError] = useState("");
  const [checking, setChecking] = useState(false);
  const [userError, setUserError] = useState("");
  const [userMessage, setUserMessage] = useState("");
  const [userBusy, setUserBusy] = useState(false);
  async function verifyChain() {
    setChecking(true); setAuditError("");
    try { setAudit(await api.verifyAuditChain()); }
    catch (reason) { setAuditError(reason instanceof Error ? reason.message : "Could not verify the audit chain."); }
    finally { setChecking(false); }
  }
  async function createStaff(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form).entries());
    setUserBusy(true); setUserError(""); setUserMessage("");
    try {
      await api.createStaffUser({
        full_name: String(values.full_name),
        email: String(values.email),
        password: String(values.password),
        role: String(values.role) as "officer" | "admin",
        is_senior: values.is_senior === "on",
      });
      form.reset(); setUserMessage("Staff account created."); users.retry(); result.retry();
    } catch (reason) { setUserError(reason instanceof Error ? reason.message : "Could not create the account."); }
    finally { setUserBusy(false); }
  }
  async function toggleActive(id: number, active: boolean) {
    setUserError(""); setUserMessage("");
    try { await api.setUserActive(id, !active); setUserMessage(`Account ${active ? "deactivated" : "activated"}.`); users.retry(); }
    catch (reason) { setUserError(reason instanceof Error ? reason.message : "Could not update the account."); }
  }
  return <><PageHeader eyebrow="SYSTEM ADMINISTRATOR" title="Administration" description="Manage prototype operations, authorized accounts and the tamper-evident audit chain." />{result.loading ? <LoadingState label="Loading administration overview…" /> : result.error ? <LoadState error={result.error} retry={result.retry} /> : <><div className="stats-grid admin-stats"><StatCard label="User accounts" value={result.data?.users ?? 0} icon={Users} color="green" detail="Portal accounts" /><StatCard label="Institutions" value={result.data?.institutions ?? 0} icon={Building2} color="blue" detail="Fictional demo institutions" /><StatCard label="FDR records" value={result.data?.total_fdrs ?? 0} icon={FileCheck2} color="amber" detail="Total registered" /><StatCard label="Awaiting verification" value={result.data?.pending_verification ?? 0} icon={Clock3} color="violet" detail="Submitted or under review" /></div><section className="panel system-panel"><div className="panel-heading"><div><h2>Local prototype services</h2><p>FDR data remains in the configured local database.</p></div><span className="system-status"><i /> {result.data?.service_status || "Connected"}</span></div><div className="admin-shortcuts"><Link to="/review" className="button button-secondary">Open review desk <ArrowRight size={15} /></Link><Link to="/clock" className="button button-secondary">Open Simulated Clock <ArrowRight size={15} /></Link><Button variant="secondary" disabled={checking} onClick={verifyChain}>{checking ? "Checking…" : "Verify audit chain"}</Button></div>{audit && <p className={audit.valid ? "audit-valid" : "audit-invalid"}>{audit.valid ? "Audit chain valid" : "Audit chain check failed"} · {audit.checked_events} entries checked. Tamper-evident, not tamper-proof.</p>}{auditError && <InlineNotice>{auditError}</InlineNotice>}</section><section className="admin-management"><div className="panel"><div className="panel-heading"><div><h2>Create a staff account</h2><p>Only officers and administrators can be created here.</p></div></div>{userError && <InlineNotice>{userError}</InlineNotice>}{userMessage && <InlineNotice tone="success">{userMessage}</InlineNotice>}<form onSubmit={createStaff}><div className="form-row"><label className="field-label">Full name<input name="full_name" required /></label><label className="field-label">Email<input name="email" type="email" required /></label></div><div className="form-row"><label className="field-label">Role<select name="role"><option value="officer">AICTE Regulation Bureau Officer</option><option value="admin">System Administrator</option></select></label><label className="field-label">Temporary password<input name="password" type="password" minLength={12} required /></label></div><label className="setting-row"><span><b>Senior officer</b><small>Receives overdue-item escalations.</small></span><input type="checkbox" name="is_senior" /><span className="toggle-track" aria-hidden="true"><i /></span></label><Button disabled={userBusy}>{userBusy ? "Creating…" : "Create account"}</Button></form></div><div className="panel"><div className="panel-heading"><div><h2>User management</h2><p>Activate or deactivate local prototype accounts.</p></div></div>{users.loading ? <LoadingState label="Loading users…" /> : users.error ? <LoadState error={users.error} retry={users.retry} /> : <div className="admin-user-list">{users.data?.map((account) => <div className="admin-user-row" key={account.id}><div><b>{account.full_name}</b><small>{account.email} · {account.role}{account.is_senior ? " · Senior" : ""}</small></div><span>{account.is_active ? "Active" : "Inactive"}</span><Button variant="secondary" disabled={String(account.id) === currentUserId} onClick={() => toggleActive(account.id, account.is_active)}>{account.is_active ? "Deactivate" : "Activate"}</Button></div>)}</div>}</div></section></>}</>;
}

export function ProfilePage({ user, onUserUpdated }: { user: User; onUserUpdated: (user: User) => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const data = Object.fromEntries(new FormData(event.currentTarget).entries());
    setBusy(true); setError(""); setMessage("");
    try {
      const updated = await api.updateProfile({ name: String(data.name), phone: String(data.phone), designation: String(data.designation), email: user.email });
      const next = { ...user, ...updated }; onUserUpdated(next); localStorage.setItem("sanchay.user", JSON.stringify(next)); setMessage("Your account details have been updated.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to update your account."); }
    finally { setBusy(false); }
  }
  return <><PageHeader eyebrow="YOUR ACCOUNT" title="My profile" description="Keep your contact details up to date." /><form className="panel profile-form" onSubmit={save}><div className="profile-identity"><span className="avatar avatar-large">{user.name.split(/\s+/).slice(0, 2).map((x) => x[0]).join("").toUpperCase()}</span><div><h2>{user.name}</h2><p>{roleLabel(user.role)}</p></div></div>{error && <InlineNotice>{error}</InlineNotice>}{message && <InlineNotice tone="success">{message}</InlineNotice>}<div className="form-row"><label className="field-label">Full name<input name="name" defaultValue={user.name} required /></label><label className="field-label">Email address<input type="email" value={user.email} disabled /></label></div><div className="form-row"><label className="field-label">Phone<input name="phone" type="tel" defaultValue={user.phone || ""} /></label><label className="field-label">Designation<input name="designation" defaultValue={user.designation || ""} placeholder="Your role or title" /></label></div><div className="profile-readonly"><span>Account role</span><b>{roleLabel(user.role)}</b><small>Last sign in: {user.last_login_at ? api.formatDate(user.last_login_at) : "Not recorded"}</small></div><div className="form-footer"><span /> <Button disabled={busy}>{busy ? "Saving…" : "Save changes"}</Button></div></form></>;
}

export function SettingsPage() {
  const [settings, setSettings] = useState({ fdr_updates: true, verification_updates: true, maturity_reminders: true });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function save() {
    setBusy(true); setError(""); setMessage("");
    try { await api.updateSettings(settings); setMessage("Your FDR notification preferences have been saved."); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not save your settings."); }
    finally { setBusy(false); }
  }
  return <><PageHeader eyebrow="YOUR ACCOUNT" title="Settings" description="Choose which FDR register updates you’d like to receive." />{error && <InlineNotice>{error}</InlineNotice>}{message && <InlineNotice tone="success">{message}</InlineNotice>}<section className="panel settings-panel"><div className="settings-title"><span className="settings-icon"><Mail size={18} /></span><div><h2>Email notifications</h2><p>Manage the FDR updates sent to your registered address.</p></div></div><SettingToggle label="FDR status changes" description="When a receipt is submitted, verified, renewed or released." value={settings.fdr_updates} onChange={(value) => setSettings({ ...settings, fdr_updates: value })} /><SettingToggle label="Verification updates" description="Notes and decisions from reviewing officers." value={settings.verification_updates} onChange={(value) => setSettings({ ...settings, verification_updates: value })} /><SettingToggle label="Maturity reminders" description="Reminders for FDRs approaching their maturity date." value={settings.maturity_reminders} onChange={(value) => setSettings({ ...settings, maturity_reminders: value })} /><div className="settings-footer"><span>Preferences are saved to your account.</span><Button onClick={save} disabled={busy}>{busy ? "Saving…" : "Save preferences"}</Button></div></section><section className="panel security-panel"><div><span className="settings-icon"><ShieldCheck size={18} /></span><div><h2>Account security</h2><p>Your session is protected with secure, token-based authentication.</p></div></div><Link to="/profile" className="text-link">Manage your profile <ArrowRight size={14} /></Link></section></>;
}

function SettingToggle({ label, description, value, onChange }: { label: string; description: string; value: boolean; onChange: (value: boolean) => void }) {
  return <label className="setting-row"><span><b>{label}</b><small>{description}</small></span><input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} /><span className="toggle-track" aria-hidden="true"><i /></span></label>;
}

const roles: { id: Role; label: string; helper: string }[] = [
  { id: "institution", label: "Institution", helper: "Register and track deposits" },
  { id: "officer", label: "AICTE Officer", helper: "Verify submitted FDRs" },
  { id: "admin", label: "Administrator", helper: "Manage portal operations" },
];

export function AuthPage({ mode, onAuthenticated }: { mode: "login" | "signup"; onAuthenticated: (user: User) => void }) {
  const [role, setRole] = useState<Role>("institution");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [password, setPassword] = useState("");
  const [resetNotice, setResetNotice] = useState("");
  const navigate = useNavigate();
  const location = useLocation();
  const authState = location.state as { from?: string; signupComplete?: boolean } | null;
  const isSignup = mode === "signup";
  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    try {
      if (isSignup) {
        if (String(values.password) !== String(values.confirm_password)) {
          throw new Error("The password and confirmation do not match.");
        }
        const result = await api.signUp({
          name: String(values.name),
          email: String(values.email),
          password: String(values.password),
          institution_name: String(values.institution_name),
          aicte_id: String(values.aicte_id),
        });
        const token = result.access_token;
        if (token && result.user) {
          api.saveSession(token, result.user, Boolean(values.remember));
          onAuthenticated(result.user);
          navigate("/dashboard", { replace: true });
        } else {
          navigate("/login", { replace: true, state: { signupComplete: true } });
        }
      } else {
        const result = await api.signIn(String(values.email), String(values.password), role);
        if (result.user.role !== role) { setError(`This account is registered as ${roleLabel(result.user.role)}. Choose that role to sign in.`); return; }
        api.saveSession(result.access_token, result.user, Boolean(values.remember));
        onAuthenticated(result.user);
        const returnTo = authState?.from;
        const destination = returnTo && returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : "/dashboard";
        navigate(destination, { replace: true });
      }
    } catch (reason) { setError(reason instanceof Error ? reason.message : "We couldn’t complete that request."); }
    finally { setBusy(false); }
  }
  return   <div className="auth-page">
  <div className="auth-showcase"><div className="auth-brand"><div className="brand-seal"><span>S</span></div><div><strong>SANCHAY</strong><small>FDR register</small></div></div><div className="auth-showcase-copy"><div className="eyebrow">FIXED DEPOSIT REGISTER</div><h1>Every receipt,<br /><em>in view.</em></h1><p>One workspace for institution-declared FDRs, simulated bank checks, maturity and release decisions.</p><div className="showcase-stat"><span className="showcase-line" /><div><b>Clear from submission to release.</b><small>Fictional demo data. No money is transferred.</small></div></div></div><div className="auth-visual"><div className="visual-ring ring-one" /><div className="visual-ring ring-two" /><div className="visual-center"><span>S</span></div><span className="visual-spark spark-one">✳</span><span className="visual-spark spark-two">✳</span><span className="visual-node node-one" /><span className="visual-node node-two" /><div className="visual-caption">DECLARATION · REVIEW · MATURITY</div></div><div className="auth-showcase-footer"><span>Academic prototype</span><span>Simulated bank verification</span></div></div>
  <div className="auth-main"><div className="auth-mobile-brand"><div className="brand-seal"><span>S</span></div><div><strong>SANCHAY</strong><small>FDR register</small></div></div><div className="auth-form-wrap"><div className="auth-welcome"><div className="eyebrow">{isSignup ? "INSTITUTION REGISTRATION" : "SECURE ACCOUNT ACCESS"}</div><h2>{isSignup ? "Create your account" : "Sign in to Sanchay"}</h2><p>{isSignup ? "Institution users can self-register. Staff accounts are admin-created." : "Continue to your FDR workspace."}</p></div>{isSignup ? <div className="role-label">Account type · Institution user</div> : <><div className="role-label">Continue as</div><div className="role-tabs" role="tablist" aria-label="Choose your account role">{roles.map((item) => <button type="button" role="tab" aria-selected={role === item.id} key={item.id} className={role === item.id ? "role-tab selected" : "role-tab"} onClick={() => setRole(item.id)}>{item.label}</button>)}</div></>}<form className="auth-form" onSubmit={handleSubmit}>{authState?.signupComplete && !isSignup && <InlineNotice tone="success">Your account is ready. Sign in to continue.</InlineNotice>}{error && <InlineNotice>{error}</InlineNotice>}{resetNotice && <InlineNotice tone="success">{resetNotice}</InlineNotice>}{isSignup && <><label className="field-label">Full name<input name="name" required autoComplete="name" placeholder="Your name" /></label><label className="field-label">Institution name<input name="institution_name" required autoComplete="organization" placeholder="Registered institution name" /></label><label className="field-label">AICTE institution ID<input name="aicte_id" required maxLength={40} placeholder="Institution ID" /></label></>}<label className="field-label">Email address<input name="email" type="email" required autoComplete="email" placeholder="you@example.edu" /></label><label className="field-label">Password<span className="password-wrap"><input name="password" type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} required minLength={isSignup ? 12 : undefined} autoComplete={isSignup ? "new-password" : "current-password"} placeholder={isSignup ? "At least 12 characters" : "Enter your password"} /><button type="button" onClick={() => setShowPassword(!showPassword)}>{showPassword ? "Hide" : "Show"}</button></span></label>{isSignup && <><div className="password-strength"><span>Password strength</span><b>{password.length >= 12 && /[A-Z]/.test(password) && /[a-z]/.test(password) && /\d/.test(password) && /[^A-Za-z0-9]/.test(password) ? "Strong" : password.length >= 8 ? "Add a number, symbol and mixed case" : "Too short"}</b></div><label className="field-label">Confirm password<input name="confirm_password" type={showPassword ? "text" : "password"} required autoComplete="new-password" /></label></>}{!isSignup && <div className="auth-options"><label><input type="checkbox" name="remember" /> Remember me</label><button type="button" onClick={() => { const link = `${window.location.origin}/reset-password?email=${encodeURIComponent(String(new FormData(document.querySelector(".auth-form") as HTMLFormElement).get("email") || ""))}`; console.info("SANCHAY simulated password reset link:", link); setResetNotice(`Password reset is simulated. The link was written to the browser console: ${link}`); }}>Forgot password?</button></div>}<Button className="auth-submit" disabled={busy}>{busy ? <><span className="button-spinner" /> Please wait…</> : <>{isSignup ? "Create account" : "Sign in"} <ArrowRight size={16} /></>}</Button></form><div className="auth-switch">{isSignup ? "Already have an account?" : "New to Sanchay?"} <Link to={isSignup ? "/login" : "/signup"}>{isSignup ? "Sign in" : "Create an account"}</Link></div></div><div className="auth-footer">Academic prototype by The Alpha Crew, PSIT Kanpur. Not an official AICTE system. Uses fictional data and simulated bank verification.</div></div>
  </div>;
}

export function NotFoundPage() {
  return <><section className="not-found"><div className="not-found-mark">404</div><div className="eyebrow">PAGE NOT FOUND</div><h1>This page isn’t in the FDR register.</h1><p>The link may be incorrect, or the record may have moved.</p><Link className="button button-primary" to="/dashboard">Return to dashboard <ArrowRight size={16} /></Link></section><footer className="disclaimer-footer">Academic prototype by The Alpha Crew, PSIT Kanpur. Not an official AICTE system. Uses fictional data and simulated bank verification.</footer></>;
}
