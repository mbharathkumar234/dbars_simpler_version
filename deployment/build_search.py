"""Build the phone search catalogue using the same route parser as the API."""
import json
import sys
from collections import Counter, defaultdict
from math import floor
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "backend"))
output = root / "frontend/src/services"
output.mkdir(parents=True, exist_ok=True)

from app.ml.data_loader import bmtc_stop_names, load_routes
from app.ml.distance import GoogleMapsDistanceService
from app.ml.route_geometry import resolve_stop_sequence
from app.ml.text import ALIASES, ROUTING_TERMINALS, normalize_text

routes = load_routes(root / "dataset/routes_cleaned.csv")
if "--backend" in sys.argv:
    # Exclude derived fields that RouteRecord.__post_init__ recreates.
    from dataclasses import fields
    keys = [f.name for f in fields(routes[0]) if f.name not in {"stop_positions", "is_self_loop", "search_text"}]
    with (root / "routes.jsonl").open("w", encoding="utf8") as out:
        for route in routes:
            print(json.dumps({k: getattr(route, k) for k in keys}, separators=(",", ":")), file=out)

counts = Counter(stop for route in routes for stop in set(route.stops))
names = sorted(counts, key=lambda name: (-counts[name], name))
indices = {name: i for i, name in enumerate(names)}
catalogue = {"names": names, "aliases": ALIASES,
             "intercityOnly": sorted(set(names) - bmtc_stop_names(routes))}
(output / "stops.json").write_text(json.dumps(catalogue, ensure_ascii=False), encoding="utf8")
# A boarding point represents a stop name at one physical location. Resolve
# names in route order so repeated names across the city do not create links.
distance = GoogleMapsDistanceService(
    output / "unused.json", stop_coordinates_path=root / "dataset/stops_cleaned.csv"
)
locations = {}
paths = []
for route in routes:
    sequence = []
    for name, record in zip(route.stops, resolve_stop_sequence(route.stops, distance)):
        key = (indices[name], record.point if record else None)
        sequence.append(locations.setdefault(key, len(locations)))
    paths.append([route.route_number, sequence, route.trip_count])

# Store explicit pairs instead of merging groups transitively. A short walk
# from A to B and B to C does not imply a short walk from A to C.
groups = defaultdict(set)
nearby = defaultdict(set)
points = [point for _, point in locations]
links = [[] for _ in locations]
for (name_id, point), node in locations.items():
    if point is None:
        continue
    group = groups[normalize_text(names[name_id])]
    # Opposite platforms often have different names. Check adjacent grid
    # cells for close transfers without comparing every pair in the city.
    row, col = (floor(coord * 500) for coord in point)
    candidates = group.copy()
    for r in range(row - 1, row + 2):
        for c in range(col - 1, col + 2):
            candidates.update(nearby.get((r, c), ()))
    links[node].append([node, 0])
    for other in sorted(candidates):
        km = distance._haversine_km(point, points[other])
        if km <= (1.2 if other in group else 0.15):
            metres = round(km * 1000)
            links[node].append([other, metres])
            links[other].append([node, metres])
    group.add(node)
    nearby[row, col].add(node)

terminals = [[indices[name] for name in group if name in indices] for group in ROUTING_TERMINALS]
network = {"paths": paths, "names": [key[0] for key in locations], "links": links, "terminals": terminals}
(output / "paths.json").write_text(json.dumps(network, separators=(",", ":")), encoding="utf8")
