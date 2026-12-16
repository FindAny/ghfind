"""v20 review stewardship + follow-ratio relief: replay the TypeScript fixtures."""
import json
from pathlib import Path

import pytest

from ghfind._extract import review_repos_from_top_repos
from ghfind._score import contribution_ceiling_v20, contribution_evidence_ceiling, review_stewardship, score

CASES = json.loads((Path(__file__).resolve().parents[3] / "scoring/fixtures/review-credit-fixtures.json").read_text())


@pytest.mark.parametrize("name", sorted(CASES))
def test_review_credit_fixture(name):
    case = CASES[name]
    got = score(case["input"])
    assert got["sub_scores"] == case["expected"]["sub_scores"]
    assert got["base_score"] == case["expected"]["base_score"]
    assert got["final_score"] == case["expected"]["final_score"]


def test_missing_evidence_is_neutral():
    m = CASES["maintainer_missing_review_evidence"]["input"]
    assert contribution_ceiling_v20(m) == contribution_evidence_ceiling(m)
    no_code = {**m, "review_repos": [{"repo": "x/y", "stars": 200000, "reviewed_prs": 3000, "landed": 0}]}
    assert review_stewardship(no_code) == 0


def test_review_repos_from_top_repos_attributed_only():
    facts = {"user_commits": 400, "user_merged_prs": 40, "reviewed_prs": 300}
    out = review_repos_from_top_repos([
        {"name": "r", "name_with_owner": "o/r", "stars": 5000, "attributed_original": True, "co_creator_facts": facts},
        {"name": "n", "name_with_owner": "o/n", "stars": 5000, "co_creator_facts": facts},
        {"name": "z", "name_with_owner": "o/z", "stars": 5000, "attributed_original": True,
         "co_creator_facts": {**facts, "reviewed_prs": 0}},
    ])
    assert out == [{"repo": "o/r", "stars": 5000, "reviewed_prs": 300, "landed": 140}]
