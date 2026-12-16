import { describe, expect, it } from "vitest";
import { accountMaturity, roundHalfEven, score } from "../src/score";
import type { RawMetrics } from "../src/types";
import fixtures from "../fixtures/newcomer-score-fixtures.json";

const base = fixtures.metrics as RawMetrics;

describe("v10 scoring has no newcomer maturity bonus", () => {
  it("sets account maturity from age and span only", () => {
    // v20: 3 x min(age / 7, 1) + 2 x min(active years / 5, 1), max 5.
    const agePts = Math.min(base.account_age_years / 7, 1) * 3;
    const spanPts = Math.min(base.contribution_years_active / 5, 1) * 2;
    expect(score(base).sub_scores.account_maturity).toBe(roundHalfEven(agePts + spanPts, 1));
    expect(accountMaturity(base.account_age_years, base.contribution_years_active)).toBeCloseTo(agePts + spanPts, 12);
  });

  it("does not change other dimensions when created_at is missing", () => {
    const withDate = score(base);
    const withoutDate = score({ ...base, created_at: null });
    expect(withDate.sub_scores).toEqual(withoutDate.sub_scores);
    expect(withDate.final_score).toBe(withoutDate.final_score);
    expect(withDate.total_penalty).toBe(withoutDate.total_penalty);
  });
});
