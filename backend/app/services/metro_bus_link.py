"""Compare estimated bus and walking times for the last mile to Metro."""

from __future__ import annotations

import logging
from typing import Any, Optional

from app.ml.blocking import haversine_km
from app.ml.text import normalize_text

logger = logging.getLogger("bmtc.metro_bus_link")

# Under this, walking is genuinely the right answer and suggesting a bus for it
# would be noise. Roughly ten minutes at the 12.5 min/km the metro service uses.
COMFORTABLE_WALK_KM = 0.8

# Beyond this from the station, a bus stop is not a sensible place to be
# dropped for that station -- better to report no useful connection than to
# send someone on a long second walk.
MAX_FINAL_WALK_KM = 1.5

# Same pace metro_service.py uses for its walking estimates, kept in step so
# two parts of the same screen do not quote different walking speeds.
WALK_MINUTES_PER_KM = 12.5


# Station coordinates never change, so the closest bus stop to each is worked
# out once per process rather than on every request.
_NEAREST_STOP_CACHE: dict[tuple[float, float], Optional[tuple[str, float]]] = {}


def _nearest_bus_stop(lat: float, lon: float, predictor: Any) -> Optional[tuple[str, float]]:
    """The bus stop closest to a coordinate, with its distance in km."""
    key = (round(lat, 5), round(lon, 5))
    if key in _NEAREST_STOP_CACHE:
        return _NEAREST_STOP_CACHE[key]

    coordinates = getattr(getattr(predictor, "distance_service", None), "stop_coordinates", None)
    if not coordinates:
        return None

    best_name: Optional[str] = None
    best_km = float("inf")
    for records in coordinates.values():
        for record in records:
            if record.lat is None or record.lon is None:
                continue
            km = haversine_km((lat, lon), (record.lat, record.lon))
            if km < best_km:
                best_km, best_name = km, record.stop_name
    found = (best_name, best_km) if best_name else None
    _NEAREST_STOP_CACHE[key] = found
    return found


def bus_connection_to_station(
    origin_stop: str,
    station: dict[str, Any],
    predictor: Any,
) -> Optional[dict[str, Any]]:
    """The bus to take from `origin_stop` to reach `station`.

    Returns None when a bus does not help: the station is already an easy
    walk, no coordinate is known, the nearest stop to the station is the one
    the commuter is standing at, or no route connects them.
    """
    if predictor is None or not origin_stop:
        return None

    lat, lon = station.get("latitude"), station.get("longitude")
    if not lat or not lon:
        return None

    walk_km = station.get("distance_km")
    if walk_km is not None and walk_km <= COMFORTABLE_WALK_KM:
        return None  # walking is the honest answer here

    if walk_km is None:
        return None

    target = (float(lat), float(lon))
    origin = predictor.distance_service.resolve_coordinate(origin_stop)
    if not origin:
        return None

    # A bus may pass close to the station without serving its namesake stop.
    # Check all downstream drop-offs on direct services before requiring a change.
    options = []
    key = normalize_text(origin_stop)
    for index in sorted(predictor.stop_to_route_indices.get(key, ())):
        route = predictor.routes[index]
        points = predictor._route_points(route)
        for start, name in enumerate(route.normalized_stops):
            if name != key or not points[start] or haversine_km(origin, points[start]) > 0.15:
                continue
            for end in range(start + 1, len(points)):
                if not points[end]:
                    continue
                walk = haversine_km(points[end], target)
                if walk > MAX_FINAL_WALK_KM or walk >= walk_km:
                    continue
                path = route.stops[start:end + 1]
                ride = predictor.distance_service.route_distance(path, allow_remote=False)
                options.append((walk, route.trip_count, {
                    "bus_chain": route.route_number, "transfers": 0,
                    "board_stop": path[0], "alight_stop": path[-1],
                    "distance_km": ride["distance_km"], "duration_minutes": ride["duration_minutes"],
                    "total_stops": end - start,
                }))

    nearest = _nearest_bus_stop(*target, predictor)
    if nearest and nearest[1] <= MAX_FINAL_WALK_KM and normalize_text(nearest[0]) != key:
        try:
            journeys = predictor.predict(origin_stop, nearest[0], limit=8)["alternatives"]
        except ValueError:
            journeys = []
        for journey in journeys:
            first, last = journey["legs"][0], journey["legs"][-1]
            board = first["route_coordinates"][0]
            alight = last["route_coordinates"][-1]
            if any(p["lat"] is None or p["lon"] is None for p in (board, alight)):
                continue
            if haversine_km(origin, (board["lat"], board["lon"])) > 0.15:
                continue
            # The predictor may match a nearby stop. Measure from the actual exit.
            walk = haversine_km(target, (alight["lat"], alight["lon"]))
            options.append((walk, min(leg["trip_count"] for leg in journey["legs"]), {
                "bus_chain": journey["bus_chain"], "transfers": journey["transfers"],
                "transfer_stop": ", ".join(journey["transfer_stops"]),
                "board_stop": first["from_stop"], "alight_stop": last["to_stop"],
                "distance_km": journey["total_distance_km"],
                "duration_minutes": journey["duration_minutes"],
                "total_stops": journey["total_stops"],
            }))

    best = None
    # Prefer walking over a detour that takes longer than walking all the way.
    best_score = (walk_km * WALK_MINUTES_PER_KM, 0, 0)
    for walk, trips, option in options:
        if walk > MAX_FINAL_WALK_KM or not option["duration_minutes"] or not option["distance_km"]:
            continue
        minutes = max(1, round(walk * WALK_MINUTES_PER_KM))
        score = (option["duration_minutes"] + minutes, option["transfers"], -trips)
        if score < best_score:
            best_score = score
            best = {**option, "final_walk_km": round(walk, 2), "final_walk_minutes": minutes}
    return best


def attach_bus_connections(
    stations: list[dict[str, Any]],
    origin_stop: Optional[str],
    predictor: Any,
    limit: int = 3,
) -> list[dict[str, Any]]:
    """Add a `bus_connection` to each station, for the closest few only.

    Bounded deliberately: each connection costs a nearest-stop scan and a route
    search, and a commuter does not act on the eighth-closest Metro station. Three matches
    what the panel displays, so no station is left showing a bare walking time
    -- which is the thing this replaced.
    """
    if not origin_stop or predictor is None:
        return stations

    for index, station in enumerate(stations):
        if index >= limit:
            station["bus_connection"] = None
            continue
        try:
            station["bus_connection"] = bus_connection_to_station(origin_stop, station, predictor)
        except Exception:
            logger.exception("Could not build a bus connection to %s", station.get("station_name"))
            station["bus_connection"] = None
    return stations
