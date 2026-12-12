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


def commute_match(profile: dict | None, current_stop: str, destination: str, now: datetime) -> bool | None:
    """Snapshot self-reported route and boarding-time agreement when the vote is cast."""
    if not profile:
        return None
    route = (profile["current_stop"].strip().casefold(), profile["destination"].strip().casefold())
    trip = (current_stop.strip().casefold(), destination.strip().casefold())
    if trip == route:
        leg = profile["outbound"]
    elif trip == route[::-1]:
        leg = profile.get("inbound")
        if not leg:
            return None
    else:
        return False
    start, end = leg["board_from"], leg["board_until"]
    minute = now.astimezone(IST).strftime("%H:%M")
    if start > end:
        return minute >= start or minute <= end
    return start <= minute <= end
