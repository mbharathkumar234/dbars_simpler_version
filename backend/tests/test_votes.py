import pytest
from unittest.mock import AsyncMock, patch
from unittest.mock import MagicMock
from fastapi import HTTPException
from pymongo.errors import DuplicateKeyError
from app.api.votes import LocationFix, OutsideVotingRange, VoteRequest, boarding_stop
from app.ml.distance import StopRecord
from app.api.votes import _allocated_bus, _depot_review, _other_options
from app.services.vote_service import get_pair_demand, submit_vote


@pytest.mark.parametrize(("distance", "accuracy", "age", "allowed"), [
    (45, 5, 0, True), (46, 5, 0, False), (51, 1, 0, False), (150, 1, 0, False),
    (0, 101, 0, False), (0, 10, 61, False), (0, 10, -6, False),
])
def test_boarding_stop_geofence(distance, accuracy, age, allowed):
    import math
    from time import time
    # Two same-name platforms 200 m apart must remain distinct.
    stop = StopRecord("second", "Station", "", 0, 0)
    other = StopRecord("first", "Station", "", -0.0018, 0)
    fix = LocationFix(latitude=math.degrees(distance / 6_371_000), longitude=0,
                      accuracy=accuracy, timestamp=(time() - age) * 1000)
    if allowed:
        assert boarding_stop(fix, [other, stop]) == stop
    else:
        with pytest.raises(HTTPException) as exc:
            boarding_stop(fix, [other, stop])
        assert exc.value.status_code == 422
        if age == 0:
            assert exc.value.detail == "Voting is allowed, within 50 meter radius of bus stop"


def test_plain_source_name_cannot_replace_location():
    from pydantic import ValidationError
    with pytest.raises(ValidationError):
        VoteRequest.model_validate({"current_stop": "Silk Board", "destination": "Majestic"})


@pytest.mark.asyncio
async def test_duplicate_vote_conflicts_and_precise_location_is_never_saved():
    db = AsyncMock()
    db.users.find_one.return_value = None
    db.votes.insert_one.side_effect = DuplicateKeyError("duplicate")
    async def get_db():
        yield db
    with patch("app.services.vote_service.get_db", get_db), patch(
        "app.services.vote_service.fraud_detector.check", AsyncMock(return_value=(False, ""))
    ), pytest.raises(HTTPException) as exc:
        await submit_vote("507f1f77bcf86cd799439011", "Station", "Market", "S123")
    assert exc.value.status_code == 409
    payload, = db.votes.insert_one.call_args.args
    assert payload["accepted"] and payload["boarding_key"] == "station"
    assert not {"location", "latitude", "longitude", "accuracy"} & payload.keys()


@pytest.mark.asyncio
async def test_dispatch_aggregates_only_accepted_votes_and_counts_schedule_matches():
    from app.services.vote_service import get_vote_aggregation
    db = MagicMock()
    db.votes.aggregate.return_value.to_list = AsyncMock(return_value=[])
    async def get_db():
        yield db
    with patch("app.services.vote_service.get_db", get_db):
        await get_vote_aggregation(by_pair=True)
    pipeline, = db.votes.aggregate.call_args.args
    assert pipeline[0]["$match"]["accepted"] is True
    assert pipeline[0]["$match"]["is_flagged"] == 0
    assert pipeline[1]["$group"]["_id"]["time_preference"] is None
    assert pipeline[1]["$group"]["commute_match_count"] == {"$sum": {"$cond": ["$commute_match", 1, 0]}}

@pytest.mark.asyncio
async def test_flagged_vote_returns_flag_reason() -> None:
    fake_detector = AsyncMock()
    fake_detector.check.return_value = (True, "Rapid repeated voting detected")

    mock_db = AsyncMock()
    mock_db.votes.insert_one.return_value = AsyncMock(inserted_id="507f1f77bcf86cd799439011")
    mock_db.users.find_one.return_value = None

    async def mock_get_db():
        yield mock_db

    with patch("app.services.vote_service.fraud_detector", fake_detector), \
         patch("app.services.vote_service.get_db", mock_get_db):
        res = await submit_vote(
            user_id="507f1f77bcf86cd799439011",
            current_stop="Silk Board",
            stop_id="1234",
            destination="Marathahalli",
            time_preference="morning",
            ip_address="127.0.0.1",
        )

    assert res["is_flagged"] is True
    assert res["flag_reason"] == "Rapid repeated voting detected"
    assert res["vote_id"] == "507f1f77bcf86cd799439011"


# â”€â”€ GET /votes/allocation: the bus shown back to the commuter who voted â”€â”€


@pytest.mark.asyncio
async def test_pair_demand_collapses_time_preference_rows() -> None:
    db = MagicMock()
    db.votes.aggregate.return_value.to_list = AsyncMock(return_value=[{
        "totals": [{"votes": 14, "voters": 6, "mine": 3, "last": None}],
        "slots": [{"time_preference": "morning_peak", "votes": 8},
                  {"time_preference": "evening_peak", "votes": 6}],
    }])

    async def mock_get_db():
        yield db

    with patch("app.services.vote_service.get_db", mock_get_db):
        demand = await get_pair_demand("Silk Board", "Marathahalli", days=30, user_id="u1")

    pipeline, = db.votes.aggregate.call_args.args
    assert pipeline[0]["$match"]["accepted"] is True
    assert pipeline[0]["$match"]["is_flagged"] == 0
    assert pipeline[1]["$facet"]["totals"][0]["$group"]["_id"] == "$user_id"
    assert demand["available"] is True
    assert demand["total_votes"] == 14
    assert demand["flagged_votes"] == 0
    assert demand["genuine_votes"] == 14
    assert demand["unique_voters"] == 6
    assert demand["your_votes"] == 3
    assert [row["time_preference"] for row in demand["by_time_preference"]] == [
        "morning_peak", "evening_peak"
    ]


def test_allocated_bus_is_none_when_engine_found_nothing() -> None:
    """No route between these stops must stay "no route", never a named bus."""
    assert _allocated_bus({"best_match": None, "alternatives": []}) is None


def test_allocated_bus_keeps_a_transfer_journey_as_a_chain() -> None:
    """A two-bus journey must never be presented as one allocated bus."""
    prediction = {
        "best_match": {
            "bus_number": "500-D",
            "bus_chain": "500-D -> KBS-1K",
            "transfers": 1,
            "matched_current_stop": "Central Silk Board",
            "matched_destination": "Marathahalli",
            "transfer_stops": ["Marathahalli Bridge"],
            "trip_count": 132,
            "first_trips": ["05:25:00"],
            "legs": [
                {"bus_number": "500-D", "from_stop": "Central Silk Board",
                 "to_stop": "Marathahalli Bridge", "trip_count": 132, "first_trips": ["05:25:00"]},
                {"bus_number": "KBS-1K", "from_stop": "Marathahalli Bridge",
                 "to_stop": "Marathahalli", "trip_count": 40, "first_trips": ["06:00:00"]},
            ],
        },
        "alternatives": [],
    }

    allocated = _allocated_bus(prediction)

    # bus_number is the bus to board FIRST, and the chain still names both.
    assert allocated["bus_number"] == "500-D"
    assert allocated["bus_chain"] == "500-D -> KBS-1K"
    assert allocated["transfers"] == 1
    assert [leg["bus_number"] for leg in allocated["legs"]] == ["500-D", "KBS-1K"]
    assert allocated["board_at"] == "Central Silk Board"
    assert allocated["alight_at"] == "Marathahalli"


def test_other_options_skips_the_allocated_journey() -> None:
    """alternatives[0] IS the allocated journey; listing it again is a duplicate."""
    prediction = {
        "best_match": {"bus_number": "500-D"},
        "alternatives": [
            {"bus_chain": "500-D", "transfers": 0, "total_stops": 12,
             "legs": [{"from_stop": "A", "to_stop": "B"}]},
            {"bus_chain": "501-C", "transfers": 0, "total_stops": 14,
             "legs": [{"from_stop": "A", "to_stop": "B"}]},
        ],
    }

    options = _other_options(prediction)

    assert [option["bus_chain"] for option in options] == ["501-C"]


def test_depot_review_reports_the_latest_and_hides_who_reviewed_it() -> None:
    """Only the acknowledgement, and never another user's id."""
    from app.api.routes import DEPLOYED_BUSES

    DEPLOYED_BUSES.extend([
        {"route_number": "500-D", "note": "first look", "timestamp": "09:00:00",
         "status": "Reviewed by depot manager", "reviewed_by": "depot-user-1"},
        {"route_number": "500-D", "note": "adding a peak trip", "timestamp": "10:15:00",
         "status": "Reviewed by depot manager", "reviewed_by": "depot-user-2"},
        {"route_number": "999-Z", "note": "unrelated", "timestamp": "11:00:00",
         "status": "Reviewed by depot manager", "reviewed_by": "depot-user-3"},
    ])
    try:
        review = _depot_review({"500-D"})
    finally:
        DEPLOYED_BUSES.clear()

    assert review["route_number"] == "500-D"
    assert review["note"] == "adding a peak trip"
    assert review["at"] == "10:15:00"
    assert "reviewed_by" not in review


def test_depot_review_is_none_for_an_unreviewed_route() -> None:
    from app.api.routes import DEPLOYED_BUSES

    assert not DEPLOYED_BUSES
    assert _depot_review({"500-D"}) is None


@pytest.mark.asyncio
async def test_directional_counts_only_for_accepted_personal_routes():
    from app.api.votes import route_counts
    from unittest.mock import MagicMock
    collection = MagicMock()
    vote = dict(current_stop="A", destination="B", accepted=True, is_flagged=0)
    rejected = dict(vote, current_stop="B", destination="A", is_flagged=1, accepted=False)
    assert await route_counts(collection, [rejected]) == {}
    collection.aggregate.assert_not_called()
    collection.aggregate.return_value.__aiter__.return_value = [{"_id": {"a": "A", "b": "B"}, "count": 2}]
    assert await route_counts(collection, [vote, vote, rejected]) == {("A", "B"): 2}
    pipeline, = collection.aggregate.call_args.args
    assert pipeline[0]["$match"] == {"accepted": True, "is_flagged": 0,
                                     "$or": [{"current_stop": "A", "destination": "B"}]}
    assert pipeline[1]["$group"]["_id"]["user"] == "$user_id"


def test_out_of_range_suggests_two_nearest_distinct_stops():
    from time import time
    fix = LocationFix(latitude=0, longitude=0, accuracy=3, timestamp=time() * 1000)
    stops = [StopRecord(str(i), name, "", lat, 0) for i, (name, lat) in enumerate(
        [("Far", .02), ("Second", .003), ("CS-First", .0021), ("First", .002), ("First", .0015)])]
    with pytest.raises(OutsideVotingRange) as error:
        boarding_stop(fix, stops)
    assert error.value.nearby_stops == [
        {"name": "First", "distance_m": 167}, {"name": "Second", "distance_m": 334}]
    with pytest.raises(HTTPException) as inaccurate:
        boarding_stop(fix.model_copy(update={"accuracy": 80, "latitude": .002}), stops)
    assert not isinstance(inaccurate.value, OutsideVotingRange)


def test_ballari_and_distant_stops_are_not_voting_options():
    from time import time
    fix = LocationFix(latitude=15.13723, longitude=76.9202, accuracy=3, timestamp=time() * 1000)
    stops = [StopRecord("40174", "KSRTC-BALLARI BUS STAND", "", 15.13723, 76.9202),
             StopRecord("40118", "KSRTC-RAMPURA BUS STAND", "", 14.88259, 76.78339),
             StopRecord("21154", "Sapthagiri College", "", 13.06685, 77.50328)]
    from app.ml.data_loader import bmtc_stop_names
    from types import SimpleNamespace
    names = bmtc_stop_names([
        SimpleNamespace(full_name="KSRTC-Bengaluru", stops=[s.stop_name for s in stops] + ["Intercity"]),
        SimpleNamespace(full_name="Local", stops=["Sapthagiri College"]),
    ])
    assert names == {"Sapthagiri College"}
    stops = [s for s in stops if s.stop_name in names]
    with pytest.raises(OutsideVotingRange) as error:
        boarding_stop(fix, stops)
    assert error.value.nearby_stops == []
    with pytest.raises(OutsideVotingRange) as error:
        boarding_stop(fix, stops + [StopRecord("1", "Far", "", 15.13723, 76.95),
                                    StopRecord("2", "Near", "", 15.13723, 76.9212)])
    assert [s["name"] for s in error.value.nearby_stops] == ["Near"]


@pytest.mark.asyncio
async def test_intercity_destination_rejected_before_vote_write():
    from time import time
    from types import SimpleNamespace
    from app.api.votes import create_vote
    predictor = SimpleNamespace(
        voting_names={"College"},
        voting_stops=[StopRecord("1", "College", "", 13, 77)],
        stop_names=["College", "KSRTC-BALLARI BUS STAND"],
    )
    request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(predictor=predictor)))
    vote = VoteRequest(location=LocationFix(latitude=13, longitude=77, accuracy=4,
                                           timestamp=time() * 1000),
                       destination="KSRTC-BALLARI BUS STAND")
    with patch("app.api.votes.submit_vote") as write, pytest.raises(HTTPException) as exc:
        await create_vote(vote, request, {"sub": "fixture"})
    assert exc.value.status_code == 422
    write.assert_not_called()
