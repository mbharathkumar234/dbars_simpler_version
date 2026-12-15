import { useEffect, useState } from "react";
import { Star } from "lucide-react";
import { AutocompleteInput } from "./AutocompleteInput";
import { apiFetch } from "../lib/apiClient";
import { readLocation } from "../lib/readLocation";

type Route = { current_stop: string; destination: string; leave?: string; board_from?: string; board_until?: string };
type Routes = Record<string, Route>;
const endpoint = "/auth/me/commute";

export function FavoriteCommutePanel({ token }: { token: string }) {
  const [routes, setRoutes] = useState<Routes>({});
  const [editing, setEditing] = useState("");
  const [draft, setDraft] = useState<Route>({ current_stop: "", destination: "" });
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    apiFetch(endpoint, { headers: { Authorization: "Bearer " + token }, signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error();
        return response.json();
      })
      .then(data => {
        if (!controller.signal.aborted) {
          setRoutes(data.routes);
          setBusy(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setMessage("Could not load favourites. Refresh to retry.");
      });
    return () => controller.abort();
  }, [token]);

  function edit(slot: string) {
    const other = routes[slot === "1" ? "2" : "1"];
    const saved = routes[slot];
    setDraft({
      current_stop: saved?.current_stop ?? other?.destination ?? "",
      destination: saved?.destination ?? other?.current_stop ?? "",
      leave: saved?.leave ?? saved?.board_from ?? "",
    });
    setEditing(slot);
    setMessage("");
  }

  async function update(slot: string, remove = false) {
    setBusy(true);
    setMessage(remove ? "Removing…" : "Checking your boarding stop…");
    try {
      const response = await apiFetch(remove ? endpoint + "?slot=" + slot : endpoint, {
        method: remove ? "DELETE" : "PUT",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: remove ? undefined : JSON.stringify({ ...draft, slot, location: await readLocation() }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Choose two stops and a departure time.");
      setRoutes(data.routes);
      setEditing("");
      setMessage(remove ? "Commute removed." : "Commute saved.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="dashboard-section bento-card">
    <h2 className="bento-title"><Star size={20} /> Your daily commute</h2>
    <p className="text-muted">Save each trip within 50 metres of its boarding stop.</p>
    {["1", "2"].map(slot => {
      const saved = routes[slot];
      return <div key={slot} className="grid gap-3 mt-4">
        <strong>Favourite commute {slot}</strong>
        {editing === slot ? <form onSubmit={event => { event.preventDefault(); void update(slot); }}>
          <fieldset disabled={busy} className="grid gap-3 min-w-0">
            <AutocompleteInput label="From" kind="stop" placeholder="Boarding stop" remember={false}
              value={draft.current_stop} onChange={current_stop => setDraft({ ...draft, current_stop })} />
            <AutocompleteInput label="To" kind="stop" placeholder="Destination stop" remember={false}
              value={draft.destination} onChange={destination => setDraft({ ...draft, destination })} />
            <label className="grid gap-2">Usually leave at (IST)
              <input type="time" required value={draft.leave} onChange={e => setDraft({ ...draft, leave: e.target.value })} />
            </label>
            <small>Votes within 30 minutes of this time match your usual schedule.</small>
            <div className="flex flex-wrap gap-2">
              <button className="primary-button" disabled={!draft.current_stop || !draft.destination}>Save my daily commute</button>
              <button type="button" className="secondary-button" onClick={() => { setEditing(""); setMessage(""); }}>Cancel</button>
            </div>
          </fieldset>
        </form> : <>
          {saved && <p>{saved.current_stop} → {saved.destination} · {saved.leave ?? (saved.board_from + "–" + saved.board_until)} IST</p>}
          {!editing && <div className="flex flex-wrap gap-2">
            <button disabled={busy} className="secondary-button" onClick={() => edit(slot)}>{saved ? "Edit" : "Add commute " + slot}</button>
            {saved && <button disabled={busy} className="secondary-button" onClick={() => {
              if (window.confirm("Remove this favourite commute?")) void update(slot, true);
            }}>Remove</button>}
          </div>}
        </>}
      </div>;
    })}
    <p role="status" className="mt-3">{message}</p>
  </section>;
}
