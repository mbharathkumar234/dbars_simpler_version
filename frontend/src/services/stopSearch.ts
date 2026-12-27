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

// Normalize spoken forms only. Preserve the timetable spelling on selection.
const landmarks: Record<string, string> = {
  "ಕ್ರಾಸ್": "cross", "ಬ್ರಿಡ್ಜ್": "bridge", "ಪಾರ್ಕ್": "park", "ಗೇಟ್": "gate", "ಫ್ಯಾಕ್ಟರಿ": "factory",
  "ಫಾರ್ಮ್": "farm", "ಟೆಂಪಲ್": "temple", "ಹಾಸ್ಪಿಟಲ್": "hospital", "ಸ್ಕೂಲ್": "school", "ಸ್ಟ್ಯಾಂಡ್": "stand",
  "ಮೆಜೆಸ್ಟಿಕ್": "majestic", "ಮೆಜಸ್ಟಿಕ್": "majestic", "ಬಿಟಿಎಂ": "btm", "ಕೆಬಿಎಸ್": "kbs",
  "ಸಿಲ್ಕ್": "silk", "ಬೋರ್ಡ್": "board", "ಎಲೆಕ್ಟ್ರಾನಿಕ್": "electronic", "ಸಿಟಿ": "city",
  "ಕಾಲೇಜು": "college", "ಕಾಲೇಜ್": "college", "ವಾಟರ್": "water", "ಟ್ಯಾಂಕ್": "tank",
  "ಲೇಔಟ್": "layout", "ಮೆಟ್ರೋ": "metro", "ರೈಲ್ವೆ": "railway", "ಸ್ಟೇಷನ್": "station",
  "ಬಸ್": "bus", "ನಿಲ್ದಾಣ": "station", "ಸರ್ಕಲ್": "circle", "ರಸ್ತೆ": "road", "ರೋಡ್": "road",
  "ಮಾರ್ಕೆಟ್": "market", "ಆಸ್ಪತ್ರೆ": "hospital", "ಬೃಂದಾವನ": "brundavana", "ಪೀಣ್ಯ": "peenya",
};
const consonants = "ಕಖಗಘಙಚಛಜಝಞಟಠಡಢಣತಥದಧನಪಫಬಭಮಯರಲವಶಷಸಹಳ";
const latin = "k kh g gh ng ch ch j j ny t th d dh n t th d dh n p ph b bh m y r l v sh sh s h l".split(" ");
const vowels: Record<string, string> = {
  "ಾ":"a","ಿ":"i","ೀ":"ee","ು":"u","ೂ":"oo","ೃ":"ru","ೆ":"e","ೇ":"e","ೈ":"ai","ೊ":"o","ೋ":"o","ೌ":"au","್":"",
  "ಅ":"a","ಆ":"a","ಇ":"i","ಈ":"ee","ಉ":"u","ಊ":"oo","ಎ":"e","ಏ":"e","ಐ":"ai","ಒ":"o","ಓ":"o","ಔ":"au","ಂ":"n",
};
function romanize(word: string) {
  if (landmarks[word]) return landmarks[word];
  let result = "";
  for (let i = 0; i < word.length; i++) {
    const c = latin[consonants.indexOf(word[i])];
    if (!c) result += vowels[word[i]] ?? word[i];
    else result += c + (/[ಾ-ೌ್]/.test(word[i+1] ?? "") ? "" : "a");
  }
  return result;
}

function soundKey(text: string) {
  return spokenKey(text).replace(/w/g,"v").replace(/ph/g,"f").replace(/ck|c(?=[aou])/g,"k")
    .replace(/ee|y/g,"i").replace(/oo/g,"u").replace(/([a-z])\1+/g,"$1").replace(/a$/, "");
}

// English ASR often changes the vowels in Kannada place names. Compare
// consonants first, retaining the full spelling to resolve close candidates.
function consonantsOf(key: string) {
  return key.replace(/sh|ch/g, "s").replace(/([ktgp])h/g, "$1")
    .replace(/[kgq]/g, "k").replace(/p/g, "b").replace(/[aeiou]/g, "").replace(/(.)\1+/g, "$1");
}

function distance(a: string, b: string) {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const old = row[j];
      row[j] = a[i-1] === b[j-1] ? diagonal : 1 + Math.min(diagonal, old, row[j-1]);
      diagonal = old;
    }
  }
  return row[b.length];
}

function phonetic(value: string) {
  const key = soundKey(value).replace(/e$/, "");
  return { value, key, sounds: consonantsOf(key) };
}

function speechVocabulary() {
  const entries = names.map(({ value }) => phonetic(value));
  for (const alias of [...Object.keys(catalogue.aliases), "Silk Board", "Hebbal"]) {
    const value = selectedStop(alias);
    if (ids.has(value)) entries.push({ ...phonetic(alias), value });
  }
  return entries;
}

let vocabulary: ReturnType<typeof speechVocabulary> | undefined;
export function spokenCandidates(alternatives: string[]) {
  const entries = vocabulary ??= speechVocabulary();
  const scores = new Map<string, number>();
  alternatives.slice(0, 3).forEach((raw, rank) => {
    const text = raw.normalize().replace(/[\u0c80-\u0cff]+/g, romanize).trim();
    const score = (name: string, n: number) => scores.set(name, Math.max(scores.get(name) ?? 0, n - rank * .04));
    const exact = spokenStop(text);
    if (ids.has(exact)) score(exact, 1);
    for (const item of suggestStops(text)) score(item.value, item.score * .88);
    const { key: query, sounds: pattern } = phonetic(text);
    if (query.length < 3 || query.length > 80) return;
    for (const {value, key, sounds} of entries) {
      if (key === query) {
        score(value, .98);
        continue;
      }
      if (key.length < query.length * .6 || key.length > query.length * 1.6) continue;
      const size = Math.max(pattern.length, sounds.length);
      if (!size || Math.abs(pattern.length - sounds.length) > size * .5) continue;
      const similarity = 1 - distance(pattern, sounds) / size;
      if (similarity < .5) continue;
      const spelling = 1 - distance(query, key) / Math.max(query.length, key.length);
      const relevance = .5 * similarity + .46 * spelling;
      if (relevance >= .56 && spelling >= .4) score(value, relevance);
    }
  });
  return [...scores].sort((a,b) => b[1]-a[1]).slice(0,3).map(([value]) => value);
}
