import network from "./paths.json";
import catalogue from "./stops.json";

const compact = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const names = catalogue.names.map((value, index) => ({ value, index, key: compact(value) }));
const aliases = Object.entries(catalogue.aliases).map(([alias, target]) => [compact(alias), compact(target)]);
const ids = new Map(names.map(stop => [stop.value, stop.index]));
const lowerNames = new Map(names.map(stop => [stop.value.toLowerCase(), stop.value]));

// Allow one missing, extra, swapped or substituted letter in a typed prefix.
function nearPrefix(query: string, name: string) {
  if (name.length < query.length - 1) return false;
  let i = 0;
  while (i < query.length && query[i] === name[i]) i++;
  const tail = query.slice(i + 1);
  return name.startsWith(tail, i) || name.startsWith(tail, i + 1)
    || name.startsWith(query.slice(i), i + 1)
    || (query[i] === name[i + 1] && query[i + 1] === name[i] && name.startsWith(query.slice(i + 2), i + 2));
}

export function suggestStops(text: string) {
  const query = compact(text);
  if (!query) return [];
  const raw = text.trim().toLowerCase();
  const targets = new Set(aliases.filter(([alias]) => alias.startsWith(query)).map(([, target]) => target));
  const matches = [];
  for (const { value, key } of names) {
    let score = 0;
    if (value === text.trim()) score = 1;
    else if (value.toLowerCase() === raw) score = 0.995;
    else if (key === query) score = 0.99;
    else if (targets.has(key) && query.length >= 2) score = 0.97;
    else if (key.startsWith(query)) score = 0.95;
    else if (key.includes(query)) score = 0.85;
    else if (query.length >= 4 && nearPrefix(query, key)) score = 0.65;
    if (score) matches.push({ value, score });
  }
  return matches.sort((a, b) => b.score - a.score).slice(0, 10);
}

export function selectedStop(text: string) {
  const trimmed = text.trim();
  if (ids.has(trimmed)) return trimmed;
  const exact = lowerNames.get(trimmed.toLowerCase());
  if (exact) return exact;
  const alias = aliases.find(([key]) => key === compact(trimmed));
  const target = alias?.[1] ?? compact(trimmed);
  const match = names.find(stop => stop.key === target);
  if (match) return match.value;
  if (target === "silkboard") return lowerNames.get("central silk board") ?? trimmed;
  if (target === "hebbal") return lowerNames.get("hebbala") ?? trimmed;
  return trimmed;
}

type BusPath = [number: string, stops: number[], trips: number];
const paths = network.paths as BusPath[];
const stopsByName: number[][] = names.map(() => []);
const routesAt: number[][] = network.names.map(() => []);
network.names.forEach((name, node) => stopsByName[name].push(node));
// Expand endpoints only. Keep the actual platform name on each itinerary leg.
for (const terminal of network.terminals) {
  const platforms = terminal.flatMap(name => stopsByName[name]);
  for (const name of terminal) stopsByName[name] = platforms;
}
paths.forEach(([, sequence], route) => {
  for (const node of new Set(sequence)) routesAt[node].push(route);
});

export type BusLeg = { bus: string; from: string; to: string; walkMetres: number };
type Arrival = {
  cost: number;
  bus: string;
  from: number;
  to: number;
  alight: number;
  walk: number;
  previous?: Arrival;
};

function itinerary(arrival: Arrival): BusLeg[] {
  const legs: BusLeg[] = [];
  let step: Arrival | undefined = arrival;
  while (step?.bus) {
    legs.push({
      bus: step.bus,
      from: names[network.names[step.from]].value,
      to: names[network.names[step.alight]].value,
      walkMetres: step.previous?.walk ?? 0
    });
    step = step.previous;
  }
  return legs.reverse();
}

// Only routes serving the destination can finish a journey. Scan them
// backwards before expanding the frontier across the rest of the network.
function finishJourney(frontier: Map<number, Arrival>, end: number) {
  const results: Arrival[] = [];
  for (const node of stopsByName[end]) {
    for (const route of routesAt[node]) {
      const [bus, sequence, trips] = paths[route];
      let alight = -1;
      let best: Arrival | undefined;
      for (let i = sequence.length - 1; i >= 0; i--) {
        if (sequence[i] === node) {
          alight = i;
          continue;
        }
        if (alight < 0) continue;
        const board = frontier.get(sequence[i]);
        if (!board) continue;
        const cost = board.cost + alight - i + 1 / (1 + trips);
        if (!best || cost < best.cost) {
          best = { bus, from: board.to, to: node, alight: node, walk: 0, cost, previous: board };
        }
      }
      if (best) results.push(best);
    }
  }
  const options = new Map<string, BusLeg[]>();
  for (const result of results.sort((a, b) => a.cost - b.cost)) {
    const legs = itinerary(result);
    const key = legs.map(leg => leg.bus).join(" → ");
    if (!options.has(key)) options.set(key, legs);
    if (options.size === 5) break;
  }
  return [...options.values()];
}

// Each round adds one ride. Scan only routes served by the previous round,
// and only in timetable order. Stop at the first reachable transfer count.
export function previewRoutes(from: string, to: string): BusLeg[][] {
  const start = ids.get(from);
  const end = ids.get(to);
  if (start === undefined || end === undefined || stopsByName[start] === stopsByName[end]) return [];

  let frontier = new Map<number, Arrival>();
  for (const node of stopsByName[start]) {
    frontier.set(node, { bus: "", cost: 0, from: node, to: node, alight: node, walk: 0 });
  }
  const visited = new Set<number>();
  while (frontier.size) {
    const options = finishJourney(frontier, end);
    if (options.length) return options;
    const routes = new Set<number>();
    for (const node of frontier.keys()) {
      visited.add(node);
      for (const route of routesAt[node]) routes.add(route);
    }
    const next = new Map<number, Arrival>();
    for (const route of routes) {
      const [bus, sequence, trips] = paths[route];
      let board: Arrival | undefined;
      let offset = Infinity;
      for (let i = 0; i < sequence.length; i++) {
        const node = sequence[i];
        if (board) {
          const cost = offset + i;
          for (const [connection, metres] of network.links[node]) {
            if (visited.has(connection)) continue;
            const total = cost + metres / 100;
            if (total >= (next.get(connection)?.cost ?? Infinity)) continue;
            next.set(connection, { bus, from: board.to, to: connection, alight: node, walk: metres, cost: total, previous: board });
          }
        }
        const candidate = frontier.get(node);
        if (!candidate) continue;
        const score = candidate.cost - i + 1 / (1 + trips);
        if (score < offset) {
          board = candidate;
          offset = score;
        }
      }
    }
    frontier = next;
  }
  return [];
}
