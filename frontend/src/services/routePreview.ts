import network from "./paths.json";
import catalogue from "./stops.json";
import { stopIndex } from "./stopSearch";

type BusPath = [number: string, stops: number[], trips: number];
const paths = network.paths as BusPath[];
const stopsByName: number[][] = catalogue.names.map(() => []);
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
      from: catalogue.names[network.names[step.from]],
      to: catalogue.names[network.names[step.alight]],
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
  const start = stopIndex(from);
  const end = stopIndex(to);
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
