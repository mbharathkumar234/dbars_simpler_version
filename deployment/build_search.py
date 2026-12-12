"""Build the phone search catalogue using the same route parser as the API."""
import json
import sys
from collections import Counter
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "backend"))
output = root / "frontend/src/services"
output.mkdir(parents=True, exist_ok=True)

from app.ml.data_loader import load_routes
from app.ml.text import ALIASES

routes = load_routes(root / "dataset/routes_cleaned.csv")
counts = Counter(stop for route in routes for stop in set(route.stops))
names = sorted(counts, key=lambda name: (-counts[name], name))
indices = {name: i for i, name in enumerate(names)}
catalogue = {"names": names, "aliases": ALIASES}
(output / "stops.json").write_text(json.dumps(catalogue, ensure_ascii=False), encoding="utf8")
# Each direction has a separate ordered sequence. Never infer a reverse service.
paths = [[route.route_number, [indices[stop] for stop in route.stops]] for route in routes]
(output / "paths.json").write_text(json.dumps(paths, separators=(",", ":")), encoding="utf8")
