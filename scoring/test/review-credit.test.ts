import { describe, expect, it } from "vitest";
import { reviewReposFromTopRepos } from "../src/extract";
import { ratingForScore } from "../src/rating";
import {
  REVIEW_POINTS_MAX,
  contributionCeilingV20,
  contributionEvidenceCeiling,
  effectiveReviews,
  followRatioPoints,
  followRatioRelief,
  logRatio,
  reviewContributionPoints,
  reviewRepoPrestige,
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

  it("follows the PR-volume log family: logRatio(E / 10, 100), full at 1000", () => {
    const s = (n: number) => reviewStewardship(withReviews(maintainer, [repo(20000, n, 10_000)]));
    expect(s(100)).toBeCloseTo(Math.log10(11) / Math.log10(101), 9);
    expect(s(1000)).toBe(1);
    expect(s(100_000)).toBe(1);
    expect(reviewContributionPoints(withReviews(maintainer, [repo(20000, 100_000, 100_000)]))).toBeLessThanOrEqual(REVIEW_POINTS_MAX);
  });

  it("has a falling marginal weight per review, and a handful of reviews barely counts", () => {
    const s = (n: number) => reviewStewardship(withReviews(maintainer, [repo(20000, n, 10_000)]));
    const marginal = (n: number) => s(n + 1) - s(n);
    expect(marginal(10)).toBeGreaterThan(marginal(100));
    expect(marginal(100)).toBeGreaterThan(marginal(900));
    expect(s(3)).toBeLessThan(0.06);
    // Per review, worth less than a merged PR at the same count (PR volume: 16 x logRatio(n, 200)).
    const prMarginal = (n: number) => 16 * (logRatio(n + 1, 200) - logRatio(n, 200));
    for (const n of [10, 100]) expect(REVIEW_POINTS_MAX * marginal(n)).toBeLessThan(prMarginal(n));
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
    expect(before.sub_scores.contribution_quality).toBe(23.4);
    expect(after.sub_scores.contribution_quality).toBe(27);
    expect(after.sub_scores.community_influence).toBe(7.4);
    expect(after.final_score).toBe(95.2);
    expect(ratingForScore(after.final_score).id).toBe("mahayana");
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
    expect(farmed.final_score - base.final_score).toBeLessThanOrEqual(REVIEW_POINTS_MAX + 0.05);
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
});
