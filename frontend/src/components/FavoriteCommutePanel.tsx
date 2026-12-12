import { useEffect, useState } from "react";
import { Star } from "lucide-react";
import { AutocompleteInput } from "./AutocompleteInput";
import { apiFetch } from "../lib/apiClient";

const emptyTimes = { board_from: "", board_until: "", arrive_from: "", arrive_until: "" };
type Times = typeof emptyTimes;
type Commute = { current_stop: string; destination: string; outbound: Times; inbound: Times | null };
const emptyCommute: Commute = { current_stop: "", destination: "", outbound: emptyTimes, inbound: null };

function TripTimes({ title, value, onChange }: {
  title: string; value: Times; onChange: (times: Times) => void;
}) {
  const [ranges, setRanges] = useState(value.board_from !== value.board_until || value.arrive_from !== value.arrive_until);
  return (
    <fieldset className="min-w-0 grid gap-2">
      <legend className="font-semibold mb-2">{title}</legend>
      <div className="grid grid-cols-2 gap-3">
        {(["board", "arrive"] as const).map(kind => {
          const from = (kind + "_from") as keyof Times;
          const until = (kind + "_until") as keyof Times;
          const label = kind === "board" ? "Leave" : "Arrive";
          return (
            <div className="min-w-0 grid gap-2" key={kind}>
              <label className="form-group">{label}{ranges && " from"}
                <input type="time" required value={value[from]} onChange={event => {
                  const time = event.target.value;
                  onChange({ ...value, [from]: time, [until]: ranges ? value[until] : time });
                }} />
              </label>
              {ranges && <label className="form-group">{label} by
                <input type="time" required value={value[until]}
                  onChange={event => onChange({ ...value, [until]: event.target.value })} />
              </label>}
            </div>
          );
        })}
      </div>
      <button type="button" className="text-accent justify-self-start" onClick={() => {
        if (ranges) onChange({ ...value, board_until: value.board_from, arrive_until: value.arrive_from });
        setRanges(!ranges);
      }}>{ranges ? "Use exact times" : "Use time ranges"}</button>
    </fieldset>
  );
}

async function requestCommute(token: string, method: string, commute?: Commute): Promise<Commute | null> {
  const response = await apiFetch("/auth/me/commute", {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: commute ? JSON.stringify(commute) : undefined,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Please check your stops and times.");
  return data.commute;
}

export function FavoriteCommutePanel({ token }: { token: string }) {
  const [draft, setDraft] = useState(emptyCommute);
  const [saved, setSaved] = useState<Commute | null>(null);
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setMessage("");
    requestCommute(token, "GET").then(commute => {
      if (!active) return;
      setDraft(commute ?? emptyCommute);
      setSaved(commute);
      setLoading(false);
    }).catch(error => { if (active) setMessage(error.message); });
    return () => { active = false; };
  }, [token, attempt]);

  async function update(method: "PUT" | "DELETE") {
    setBusy(true);
    setMessage("");
    try {
      const commute = await requestCommute(token, method, method === "PUT" ? draft : undefined);
      setDraft(commute ?? emptyCommute);
      setSaved(commute);
      setEditing(false);
      setMessage(commute ? "Favorite commute saved." : "Favorite commute removed.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not update your commute.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="dashboard-section bento-card">
      <h2 className="bento-title"><Star size={20} /> Favorite commute</h2>
      {loading ? (
        message ? <button className="secondary-button" onClick={() => setAttempt(n => n + 1)}>Retry loading commute</button>
          : <p>Loading commute…</p>
      ) : !editing ? (
        <div className="grid gap-3">
          <p>{saved ? saved.current_stop + " → " + saved.destination : "Save your usual stops and travel times. This is optional."}</p>
          <button className="secondary-button justify-self-start" onClick={() => {
            setDraft(saved ?? emptyCommute);
            setMessage("");
            setEditing(true);
          }}>{saved ? "Edit commute" : "Add commute"}</button>
        </div>
      ) : (
        <form onSubmit={event => { event.preventDefault(); void update("PUT"); }}>
          <fieldset disabled={busy} className="grid gap-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <AutocompleteInput label="Daily boarding stop" kind="stop" placeholder="Choose a stop" remember={false}
                value={draft.current_stop} onChange={current_stop => setDraft({ ...draft, current_stop })} />
              <AutocompleteInput label="Daily destination stop" kind="stop" placeholder="Choose a stop" remember={false}
                value={draft.destination} onChange={destination => setDraft({ ...draft, destination })} />
            </div>
            <TripTimes title="Going there · IST" value={draft.outbound}
              onChange={outbound => setDraft({ ...draft, outbound })} />
            {draft.inbound && <TripTimes title="Coming back · IST" value={draft.inbound}
              onChange={inbound => setDraft({ ...draft, inbound })} />}
            <button type="button" className="secondary-button justify-self-start"
              onClick={() => setDraft({ ...draft, inbound: draft.inbound ? null : emptyTimes })}>
              {draft.inbound ? "Remove return trip" : "+ Add return trip"}
            </button>
            <div className="flex flex-wrap gap-3">
              <button type="submit" className="primary-button">Save commute</button>
              <button type="button" className="secondary-button" onClick={() => { setEditing(false); setMessage(""); }}>Cancel</button>
              {saved && <button type="button" className="secondary-button" onClick={() => void update("DELETE")}>Remove commute</button>}
            </div>
          </fieldset>
        </form>
      )}
      {message && <p role="status" className="mt-3">{message}</p>}
    </section>
  );
}
