import json
from unittest.mock import AsyncMock, Mock, patch

import pytest

from app.ml.predictor import BMTCBusPredictor
from app.services.vote_service import VoteFraudDetector


def test_cached_metrics_allow_public_search_without_offline_fit(tmp_path):
    routes = tmp_path / "routes.jsonl"
    stops = ["Silk Board", "Agara", "Bellandur", "Marathahalli"]
    routes.write_text(json.dumps(dict(
        route_number="500-X", full_name="Silk Board -> Marathahalli", trip_count=1,
        trip_list=["08:00:00"], stop_count=4, stops=stops, route_id="1", direction_id=0,
        source=stops[0], destination=stops[-1], normalized_stops=[s.lower() for s in stops],
    )), encoding="utf8")
    p = BMTCBusPredictor(routes, tmp_path)
    (tmp_path / "metrics.json").write_text(json.dumps({
        "schema_version": p.METRICS_SCHEMA_VERSION, "metrics": {"cached": True},
    }), encoding="utf8")
    with patch.object(p.tfidf, "fit", side_effect=AssertionError("offline model")):
        assert p.predict(stops[0], stops[-1], 2)["best_match"]["bus_number"] == "500-X"


@pytest.mark.asyncio
@pytest.mark.parametrize("counts,distinct,ip,flag", [
    ([9, 29], 14, None, False),
    ([10, 1], 1, None, True),
    ([1, 30], 1, None, True),
    ([1, 1, 50], 1, "127.0.0.1", True),
    ([1, 1], 15, None, True),
])
async def test_parallel_vote_checks_preserve_thresholds(counts, distinct, ip, flag):
    db = Mock()
    db.votes.count_documents = AsyncMock(side_effect=counts)
    db.votes.distinct = AsyncMock(return_value=list(range(distinct)))

    async def connection():
        yield db

    with patch("app.services.vote_service.get_db", connection):
        flagged, _ = await VoteFraudDetector().check("qa", "A", "B", ip)
    assert flagged is flag
