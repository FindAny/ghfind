"""Offline tests for pure GitHub evidence classification (ghfind._extract)."""

import math
from datetime import datetime, timezone

import pytest

from ghfind._extract import (
    compute_closed_pr_breakdown,
    compute_impact_from_contrib_map,
    compute_impact_quality_signals,
    compute_org_repo_attribution,
    first_commit_history_after,
    is_doc_like_impact_pr,
    original_repo_quality_score,
    parse_github_noreply_login,
    parse_readme_features,
    prestige_work_multiplier,
    resolve_first_commit_github_login,
)


def _repo(**over):
    repo = {
        "repo": "foundation/platform",
        "stars": 24000,
        "is_private": False,
        "is_fork": False,
        "owner_login": "foundation",
        "commits": 0,
        "prs": 0,
        "active_years": 1,
    }
    repo.update(over)
    return repo


def _pr(**over):
    pr = {
        "title": "add my entry",
        "repo": "owner/repo",
        "repo_stars": 0,
        "churn": 100,
        "changed_files": 1,
        "trivial": False,
    }
    pr.update(over)
    return pr


def test_registry_and_directory_prs_are_doc_like():
    assert is_doc_like_impact_pr(_pr(repo="is-a-dev/register", repo_stars=10600))
    assert is_doc_like_impact_pr(_pr(repo="tuna/blogroll", repo_stars=2200))


def test_prestige_work_multiplier_matches_ts_thresholds():
    assert prestige_work_multiplier(40, 0) == 1.0
    assert prestige_work_multiplier(0, 12) == 1.0
    assert prestige_work_multiplier(10, 0) == pytest.approx(math.log10(3.25))
    assert prestige_work_multiplier(0, 3) == pytest.approx(math.log10(3.25))


def test_closed_pr_breakdown_excludes_workflow_landings():
    def closed(pr_id, actor, owner):
        return {
            "id": pr_id,
            "author": {"login": "alice"},
            "repository": {"owner": {"login": owner}},
            "timelineItems": {"nodes": [{"actor": {"login": actor}}]},
        }

    breakdown = compute_closed_pr_breakdown(
        [
            closed("workflow-pr", "merge-bot", "upstream"),
            closed("rejected-pr", "maintainer", "upstream"),
        ],
        2,
        "alice",
        {"workflow-pr"},
    )

    assert breakdown == {
        "closed_unmerged_pr_count": 1,
        "maintainer_closed_unmerged_pr_count": 1,
        "self_closed_external_pr_count": 0,
        "self_closed_own_repo_pr_count": 0,
        "unknown_closed_unmerged_pr_count": 0,
    }


def test_impact_quality_signals_exclude_workflow_landings_from_unverified():
    signals = compute_impact_quality_signals([], 10, "alice", 3)
    assert signals["unverified_impact_pr_count"] == 7


def test_one_off_registry_entries_do_not_count_as_ecosystem_impact():
    impact = compute_impact_from_contrib_map(
        [
            _repo(
                repo="is-a-dev/register",
                owner_login="is-a-dev",
                stars=10600,
                commits=1,
                prs=1,
            ),
            _repo(
                repo="tuna/blogroll",
                owner_login="tuna",
                stars=2200,
                commits=1,
                prs=1,
            ),
            _repo(repo="org/target", owner_login="org", stars=5000, prs=1),
        ],
        "contributor",
    )

    assert [repo["repo"] for repo in impact["impact_repos"]] == ["org/target"]
    assert impact["impact_repo_count"] == 1


def test_first_commit_history_cursor():
    assert first_commit_history_after("abc", 1) is None
    assert first_commit_history_after("abc", 2) == "abc 0"
    assert first_commit_history_after("abc", 2706) == "abc 2704"


def test_github_noreply_login_parsing():
    assert parse_github_noreply_login("48499089+fixture-account-070@users.noreply.github.com") == "fixture-account-070"
    assert parse_github_noreply_login("fixture-account-057@users.noreply.github.com") == "fixture-account-057"
    assert parse_github_noreply_login("person@example.com") is None


def test_first_commit_login_resolution_order():
    assert resolve_first_commit_github_login(
        author_login="alice",
        committer_login="bot",
        author_email="1+other@users.noreply.github.com",
    ) == {"login": "alice", "source": "author.user"}
    assert resolve_first_commit_github_login(committer_login="bob") == {
        "login": "bob",
        "source": "committer.user",
    }
    assert resolve_first_commit_github_login(
        author_email="12+fixture-account-017@users.noreply.github.com",
    ) == {"login": "fixture-account-017", "source": "noreply-email"}
    assert resolve_first_commit_github_login(author_email="fixture-account-017@example.com") == {
        "login": None,
        "source": "none",
    }


def test_first_commit_can_substitute_public_membership():
    attribution = compute_org_repo_attribution(
        _repo(repo="lab/layerfs", owner_login="lab", commits=200, prs=20, active_years=1),
        [],
        scored_login="alice",
        first_commit_login="alice",
    )
    assert attribution["repo"] == "lab/layerfs"
    assert attribution["score"] >= 5
    assert "first commit author is alice" in " ".join(attribution["evidence"])


def test_first_commit_does_not_skip_long_term_gate():
    assert compute_org_repo_attribution(
        _repo(repo="lab/plugins", owner_login="lab", commits=54, prs=12, active_years=1),
        [],
        scored_login="alice",
        first_commit_login="alice",
    ) is None


def test_foreign_first_commit_is_not_attributed():
    assert compute_org_repo_attribution(
        _repo(repo="lab/sandbox", owner_login="lab", commits=2000, prs=40, active_years=1),
        [],
        scored_login="alice",
        first_commit_login="other-dev",
    ) is None


def test_membership_evidence_wins_when_both_gates_match():
    attribution = compute_org_repo_attribution(
        _repo(repo="org/main-engine", owner_login="org", commits=90, prs=8, active_years=4),
        ["org"],
        scored_login="alice",
        first_commit_login="alice",
    )
    evidence = " ".join(attribution["evidence"])
    assert "org member of org" in evidence
    assert "first commit author" not in evidence


def test_sustained_registry_maintenance_still_counts():
    impact = compute_impact_from_contrib_map(
        [
            _repo(
                repo="is-a-dev/register",
                owner_login="is-a-dev",
                stars=10600,
                commits=20,
                prs=10,
            ),
        ],
        "contributor",
    )

    assert impact["impact_repo_count"] == 1
    assert impact["impact_repos"][0]["repo"] == "is-a-dev/register"


def test_notes_discount_softens_with_organic_traction():
    now = datetime(2026, 8, 1, tzinfo=timezone.utc)

    def notes(stars, forks):
        return {
            "name": "project",
            "stars": stars,
            "forks": forks,
            "size": 1800,
            "language": "Go",
            "description": "My learning notes for ML systems",
            "readme_excerpt": "Install usage examples architecture test. " * 20,
            "pushed_at": "2026-07-01T00:00:00Z",
        }

    assert original_repo_quality_score(notes(40, 5), "alice", now) == 0.55
    assert original_repo_quality_score(notes(7000, 50), "alice", now) == 0.55
    assert original_repo_quality_score(notes(7000, 500), "alice", now) == 0.75


def test_impact_cap_requires_representative_repository_coverage():
    def docs(repo):
        return _pr(repo=repo, repo_stars=2000, title="docs: update guide", files=["README.md"])
    single = [docs("org/benchmark") for _ in range(11)]
    signals = compute_impact_quality_signals(single, 38, "alice")
    assert signals["doc_like_impact_pr_count"] == 11
    assert signals["impact_quality_cap"] is None
    broad = [docs(f"org/project-{i % 3}") for i in range(12)]
    assert compute_impact_quality_signals(broad, 12, "alice")["impact_quality_cap"] == 4
    assert compute_impact_quality_signals(broad, 100, "alice")["impact_quality_cap"] is None
    concentrated = [docs(f"org/project-{0 if i < 10 else i}") for i in range(12)]
    assert compute_impact_quality_signals(concentrated, 12, "alice")["impact_quality_cap"] is None


_INTRO_PREFIX = "文" * 348
_SECTION_PREFIX = "a" * 218
_TITLE_PREFIX = "a" * 1491
_PREFIX_WITH_EMOJI = f"{'文' * 347}🚀"


@pytest.mark.parametrize(
    "name,markdown,expected",
    [
        ("an intro", f"# Project\n\n{_INTRO_PREFIX}🚀end", f"Intro: {_INTRO_PREFIX}… Sections:"),
        (
            "a section",
            f"# Project\n\nOverview.\n\n## Usage\n\n{_SECTION_PREFIX}🚀end",
            f"Usage: {_SECTION_PREFIX}… Signals: usage",
        ),
        ("the full summary", f"# {_TITLE_PREFIX}🚀end", f"Title: {_TITLE_PREFIX}…"),
        (
            "an intro where the emoji fits before the ellipsis",
            f"# Project\n\n{_PREFIX_WITH_EMOJI}end",
            f"Intro: {_PREFIX_WITH_EMOJI}… Sections:",
        ),
        (
            "an intro at the length limit",
            f"# Project\n\n{_INTRO_PREFIX}🚀",
            f"Intro: {_INTRO_PREFIX}🚀 Sections:",
        ),
    ],
)
def test_parse_readme_features_preserves_unicode(name, markdown, expected):
    features = parse_readme_features(markdown)
    summary = features["prompt_summary"]
    assert expected in summary
    utf16_len = sum(2 if ord(c) > 0xFFFF else 1 for c in summary)
    assert utf16_len <= 1500

