/**
 * Regenerate fixtures/review-credit-fixtures.json (v20 review stewardship and
 * follow-ratio relief) from the TypeScript reference. Go and Python replay it.
 * All identities are fixture-*; metrics of the maintainer case are a recorded
 * real maintainer profile with names removed.
 */
import { writeFileSync } from "node:fs";
import { score } from "../src/score";
import type { RawMetrics, ReviewRepo } from "../src/types";

const maintainer = {
  username: "fixture-review-maintainer", bio: "maintainer",
  account_age_years: 12.48, followers: 852, following: 2483, public_repos: 67, fetched_repo_count: 67,
  original_repo_count: 23, nonempty_original_repo_count: 23, fork_repo_count: 52, empty_original_repo_count: 0,
  total_stars: 3380.448366948948, max_stars: 1268.232461426964, weighted_total_stars: 3235.55, weighted_max_stars: 1267.98,
  content_skill_star_share: 0.058480863664919856, content_skill_confidence: 0.9834680344584306, top_repo_engagement_ratio: 0.805,
  personal_original_project_quality_score: 16.3, attributed_original_repo_count: 8, attributed_original_repo_stars: 2098.448366948949,
  best_original_repo_quality_score: 1, top_starred_original_repo_quality_score: 1,
  merged_pr_count: 640, external_merged_pr_count: 333.10119645917047, external_high_star_pr_share: 0.57, own_pr_community: 0.1071,
  workflow_landed_pr_count: 0, total_pr_count: 736, issues_created: 564, last_year_contributions: 2965, activity_type_count: 4,
  contribution_years_active: 13, days_since_last_activity: 0, recent_merged_pr_sample: 50, recent_trivial_pr_count: 0,
  recent_doc_like_pr_count: 17, recent_doc_like_pr_ratio: 0.34, presentation_churn_share: 0.05482856646239926,
  presentation_core_churn_share: 0.9395317785307838, presentation_repo_concentration: 1.0000000000000002,
  presentation_pr_sample: 3.635466731044916, presentation_core_pr_count: 2.409540264889258, recent_external_pr_sample: 44,
  recent_external_doc_like_pr_count: 15, recent_external_doc_like_pr_ratio: 0.34, max_impact_repo_stars: 77991,
  impact_prestige_score: 0.6914, impact_pr_count: 576, workflow_landed_impact_pr_count: 0, impact_depth_raw: 28.48,
  verified_impact_pr_count: 17, core_impact_pr_count: 12, doc_like_impact_pr_count: 5, unverified_impact_pr_count: 559,
  impact_repo_count: 35,
  impact_repos: [
    { repo: "fixture-a/kv", stars: 77991, commits: 9, prs: 1 },
    { repo: "fixture-b/store", stars: 52739, commits: 2, prs: 2 },
    { repo: "fixture-c/txn", stars: 26000, commits: 1, prs: 1 },
    { repo: "fixture-d/tsdb", stars: 25229, commits: 1, prs: 1 },
    { repo: "fixture-e/handbook", stars: 11659, commits: 0, prs: 1 },
    { repo: "fixture-f/kvdb", stars: 6141, commits: 59, prs: 26 },
    { repo: "fixture-g/rpc", stars: 5005, commits: 1177, prs: 42 },
    { repo: "fixture-h/ctx-go", stars: 16, commits: 201, prs: 211 },
    { repo: "fixture-review-maintainer/net", stars: 963, commits: 517, prs: 14 },
    { repo: "fixture-i/quant", stars: 212, commits: 318, prs: 55 },
    { repo: "fixture-j/skills", stars: 21, commits: 253, prs: 68 },
    { repo: "fixture-k/ctx", stars: 2278, commits: 166, prs: 61 },
  ],
  impact_commit_count: 3745, commit_contribution_aggregation_unavailable: false,
  merged_pr_contribution_aggregation_incomplete: false, external_trivial_pr_count: 0, star_inflation_suspect: false,
  closed_unmerged_pr_count: 89, maintainer_closed_unmerged_pr_count: 14, self_closed_external_pr_count: 62,
  self_closed_own_repo_pr_count: 13, unknown_closed_unmerged_pr_count: 0, pr_rejection_rate: 0.02, recent_pr_sample: 30,
  top_repo_pr_target: "fixture-j/skills", top_repo_pr_share: 0.97, templated_pr_ratio: 0.07, pr_flood_suspect: false,
} as unknown as RawMetrics;

/** reviewed_prs per attributed repo as the co-creator probe recorded them. */
const maintainerReviews: ReviewRepo[] = [
  { repo: "fixture-g/rpc", stars: 5005, reviewed_prs: 1309, landed: 42 + 1146 / 4 },
  { repo: "fixture-f/kvdb", stars: 6141, reviewed_prs: 455, landed: 26 + 42 / 4 },
  { repo: "fixture-k/ctx", stars: 2278, reviewed_prs: 296, landed: 61 + 169 / 4 },
  { repo: "fixture-l/kiwi", stars: 56, reviewed_prs: 76, landed: 58 + 68 / 4 },
  { repo: "fixture-i/quant", stars: 212, reviewed_prs: 11, landed: 55 + 315 / 4 },
];

/** A weak but real account: a few merged PRs, small projects, modest social graph. */
const weak = {
  username: "fixture-weak", bio: "dev", account_age_years: 3, contribution_years_active: 3,
  nonempty_original_repo_count: 6, total_stars: 40, max_stars: 25, best_original_repo_quality_score: 0.5,
  merged_pr_count: 15, external_merged_pr_count: 12, total_pr_count: 18, issues_created: 10,
  max_impact_repo_stars: 0, impact_pr_count: 0, impact_depth_raw: 0, followers: 40, following: 60,
  last_year_contributions: 400, days_since_last_activity: 3, activity_type_count: 4, fetched_repo_count: 12,
  public_repos: 12, fork_repo_count: 2, empty_original_repo_count: 0, star_inflation_suspect: false,
  recent_merged_pr_sample: 10, recent_trivial_pr_count: 0, external_trivial_pr_count: 0,
  closed_unmerged_pr_count: 3, pr_rejection_rate: 0.1, recent_pr_sample: 12, top_repo_pr_target: null,
  top_repo_pr_share: 0.3, templated_pr_ratio: 0, pr_flood_suspect: false,
} as unknown as RawMetrics;

/** Follow-for-follow farmer: huge following, few followers, thin work. */
const farmer = {
  ...weak, username: "fixture-follow-farmer", followers: 600, following: 9000, merged_pr_count: 4,
  external_merged_pr_count: 2, total_pr_count: 5, nonempty_original_repo_count: 30, total_stars: 120, max_stars: 40,
} as unknown as RawMetrics;

const cases: Record<string, RawMetrics> = {
  maintainer_missing_review_evidence: maintainer,
  maintainer_with_reviews: { ...maintainer, review_repos: maintainerReviews },
  maintainer_reviews_low_follower_mass: { ...maintainer, followers: 90, following: 260, review_repos: maintainerReviews },
  weak_account_mega_reviews: {
    ...weak,
    review_repos: [{ repo: "fixture-mega/os", stars: 180000, reviewed_prs: 5000, landed: 15 }],
  },
  review_only_account_no_code: {
    ...weak, username: "fixture-review-only", merged_pr_count: 0, external_merged_pr_count: 0, total_pr_count: 0,
    review_repos: [{ repo: "fixture-mega/os", stars: 180000, reviewed_prs: 3000, landed: 0 }],
  },
  tiny_repo_alt_review_ring: {
    ...weak, username: "fixture-alt-ring",
    review_repos: [{ repo: "fixture-alt-ring/toy", stars: 12, reviewed_prs: 4000, landed: 400 }],
  },
  follow_farmer: farmer,
  follow_farmer_big_audience_no_work: { ...farmer, username: "fixture-farmer-audience", followers: 2600, following: 12000 },
  established_follower_heavy_following: {
    ...maintainer, username: "fixture-heavy-follower", followers: 1500, following: 4000,
  },
  // Round 3: possible PR flooders earn no review credit.
  maintainer_reviews_pr_flood_suspect: { ...maintainer, review_repos: maintainerReviews, pr_flood_suspect: true },
  // Uncapped raw term: 14 giant repos at the 8x landed cap (E ~ 22k effective reviews).
  maintainer_giant_review_flood: {
    ...maintainer,
    review_repos: Array.from({ length: 14 }, (_, i) => ({ repo: `fixture-giant-${i}/r`, stars: 200_000, reviewed_prs: 50_000, landed: 200 })),
  },
  // Own repositories (v9 facts): adopted project with outside authors, capped by others' merged PRs.
  own_repo_reviews_adopted: {
    ...weak, username: "fixture-own-adopted", merged_pr_count: 60, external_merged_pr_count: 20, total_pr_count: 65,
    review_repos: [{ repo: "fixture-own-adopted/lib", stars: 4000, reviewed_prs: 900, landed: 300, own: true, outside_authors: 9, merged_external: 350 }],
  },
  own_repo_reviews_no_outside_authors: {
    ...weak, username: "fixture-own-solo", merged_pr_count: 60, external_merged_pr_count: 20, total_pr_count: 65,
    review_repos: [{ repo: "fixture-own-solo/lib", stars: 4000, reviewed_prs: 900, landed: 300, own: true, outside_authors: 1, merged_external: 350 }],
  },
  // Adoption fades in from 2 outside authors to full at 8: 5 authors earn half weight.
  own_repo_reviews_five_outside_authors: {
    ...weak, username: "fixture-own-five", merged_pr_count: 60, external_merged_pr_count: 20, total_pr_count: 65,
    review_repos: [{ repo: "fixture-own-five/lib", stars: 4000, reviewed_prs: 900, landed: 300, own: true, outside_authors: 5, merged_external: 350 }],
  },
  own_skill_repo_reviews: {
    ...weak, username: "fixture-own-skills", merged_pr_count: 60, external_merged_pr_count: 20, total_pr_count: 65,
    review_repos: [{ repo: "fixture-own-skills/prompts", stars: 4000, reviewed_prs: 900, landed: 300, own: true, outside_authors: 9, merged_external: 350, content_share: 1 }],
  },
};

const out = Object.fromEntries(
  Object.entries(cases).map(([name, input]) => {
    const s = score(input);
    return [name, { input, expected: { sub_scores: s.sub_scores, base_score: s.base_score, final_score: s.final_score } }];
  }),
);
writeFileSync(
  new URL("../fixtures/review-credit-fixtures.json", import.meta.url),
  JSON.stringify(out, null, 2) + "\n",
);
