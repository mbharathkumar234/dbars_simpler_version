import { useEffect, useState } from "react";
import { Star } from "lucide-react";
import { AutocompleteInput } from "./AutocompleteInput";
import { apiFetch } from "../lib/apiClient";

const emptyTimes = { board_from: "", board_until: "", arrive_from: "", arrive_until: "" };
const emptyCommute = { current_stop: "", destination: "", outbound: emptyTimes, inbound: emptyTimes };
type Commute = typeof emptyCommute;
const timeFields = [
  ["board_from", "Board from"], ["board_until", "Board until"],
  ["arrive_from", "Get off from"], ["arrive_until", "Get off until"],
] as const;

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
  const [saved, setSaved] = useState(false);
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
      setSaved(Boolean(commute));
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
      setSaved(Boolean(commute));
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
      <p className="text-muted mb-4">Save your usual trip and return times in Bengaluru time (IST). A matching route and boarding time help confirm your vote. Other trips are welcome too.</p>
      {loading ? (
        message ? <button className="secondary-button" onClick={() => setAttempt(n => n + 1)}>Retry loading commute</button>
          : <p>Loading commute…</p>
      ) : (
        <form onSubmit={event => { event.preventDefault(); void update("PUT"); }}>
          <fieldset disabled={busy} className="grid gap-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <AutocompleteInput label="Daily boarding stop" kind="stop" placeholder="Choose a stop" remember={false}
                value={draft.current_stop} onChange={current_stop => setDraft({ ...draft, current_stop })} />
              <AutocompleteInput label="Daily destination stop" kind="stop" placeholder="Choose a stop" remember={false}
                value={draft.destination} onChange={destination => setDraft({ ...draft, destination })} />
            </div>
            <p className="text-muted">For an exact time, use the same start and end. An end before the start means the window crosses midnight.</p>
            {(["outbound", "inbound"] as const).map(leg => (
              <fieldset key={leg}>
                <legend className="font-semibold mb-2">{leg === "outbound" ? "Outbound trip" : "Return trip"}</legend>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {timeFields.map(([key, label]) => (
                    <label className="form-group" key={key}>{label}
                      <input type="time" required value={draft[leg][key]} onChange={event =>
                        setDraft({ ...draft, [leg]: { ...draft[leg], [key]: event.target.value } })} />
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
            <div className="flex flex-wrap gap-3">
              <button type="submit" className="primary-button">Save commute</button>
              {saved && <button type="button" className="secondary-button" onClick={() => void update("DELETE")}>Remove commute</button>}
            </div>
          </fieldset>
        </form>
      )}
      {message && <p role="status" className="mt-3">{message}</p>}
    </section>
  );
}
