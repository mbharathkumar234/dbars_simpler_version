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

const intercityOnly = new Set(catalogue.intercityOnly.map(name => name.toLowerCase()));
export const isVotingStop = (name: string) => !intercityOnly.has(name.trim().toLowerCase());

export function suggestStops(text: string, voting = false) {
  const query = compact(text);
  if (!query) return [];
  const raw = text.trim().toLowerCase();
  const targets = new Set(aliases.filter(([alias]) => alias.startsWith(query)).map(([, target]) => target));
  const matches = [];
  for (const { value, key } of names) {
    if (voting && !isVotingStop(value)) continue;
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

export function stopIndex(name: string) {
  return ids.get(name);
}

// Speech recognizers often split Kannada place names or vary consonants.
// Only correct a long, unambiguous match. Leave uncertain text editable.
function spokenKey(value: string) {
  return compact(value).replace(/(?:th|dh|d)/g, "t").replace(/hall(?:y|e|ee)$/, "halli");
}

export function spokenStop(text: string) {
  const stop = selectedStop(text.replace(/[.?!]+$/, ""));
  if (ids.has(stop)) return stop;
  const key = spokenKey(stop);
  if (key.length < 7) return stop;
  const matches = names.filter(item => spokenKey(item.key) === key);
  return matches.length === 1 ? matches[0].value : stop;
}
