import { useEffect, useState } from "react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend } from "recharts";
import { apiFetch } from "../lib/apiClient";

type Activity = {
  active: number;
  returning: number;
  voters: number;
  searchers: number;
  converted: number;
  conversion: number | null;
  online: number;
  online_users: string[];
  methods: Record<string, number>;
  daily: { day: string; active: number; voters: number }[];
  history: { email: string; method: string; role: string; at: string; online: boolean }[];
};

const methods: Record<string, string> = {
  google: "Google", password: "Password", registration: "Email verification",
};

export default function UserActivity({ token }: { token: string }) {
  const [days, setDays] = useState(7);
  const [report, setReport] = useState<Activity | null>(null);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setReport(null);
    setError(false);
    apiFetch("/admin/activity?days=" + days, {
      headers: { Authorization: "Bearer " + token }, signal: controller.signal,
    }).then(response => {
      if (!response.ok) throw new Error();
      return response.json();
    }).then(data => {
      if (!controller.signal.aborted) setReport(data);
    }).catch(() => {
      if (!controller.signal.aborted) setError(true);
    });
    return () => controller.abort();
  }, [days, token]);

  const history = report?.history.filter(row => row.email.toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="grid gap-4 min-w-0">
    <div className="bento-card flex flex-wrap justify-between items-center gap-3">
      <h2 className="bento-title">User Activity</h2>
      <label>Period (IST) <select value={days} onChange={e => setDays(Number(e.target.value))}>
        {[1, 7, 14, 30].map(n => <option key={n} value={n}>{n === 1 ? "Today" : "Last " + n + " days"}</option>)}
      </select></label>
    </div>
    {error ? <p role="alert">Activity unavailable. Use Sync Data to retry.</p> :
      !report ? <p role="status">Loading activity…</p> : <>
      <div className="kpi-grid">
        {[
          ["Active commuters", report.active],
          ["Returning commuters", days === 1 ? "—" : report.returning],
          ["Unique voters", report.voters],
          ["Search to vote", report.conversion === null ? "—" : report.conversion + "%"],
        ].map(([label, value]) => <div className="kpi-card bento-card" key={label}>
          <div><strong className="kpi-value">{value}</strong><span className="kpi-label">{label}</span></div>
        </div>)}
      </div>
      <div className="bento-card min-w-0">
        <h3 className="bento-title">Daily commuter activity</h3>
        <p>{report.converted} of {report.searchers} commuters who searched submitted an accepted vote later that day.</p>
        <ResponsiveContainer width="100%" height={245}>
          <BarChart data={report.daily}>
            <XAxis dataKey="day" tickFormatter={day => day.slice(5)} minTickGap={20} />
            <YAxis allowDecimals={false} width={38} />
            <Tooltip contentStyle={{ color: "#172033" }} /><Legend />
            <Bar dataKey="active" name="Active commuters" fill="#6366f1" maxBarSize={34} />
            <Bar dataKey="voters" name="Unique voters" fill="#0d9488" maxBarSize={34} />
          </BarChart>
        </ResponsiveContainer>
        <p className="text-muted">Returning commuters were active on at least two days in this period. Earlier votes may appear before sign-in and search tracking began.</p>
      </div>
      <details className="route-disclosure">
        <summary>Online now · {report.online} accounts active in the past 5 minutes</summary>
        <div className="bento-card break-all">{report.online_users.map(email => <p key={email}>{email}</p>)}</div>
      </details>
      <div className="bento-card min-w-0">
        <h3 className="bento-title">Successful sign-ins · all roles</h3>
        <div className="flex flex-wrap gap-4 mb-4">
          {Object.entries(methods).map(([method, label]) => <span key={method}>{label} <strong>{report.methods[method] ?? 0}</strong></span>)}
        </div>
        <label className="form-group">Filter the latest 100 sign-ins
          <input type="search" placeholder="Email address" value={query} onChange={e => setQuery(e.target.value)} />
        </label>
        {history?.length ? <div style={{overflowX:"auto"}}>
          <table className="admin-table"><thead><tr><th>Account</th><th>Role</th><th>Method</th><th>Time (IST)</th></tr></thead>
            <tbody>{history.map((r, i) => <tr key={r.at + i}>
              <td>{r.email}{r.online && <small> · Online</small>}</td><td>{r.role}</td>
              <td>{methods[r.method]}</td><td>{new Date(r.at).toLocaleString("en-IN", {timeZone:"Asia/Kolkata"})}</td>
            </tr>)}</tbody>
          </table>
        </div> : <p>No matching sign-ins in this period.</p>}
      </div>
    </>}
  </section>;
}
