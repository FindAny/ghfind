import type { SubScoreKey, Tier } from "./types";

/** Max points per sub-dimension (sums to 100). Single source for normalization.
 * v20 moved 5 points from account maturity (10 -> 5) to contribution quality (27 -> 32). */
export const SUBSCORE_MAX: Record<SubScoreKey, number> = {
  account_maturity: 5,
  original_project_quality: 18,
  contribution_quality: 32,
  ecosystem_impact: 20,
  community_influence: 8,
  activity_authenticity: 17,
};

/** Maxima of score versions before v20 (v10 through v19). */
export const LEGACY_SUBSCORE_MAX: Readonly<Record<SubScoreKey, number>> = {
  account_maturity: 10,
  original_project_quality: 18,
  contribution_quality: 27,
  ecosystem_impact: 20,
  community_influence: 8,
  activity_authenticity: 17,
};

/** First score version whose dimensions use {@link SUBSCORE_MAX}. */
export const SUBSCORE_MAX_SINCE_VERSION = 20;

/**
 * Dimension maxima for a stored score's version label ("v19", "v20", ...).
 * Rows that predate v20 keep their own scale (maturity /10, contribution /27);
 * a missing or unparseable label means the current scale.
 */
export function subScoreMaxFor(scoreVersion: string | null | undefined): Record<SubScoreKey, number> {
  const match = typeof scoreVersion === "string" ? /^v(\d+)$/.exec(scoreVersion.trim()) : null;
  if (match && Number(match[1]) < SUBSCORE_MAX_SINCE_VERSION) return { ...LEGACY_SUBSCORE_MAX };
  return { ...SUBSCORE_MAX };
}

/**
 * LEGACY five-tier label (40 / 70 / 80 / 90), still written into every stored
 * `Scoring.tier` and used by the ghfind Review bot buckets. The current rating
 * system is the 30–100 ladder in ./rating.ts — use that for anything new.
 * Kept byte-identical so stored snapshots, caches and score versions are
 * unchanged; retiring it is a separate, versioned scoring change.
 */
export function tierFor(final: number): { tier: Tier; tier_label: string } {
  if (final >= 90) return { tier: "夯", tier_label: "封神 · 殿堂级标杆" };
  if (final >= 80) return { tier: "顶级", tier_label: "顶级开发者 · 一线水准" };
  if (final >= 70) return { tier: "人上人", tier_label: "优质贡献者 · 值得信任" };
  if (final >= 40) return { tier: "NPC", tier_label: "稳步积累 · 继续打磨作品" };
  return { tier: "拉完了", tier_label: "起步阶段 · 多练多攒作品" };
}

/** Ascending tier promotion thresholds, kept in sync with `tierFor`. */
const TIER_THRESHOLDS: { threshold: number; tier: Tier }[] = [
  { threshold: 40, tier: "NPC" },
  { threshold: 70, tier: "人上人" },
  { threshold: 80, tier: "顶级" },
  { threshold: 90, tier: "夯" },
];

/**
 * The next tier a score can be promoted into, and the score line to reach it.
 * Returns null once already in the top tier.
 */
export function nextTier(final: number): { threshold: number; tier: Tier } | null {
  return TIER_THRESHOLDS.find((t) => final < t.threshold) ?? null;
}
