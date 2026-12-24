package scoring

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"testing"
)

func TestReviewCreditFixturesMatchTypeScript(t *testing.T) {
	_, thisFile, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("locate Go test file")
	}
	contents, err := os.ReadFile(filepath.Join(filepath.Dir(thisFile), "fixtures", "review-credit-fixtures.json"))
	if err != nil {
		t.Fatalf("read review-credit fixtures: %v", err)
	}
	fixtures := map[string]scoreFixture{}
	if err := json.Unmarshal(contents, &fixtures); err != nil {
		t.Fatalf("decode review-credit fixtures: %v", err)
	}
	if len(fixtures) < 5 {
		t.Fatalf("expected review-credit fixtures, got %d", len(fixtures))
	}
	for name, fixture := range fixtures {
		t.Run(name, func(t *testing.T) {
			got := Score(fixture.Input)
			if !reflect.DeepEqual(got.SubScores, fixture.Expected.SubScores) || got.BaseScore != fixture.Expected.BaseScore || got.FinalScore != fixture.Expected.FinalScore {
				gotJSON, _ := json.MarshalIndent(got.SubScores, "", "  ")
				wantJSON, _ := json.MarshalIndent(fixture.Expected.SubScores, "", "  ")
				t.Fatalf("review-credit mismatch (final %v want %v)\n got: %s\nwant: %s", got.FinalScore, fixture.Expected.FinalScore, gotJSON, wantJSON)
			}
		})
	}
}

func TestReviewCreditMissingEvidenceIsNeutral(t *testing.T) {
	m := neutralRiskMetrics()
	m.MergedPRCount = 300
	if contributionCeilingV20(m) != contributionEvidenceCeiling(m) || reviewContributionPoints(m) != 0 {
		t.Fatal("missing review evidence must keep the v19 ceiling and add nothing")
	}
	m.ReviewRepos = []ReviewRepo{{Repo: "fixture/r", Stars: 200000, ReviewedPRs: 3000, Landed: 0}}
	if reviewStewardship(m) != 0 {
		t.Fatal("reviews without landed code in the repo must not count")
	}
}

func TestFollowRatioReliefNeverLowersV19(t *testing.T) {
	for _, c := range [][2]float64{{0, 0}, {5, 0}, {50, 10}, {10, 50}, {300, 9000}, {5000, 100}, {852, 2483}} {
		v19 := followRatioPoints(c[0], c[1])
		if max(v19, followRatioRelief(c[0], c[1], 60)) < v19 {
			t.Fatalf("relief lowered ratio points for %v", c)
		}
	}
	if followRatioRelief(90, 3000, 60) > 0.01 {
		t.Fatal("few-follower farmer must not earn relief")
	}
}

func TestV20MaturityAndContributionTransfer(t *testing.T) {
	if AccountMaturity(7, 5) != 5 || AccountMaturity(30, 30) != 5 || AccountMaturity(0, 0) != 0 || AccountMaturity(-3, -1) != 0 {
		t.Fatal("maturity must run 0..5, full at 7 years and 5 active years")
	}
	if ContributionTransfer(0) != 0 || ContributionTransfer(20) != 25 || ContributionTransfer(27) != 32 {
		t.Fatal("transfer must map 0, 20 and 27 onto 0, 25 and 32")
	}
	m := neutralRiskMetrics()
	m.MergedPRCount = 300
	m.ReviewRepos = []ReviewRepo{{Repo: "fixture/r", Stars: 200000, ReviewedPRs: 3000, Landed: 500}}
	if reviewContributionPoints(m) <= 4 {
		t.Fatal("the raw review term is uncapped past the 1000-review reference")
	}
	m.PRFloodSuspect = true
	if reviewContributionPoints(m) != 0 {
		t.Fatal("possible PR flooders earn no review credit")
	}
}
