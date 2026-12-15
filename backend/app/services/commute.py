"""A commuter's self-reported daily schedule. All times are Bengaluru local time."""

from datetime import datetime, timedelta, timezone
from typing import Annotated

from pydantic import BaseModel, Field


ClockTime = Annotated[str, Field(pattern=r"^(?:[01][0-9]|2[0-3]):[0-5][0-9]$")]
StopName = Annotated[str, Field(min_length=2, max_length=120)]
IST = timezone(timedelta(hours=5, minutes=30))


class JourneyTimes(BaseModel):
    board_from: ClockTime
    board_until: ClockTime
    arrive_from: ClockTime
    arrive_until: ClockTime


class FavoriteCommute(BaseModel):
    current_stop: StopName
    destination: StopName
    outbound: JourneyTimes
    inbound: JourneyTimes | None = None


def routes_for(profile):
    """Read legacy round trips without overwriting either original time window."""
    if not profile or "outbound" not in profile:
        return profile or {}
    a, b = profile["current_stop"], profile["destination"]
    routes = {"1": dict(current_stop=a, destination=b, **profile["outbound"])}
    if profile.get("inbound"):
        routes["2"] = dict(current_stop=b, destination=a, **profile["inbound"])
    return routes


def commute_match(profile: dict | None, current_stop: str, destination: str, now: datetime) -> bool | None:
    """Snapshot self-reported route and boarding-time agreement when the vote is cast."""
    if not profile:
        return None
    minute = now.astimezone(IST).strftime("%H:%M")
    pair = (current_stop.strip().casefold(), destination.strip().casefold())
    reverse = False
    matched = False
    for leg in routes_for(profile).values():
        route = (leg["current_stop"].strip().casefold(), leg["destination"].strip().casefold())
        if route != pair:
            reverse |= route == pair[::-1]
            continue
        matched = True
        if "leave" in leg:
            departure = datetime.strptime(leg["leave"], "%H:%M")
            start = (departure - timedelta(minutes=30)).strftime("%H:%M")
            end = (departure + timedelta(minutes=30)).strftime("%H:%M")
        else:
            start, end = leg["board_from"], leg["board_until"]
        if (start <= minute <= end if start <= end else minute >= start or minute <= end):
            return True
    return None if reverse and not matched else False
