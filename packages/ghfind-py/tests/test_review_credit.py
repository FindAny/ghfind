"""v20 review stewardship + follow-ratio relief: replay the TypeScript fixtures."""
import json
from pathlib import Path

import pytest

from ghfind._community import compute_own_repo_community_facts
from ghfind._extract import own_review_repo, own_review_repos_from_contrib_repos, review_repos_from_top_repos
from ghfind._score import (SUBSCORE_MAX, account_maturity, contribution_ceiling_v20, contribution_evidence_ceiling,
                           contribution_transfer, review_contribution_points, review_repo_weight, review_stewardship,
                           sub_score_max_for,
                           score)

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


def test_review_repos_carry_content_share():
    facts = {"user_commits": 400, "user_merged_prs": 40, "reviewed_prs": 300}
    out = review_repos_from_top_repos([{"name": "r", "name_with_owner": "o/r", "stars": 5000, "attributed_original": True,
                                        "content_skill_share": 0.4, "co_creator_facts": facts}])
    assert out == [{"repo": "o/r", "stars": 5000, "reviewed_prs": 300, "landed": 140, "content_share": 0.4}]


def _raw(**over):
    raw = {"repo": "me/lib", "forks": 10, "contributors": [], "merged_total": 120, "closed_unmerged_total": 10,
           "issues_total": 0, "prs_opened_total": 140, "merged": [], "issues": []}
    raw.update(over)
    return raw


CTX = {"login": "me", "owner_orgs": [], "mutual_owners": [], "attributed": False, "now": "2026-12-01T00:00:00Z", "profiles": {}}


def test_own_repo_review_facts_v8_and_v9():
    v8 = compute_own_repo_community_facts(_raw(), CTX)
    assert "reviewed_outside_merged" not in v8
    assert own_review_repo("me/lib", 4000, 300, v8) is None
    v9 = compute_own_repo_community_facts(_raw(reviewed_merged_total=80), CTX)
    assert (v9["reviewed_outside_merged"], v9["outside_merged_total"], v9["outside_authors"]) == (80, 120, 0)
    assert own_review_repo("me/lib", 4000, 300, v9, content_share=0.1) == {
        "repo": "me/lib", "stars": 4000, "reviewed_prs": 80, "landed": 300, "own": True, "outside_authors": 0,
        "merged_external": 120, "content_share": 0.1}


def test_own_review_repos_from_contrib_repos():
    facts = compute_own_repo_community_facts(_raw(reviewed_merged_total=80), CTX)
    base = {"repo": "me/lib", "stars": 4000, "is_fork": False, "owner_login": "me", "commits": 500, "prs": 100,
            "merge_commits": 100, "community_facts": facts, "content_skill_share": 0.2}
    out = own_review_repos_from_contrib_repos([
        base,
        {**base, "repo": "other/x", "owner_login": "other"},
        {**base, "repo": "org/attributed", "owner_login": "org", "attributed_original": True},
        {**base, "repo": "me/fork", "is_fork": True},
        {**base, "repo": "me/v8", "community_facts": compute_own_repo_community_facts(_raw(), CTX)},
    ], "Me", False)
    assert [r["repo"] for r in out] == ["me/lib", "org/attributed"]
    assert out[0]["landed"] == 200 and out[0]["content_share"] == 0.2
    assert own_review_repos_from_contrib_repos([base], "me", True) == []


def test_own_repo_gates_and_flood_gate():
    own = {"repo": "me/lib", "stars": 4000, "reviewed_prs": 900, "landed": 300, "own": True, "outside_authors": 9,
           "merged_external": 350}
    assert review_repo_weight({**own, "outside_authors": 2}) == 0
    assert review_repo_weight({**own, "stars": 30}) == 0
    assert review_repo_weight({**own, "content_share": 1}) == pytest.approx(0.25 * review_repo_weight(own))
    m = CASES["maintainer_with_reviews"]["input"]
    assert review_contribution_points(m) > 0
    assert review_contribution_points({**m, "pr_flood_suspect": True}) == 0


def test_maturity_and_transfer():
    assert account_maturity(7, 5) == 5 and account_maturity(0, 0) == 0 and account_maturity(-1, float("nan")) == 0
    assert contribution_transfer(0) == 0 and contribution_transfer(20) == 25 and contribution_transfer(27) == 32
    assert SUBSCORE_MAX["account_maturity"] == 5 and SUBSCORE_MAX["contribution_quality"] == 32
    assert sub_score_max_for("v19")["account_maturity"] == 10 and sub_score_max_for("v19")["contribution_quality"] == 27
    assert sub_score_max_for("v20") == SUBSCORE_MAX and sub_score_max_for(None) == SUBSCORE_MAX
