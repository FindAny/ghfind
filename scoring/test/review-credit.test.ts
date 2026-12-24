import { describe, expect, it } from "vitest";
import { computeOwnRepoCommunityFacts, ownReviewRepo, ownReviewReposFromContribRepos, reviewReposFromTopRepos } from "../src/extract";
import type { ContribRepoAgg, OwnRepoCommunityContext, OwnRepoCommunityRaw } from "../src/extract";
import { ratingForScore } from "../src/rating";
import {
  CONTRIBUTION_EVIDENCE_SCALE,
  REVIEW_POINTS_AT_REFERENCE,
  REVIEW_POINTS_MAX,
  LEGACY_SUBSCORE_MAX,
  SUBSCORE_MAX,
  subScoreMaxFor,
  accountMaturity,
  contributionCeilingV20,
  contributionQualityEvidence,
  contributionTransfer,
  contributionEvidenceCeiling,
  effectiveReviews,
  followRatioPoints,
  followRatioRelief,
  logRatio,
  reviewContributionPoints,
  reviewLogSignal,
  reviewRepoPrestige,
  reviewRepoWeight,
  reviewStewardship,
  roundHalfEven,
  score,
} from "../src/score";
import type { RawMetrics, ReviewRepo, TopRepo } from "../src/types";
import fixtures from "../fixtures/review-credit-fixtures.json";

type Fixture = { input: RawMetrics; expected: { sub_scores: Record<string, number>; base_score: number; final_score: number } };
const cases = fixtures as unknown as Record<string, Fixture>;
const maintainer = cases.maintainer_missing_review_evidence!.input;
const maintainerReviews = cases.maintainer_with_reviews!.input.review_repos!;
const weak = cases.follow_farmer!.input; // thin-work base reused below

const withReviews = (m: RawMetrics, review_repos: ReviewRepo[]): RawMetrics => ({ ...m, review_repos });
const repo = (stars: number, reviewed_prs: number, landed: number, name = "fixture-x/r"): ReviewRepo => ({ repo: name, stars, reviewed_prs, landed });

describe("v20 review fixtures", () => {
  it.each(Object.entries(cases))("%s replays bit-for-bit", (_name, fixture) => {
    const got = score(fixture.input);
    expect(got.sub_scores).toEqual(fixture.expected.sub_scores);
    expect(got.base_score).toBe(fixture.expected.base_score);
    expect(got.final_score).toBe(fixture.expected.final_score);
  });
});

describe("review prestige and weighting", () => {
  it("gives tiny repos nothing and saturates at 10k stars", () => {
    expect(reviewRepoPrestige(0)).toBe(0);
    expect(reviewRepoPrestige(30)).toBe(0);
    expect(reviewRepoPrestige(100)).toBeLessThan(0.15);
    expect(reviewRepoPrestige(1000)).toBeGreaterThan(0.6);
    expect(reviewRepoPrestige(10_000)).toBeCloseTo(1, 3);
    expect(reviewRepoPrestige(500_000)).toBe(1);
    let prev = -1;
    for (const s of [0, 10, 50, 200, 800, 3000, 9000, 20000]) {
      expect(reviewRepoPrestige(s)).toBeGreaterThanOrEqual(prev);
      prev = reviewRepoPrestige(s);
    }
  });

  it("caps counted reviews at 8x the user's own landed work in that repo", () => {
    expect(effectiveReviews(withReviews(maintainer, [repo(20000, 5000, 10)]))).toBeCloseTo(80, 6);
    expect(effectiveReviews(withReviews(maintainer, [repo(20000, 50, 10)]))).toBeCloseTo(50, 6);
  });

  it("ignores reviews in a repo where the user landed no code", () => {
    expect(effectiveReviews(withReviews(maintainer, [repo(200_000, 3000, 0)]))).toBe(0);
    expect(reviewStewardship(withReviews(maintainer, [repo(200_000, 3000, 0)]))).toBe(0);
  });

  it("counts a duplicated repo once (case-insensitive, strongest row)", () => {
    const one = effectiveReviews(withReviews(maintainer, [repo(20000, 100, 50, "Org/Repo")]));
    const dup = effectiveReviews(withReviews(maintainer, [repo(20000, 100, 50, "Org/Repo"), repo(20000, 40, 50, "org/repo")]));
    expect(dup).toBe(one);
  });

  it("uses an uncapped log curve: 4 x log10(1 + E/10) / log10(101)", () => {
    const pts = (n: number) => reviewContributionPoints(withReviews(maintainer, [repo(20000, n, 100_000)]));
    expect(pts(100)).toBeCloseTo(4 * Math.log10(11) / Math.log10(101), 9);
    expect(pts(1000)).toBeCloseTo(REVIEW_POINTS_AT_REFERENCE, 9);
    expect(pts(10_000)).toBeCloseTo(4 * Math.log10(1001) / Math.log10(101), 9); // about 6
    expect(pts(100_000)).toBeCloseTo(4 * Math.log10(10_001) / Math.log10(101), 9); // about 8
    expect(pts(100_000)).toBeGreaterThan(pts(10_000));
    // The ceiling-lift factor stays clamped at 1.
    expect(reviewLogSignal(withReviews(maintainer, [repo(20000, 100_000, 100_000)]))).toBeGreaterThan(1.9);
    expect(reviewStewardship(withReviews(maintainer, [repo(20000, 100_000, 100_000)]))).toBe(1);
    expect(REVIEW_POINTS_MAX).toBe(REVIEW_POINTS_AT_REFERENCE);
  });

  it("bounds an uncapped review flood by the dimension's soft ceiling and maximum", () => {
    const giant = Array.from({ length: 40 }, (_, i) => repo(400_000, 1_000_000, 100_000, `fixture-giant-${i}/r`));
    for (const base of [maintainer, cases.weak_account_mega_reviews!.input, weak]) {
      const m = withReviews(base, giant);
      expect(contributionQualityEvidence(m)).toBeLessThanOrEqual(CONTRIBUTION_EVIDENCE_SCALE);
      expect(contributionQualityEvidence(m)).toBeLessThanOrEqual(contributionCeilingV20(m));
      expect(score(m).sub_scores.contribution_quality).toBeLessThanOrEqual(SUBSCORE_MAX.contribution_quality);
    }
  });

  it("has a falling marginal weight per review, and a handful of reviews barely counts", () => {
    const s = (n: number) => reviewLogSignal(withReviews(maintainer, [repo(20000, n, 10_000)]));
    const marginal = (n: number) => s(n + 1) - s(n);
    expect(marginal(10)).toBeGreaterThan(marginal(100));
    expect(marginal(100)).toBeGreaterThan(marginal(900));
    expect(s(3)).toBeLessThan(0.06);
    // Per review, worth less than a merged PR at the same count (PR volume: 16 x logRatio(n, 200)).
    const prMarginal = (n: number) => 16 * (logRatio(n + 1, 200) - logRatio(n, 200));
    for (const n of [10, 100]) expect(REVIEW_POINTS_AT_REFERENCE * marginal(n)).toBeLessThan(prMarginal(n));
  });

  it("needs account-level authored code: review-only accounts earn nothing", () => {
    const noCode = { ...maintainer, merged_pr_count: 0, impact_commit_count: 0 } as RawMetrics;
    expect(reviewStewardship(withReviews(noCode, [repo(200_000, 3000, 500)]))).toBe(0);
  });
});

describe("contribution quality with review evidence", () => {
  it("missing review evidence keeps the v19 ceiling and adds nothing", () => {
    expect(contributionCeilingV20(maintainer)).toBe(contributionEvidenceCeiling(maintainer));
    expect(reviewContributionPoints(maintainer)).toBe(0);
    expect(contributionCeilingV20(withReviews(maintainer, []))).toBe(contributionEvidenceCeiling(maintainer));
  });

  it("lifts a prestige-capped maintainer to the dimension maximum", () => {
    const before = score(maintainer);
    const after = score(withReviews(maintainer, maintainerReviews));
    expect(roundHalfEven(contributionQualityEvidence(maintainer), 1)).toBe(23.4);
    expect(before.sub_scores.contribution_quality).toBe(28.4);
    expect(after.sub_scores.contribution_quality).toBe(32);
    expect(after.sub_scores.community_influence).toBe(7.4);
    expect(after.final_score).toBe(95.2);
    expect(ratingForScore(after.final_score).id).toBe("mahayana");
  });

  it("gives possible PR flooders no review credit", () => {
    const flooded = { ...withReviews(maintainer, maintainerReviews), pr_flood_suspect: true };
    expect(reviewContributionPoints(flooded)).toBe(0);
    expect(contributionCeilingV20(flooded)).toBe(contributionEvidenceCeiling(flooded));
    expect(score(flooded).sub_scores.contribution_quality).toBe(score({ ...flooded, review_repos: undefined }).sub_scores.contribution_quality);
  });

  it("stores the one-year review count without scoring it", () => {
    const m = withReviews(maintainer, maintainerReviews);
    expect(score({ ...m, pr_review_contributions_last_year: 5000 })).toEqual(score(m));
  });

  it("review evidence never lowers any sub-score or the total", () => {
    const evidence = [
      [repo(50, 10, 5)],
      [repo(5000, 200, 40)],
      [repo(120_000, 5000, 15), repo(30, 4000, 400)],
      maintainerReviews,
    ];
    for (const [, fixture] of Object.entries(cases)) {
      const base = score({ ...fixture.input, review_repos: undefined });
      for (const e of evidence) {
        const got = score(withReviews(fixture.input, e));
        for (const [k, v] of Object.entries(base.sub_scores)) {
          expect(got.sub_scores[k as keyof typeof base.sub_scores]).toBeGreaterThanOrEqual(v);
        }
        expect(got.final_score).toBeGreaterThanOrEqual(base.final_score);
      }
    }
  });
});

describe("anti-gaming", () => {
  it("a weak account cannot review its way into a top realm", () => {
    const weakDev = cases.weak_account_mega_reviews!.input;
    const base = score({ ...weakDev, review_repos: undefined });
    const farmed = score(withReviews(weakDev, [repo(400_000, 100_000, 15), repo(250_000, 100_000, 15, "fixture-y/r")]));
    expect(farmed.final_score - base.final_score).toBeLessThanOrEqual(REVIEW_POINTS_AT_REFERENCE + 0.05);
    expect(ratingForScore(farmed.final_score).rank).toBeLessThanOrEqual(ratingForScore(base.final_score).rank + 1);
    expect(farmed.final_score).toBeLessThan(60);
  });

  it("an alt-account review ring in a tiny repo earns nothing", () => {
    const ring = cases.tiny_repo_alt_review_ring!.input;
    expect(score(ring).final_score).toBe(score({ ...ring, review_repos: undefined }).final_score);
  });

  it("a review-only account with no merged code earns nothing", () => {
    const only = cases.review_only_account_no_code!.input;
    expect(score(only).final_score).toBe(score({ ...only, review_repos: undefined }).final_score);
  });

  it("a mega-repo review flood is capped by the landed-work multiple", () => {
    const one = effectiveReviews(withReviews(maintainer, [repo(300_000, 50_000, 3)]));
    expect(one).toBeLessThanOrEqual(24);
  });
});

describe("own-repository reviews", () => {
  const own = (over: Partial<ReviewRepo>): ReviewRepo => ({
    repo: "fixture-me/lib", stars: 4000, reviewed_prs: 900, landed: 300, own: true, outside_authors: 9, merged_external: 350, ...over,
  });

  it("counts only with real outside adoption: nothing below 2 authors, full at 8 (smoothStep((n − 2) / 6))", () => {
    expect(reviewRepoWeight(own({ outside_authors: 0 }))).toBe(0);
    expect(reviewRepoWeight(own({ outside_authors: 2 }))).toBe(0);
    expect(reviewRepoWeight(own({ outside_authors: undefined }))).toBe(0);
    expect(reviewRepoWeight(own({ outside_authors: 3 }))).toBeGreaterThan(0);
    expect(reviewRepoWeight(own({ outside_authors: 3 }))).toBeLessThan(reviewRepoWeight(own({ outside_authors: 5 })));
    expect(reviewRepoWeight(own({ outside_authors: 8 }))).toBe(reviewRepoWeight(own({ outside_authors: 50 })));
    expect(reviewRepoWeight(own({ outside_authors: 8 }))).toBe(reviewRepoWeight(own({ own: false })));
    expect(reviewRepoWeight(own({ outside_authors: 5 }))).toBeCloseTo(0.5 * reviewRepoWeight(own({ own: false })), 12);
  });

  it("gives repos of 30 stars or fewer nothing", () => {
    expect(reviewRepoWeight(own({ stars: 30 }))).toBe(0);
    expect(reviewRepoWeight(own({ stars: 5 }))).toBe(0);
  });

  it("caps counted reviews at other people's merged PRs", () => {
    const m = (merged_external: number | undefined) => effectiveReviews(withReviews(maintainer, [own({ merged_external })]));
    expect(m(40)).toBeCloseTo(40 * reviewRepoWeight(own({})), 9);
    expect(m(0)).toBe(0);
    expect(m(undefined)).toBeCloseTo(900 * reviewRepoWeight(own({})), 9);
  });

  it("discounts content, skill and prompt repositories to at most 0.25", () => {
    const code = reviewRepoWeight(own({}));
    expect(reviewRepoWeight(own({ content_share: 1 }))).toBeCloseTo(0.25 * code, 12);
    expect(reviewRepoWeight(own({ content_share: 0.5 }))).toBeCloseTo(0.625 * code, 12);
    expect(reviewRepoWeight({ ...repo(4000, 900, 300), content_share: 1 })).toBeCloseTo(0.25 * reviewRepoWeight(repo(4000, 900, 300)), 12);
  });

  it("a solo repo with stars but no outside authors earns nothing", () => {
    const solo = cases.own_repo_reviews_no_outside_authors!.input;
    expect(score(solo)).toEqual(score({ ...solo, review_repos: undefined }));
    const adopted = cases.own_repo_reviews_adopted!.input;
    expect(score(adopted).final_score).toBeGreaterThan(score({ ...adopted, review_repos: undefined }).final_score);
    expect(score(cases.own_skill_repo_reviews!.input).final_score).toBeLessThan(score(adopted).final_score);
  });
});

describe("v20 account maturity and contribution transfer", () => {
  it("maturity is 3 x min(age/7, 1) + 2 x min(active years/5, 1), max 5", () => {
    expect(accountMaturity(0, 0)).toBe(0);
    expect(accountMaturity(7, 5)).toBe(5);
    expect(accountMaturity(20, 20)).toBe(5);
    expect(accountMaturity(3.5, 2.5)).toBeCloseTo(2.5, 12);
    expect(accountMaturity(Number.NaN, -1)).toBe(0);
    expect(SUBSCORE_MAX.account_maturity).toBe(5);
    expect(SUBSCORE_MAX.contribution_quality).toBe(32);
  });

  it("keeps each stored score version on its own maxima", () => {
    const sum = (m: Record<string, number>) => Object.values(m).reduce((a, b) => a + b, 0);
    expect(subScoreMaxFor("v19")).toEqual(LEGACY_SUBSCORE_MAX);
    expect(subScoreMaxFor("v10").account_maturity).toBe(10);
    expect(subScoreMaxFor("v20")).toEqual(SUBSCORE_MAX);
    expect(subScoreMaxFor("v21")).toEqual(SUBSCORE_MAX);
    expect(subScoreMaxFor(null)).toEqual(SUBSCORE_MAX);
    expect(subScoreMaxFor("legacy")).toEqual(SUBSCORE_MAX);
    expect(sum(LEGACY_SUBSCORE_MAX)).toBe(100);
    expect(sum(SUBSCORE_MAX)).toBe(100);
  });

  it("transfer is monotone, 0 at 0, 25 at 20 and 32 at 27", () => {
    expect(contributionTransfer(0)).toBe(0);
    expect(contributionTransfer(10)).toBe(12.5);
    expect(contributionTransfer(20)).toBe(25);
    expect(contributionTransfer(27)).toBe(32);
    let prev = -1;
    for (let e = 0; e <= 27; e += 0.25) {
      expect(contributionTransfer(e)).toBeGreaterThan(prev);
      prev = contributionTransfer(e);
    }
  });

  it("an established contributor (evidence >= 20, 7y, 5 active years) keeps v19's total", () => {
    const m = { ...maintainer, review_repos: undefined };
    const v19Maturity = 10;
    const v19Contribution = roundHalfEven(contributionQualityEvidence(m), 1);
    const got = score(m).sub_scores;
    expect(got.account_maturity + got.contribution_quality).toBeCloseTo(v19Maturity + v19Contribution, 9);
  });
});

describe("v20 follow-ratio relief", () => {
  it("keeps v19 points whenever relief is smaller (never lowers)", () => {
    for (const [followers, following] of [[0, 0], [5, 0], [50, 10], [10, 50], [300, 9000], [5000, 100]]) {
      const v19 = followRatioPoints(followers, following);
      const v20 = Math.max(v19, followRatioRelief(followers, following, 60));
      expect(v20).toBeGreaterThanOrEqual(v19);
    }
  });

  it("restores full ratio points for a working maintainer with a real audience", () => {
    expect(followRatioPoints(852, 2483)).toBe(1);
    expect(followRatioRelief(852, 2483, 60.8)).toBeGreaterThan(2.9);
  });

  it("stays effective against follow farmers with few followers", () => {
    expect(followRatioRelief(90, 3000, 60)).toBeLessThan(0.01);
    expect(followRatioRelief(600, 9000, 60)).toBeLessThan(0.5);
    const v19Community = roundHalfEven(logRatio(600, 2000) * 5 + followRatioPoints(600, 9000), 1);
    expect(score(weak).sub_scores.community_influence - v19Community).toBeLessThanOrEqual(0.1);
  });

  it("gives a big audience without a work record little relief", () => {
    expect(followRatioRelief(2600, 12000, 10)).toBe(0);
    expect(followRatioRelief(2600, 12000, 21.7)).toBeLessThan(0.5);
  });

  it("fades with the follower/following ratio below the 0.3 farm line", () => {
    const at = (ratio: number) => followRatioRelief(1500, 1500 / ratio, 60);
    expect(at(0.3)).toBeCloseTo(3, 3);
    expect(at(0.15)).toBeLessThan(at(0.3));
    expect(at(0.05)).toBeLessThan(0.3);
  });
});

describe("ownReviewRepo and v9 community facts", () => {
  const raw = (over: Partial<OwnRepoCommunityRaw> = {}): OwnRepoCommunityRaw => ({
    repo: "fixture-me/lib", forks: 10, contributors: [], merged_total: 120, closed_unmerged_total: 10, issues_total: 0,
    prs_opened_total: 140, merged: [], issues: [], ...over,
  });
  const ctx: OwnRepoCommunityContext = {
    login: "fixture-me", owner_orgs: [], mutual_owners: [], attributed: false, now: "2026-12-01T00:00:00Z", profiles: {},
  };

  it("v8 facts lack the review count: no own-repo review evidence", () => {
    const facts = computeOwnRepoCommunityFacts(raw(), ctx);
    expect(facts.reviewed_outside_merged).toBeUndefined();
    expect(ownReviewRepo({ repo: "fixture-me/lib", stars: 4000, landed: 300, facts })).toBeNull();
  });

  it("v9 facts carry the review count, the outside-author count and others' merged PRs", () => {
    const facts = computeOwnRepoCommunityFacts(raw({ reviewed_merged_total: 80 }), ctx);
    expect(facts.reviewed_outside_merged).toBe(80);
    expect(facts.outside_merged_total).toBe(120);
    expect(facts.outside_authors).toBe(0);
    expect(ownReviewRepo({ repo: "fixture-me/lib", stars: 4000, landed: 300, content_share: 0.1, facts })).toEqual({
      repo: "fixture-me/lib", stars: 4000, reviewed_prs: 80, landed: 300, own: true, outside_authors: 0, merged_external: 120, content_share: 0.1,
    });
  });

  it("builds own review evidence from measured own repos, without merge commits", () => {
    const facts = computeOwnRepoCommunityFacts(raw({ reviewed_merged_total: 80 }), ctx);
    const agg = (over: Partial<ContribRepoAgg>): ContribRepoAgg => ({
      repo: "fixture-me/lib", stars: 4000, is_private: false, is_fork: false, owner_login: "fixture-me", commits: 500, prs: 100,
      active_years: 4, merge_commits: 100, community_facts: facts, content_skill_share: 0.2, ...over,
    });
    const out = ownReviewReposFromContribRepos([
      agg({}),
      agg({ repo: "fixture-other/x", owner_login: "fixture-other" }),
      agg({ repo: "fixture-org/attributed", owner_login: "fixture-org", attributed_original: true }),
      agg({ repo: "fixture-me/fork", is_fork: true }),
      agg({ repo: "fixture-me/unmeasured", community_facts: undefined }),
      agg({ repo: "fixture-me/v8", community_facts: computeOwnRepoCommunityFacts(raw(), ctx) }),
    ], "Fixture-Me", false);
    expect(out.map((r) => r.repo)).toEqual(["fixture-me/lib", "fixture-org/attributed"]);
    expect(out[0]).toMatchObject({ landed: 200, content_share: 0.2, own: true });
    expect(ownReviewReposFromContribRepos([agg({})], "fixture-me", true)).toEqual([]);
  });
});

describe("reviewReposFromTopRepos", () => {
  const top = (over: Partial<TopRepo>): TopRepo => ({
    name: "r", name_with_owner: "fixture-org/r", stars: 5000, forks: 1, open_issues: 0, size: 1, language: "Go",
    description: null, pushed_at: null, ...over,
  });
  const facts = { user_commits: 400, total_commits: 4000, leading_commits: 400, user_merged_prs: 40, total_merged_prs: 2000,
    active_years: 5, core_churn: 1000, sampled_churn: 2000, substantive_samples: 5, samples: 10 };

  it("reuses attributed co-creator review counts only", () => {
    const out = reviewReposFromTopRepos([
      top({ attributed_original: true, co_creator_facts: { ...facts, reviewed_prs: 300 } }),
      top({ name_with_owner: "fixture-org/not-attributed", co_creator_facts: { ...facts, reviewed_prs: 900 } }),
      top({ name_with_owner: "fixture-org/no-count", attributed_original: true, co_creator_facts: facts }),
      top({ name_with_owner: "fixture-org/zero", attributed_original: true, co_creator_facts: { ...facts, reviewed_prs: 0 } }),
      top({ name_with_owner: "fixture-me/own" }),
    ]);
    expect(out).toEqual([{ repo: "fixture-org/r", stars: 5000, reviewed_prs: 300, landed: 140 }]);
  });

  it("carries the content/skill share into the review weight", () => {
    const out = reviewReposFromTopRepos([top({ attributed_original: true, content_skill_share: 0.4, co_creator_facts: { ...facts, reviewed_prs: 300 } })]);
    expect(out).toEqual([{ repo: "fixture-org/r", stars: 5000, reviewed_prs: 300, landed: 140, content_share: 0.4 }]);
  });
});
