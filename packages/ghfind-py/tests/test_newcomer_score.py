"""v10 scoring has no newcomer maturity bonus (stdlib runner)."""
import json
import unittest
from pathlib import Path

from ghfind._score import score

FIXTURE = Path(__file__).resolve().parents[3] / "scoring/fixtures/newcomer-score-fixtures.json"
with FIXTURE.open(encoding="utf-8") as f:
    DATA = json.load(f)


class V10ScoreHasNoNewcomerBonusTests(unittest.TestCase):
    def test_maturity_is_age_and_span_only(self):
        m = DATA["metrics"]
        # v20: 3 x min(age / 7, 1) + 2 x min(active years / 5, 1), max 5.
        age_pts = min(m["account_age_years"] / 7, 1) * 3
        span_pts = min(m["contribution_years_active"] / 5, 1) * 2
        self.assertEqual(score(m)["sub_scores"]["account_maturity"], round(age_pts + span_pts, 1))

    def test_created_at_does_not_change_score(self):
        m = DATA["metrics"]
        self.assertEqual(score(m)["sub_scores"], score({**m, "created_at": None})["sub_scores"])
        self.assertEqual(score(m)["final_score"], score({**m, "created_at": None})["final_score"])


if __name__ == "__main__":
    unittest.main()
