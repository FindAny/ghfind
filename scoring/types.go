package scoring

// Evidence shapes the formula reads. They are also part of the collector wire
// format, so JSON tags must stay identical to src/lib/types.ts.

type PRFileChange struct {
	Path      string  `json:"path"`
	Additions float64 `json:"additions"`
	Deletions float64 `json:"deletions"`
}

type RecentPR struct {
	PresentationShare *float64       `json:"presentation_share,omitempty"`
	FileChanges       []PRFileChange `json:"file_changes,omitempty"`
	Title             *string        `json:"title"`
	Repo              *string        `json:"repo"`
	RepoStars         float64        `json:"repo_stars"`
	Churn             float64        `json:"churn"`
	ChangedFiles      float64        `json:"changed_files"`
	Trivial           bool           `json:"trivial"`
	Files             []string       `json:"files,omitempty"`
}

type ImpactRepo struct {
	Repo    string  `json:"repo"`
	Stars   float64 `json:"stars"`
	Commits float64 `json:"commits"`
	PRs     float64 `json:"prs"`
}

// ReviewRepo is v20 review evidence for one attributed repository.
type ReviewRepo struct {
	Repo        string  `json:"repo"`
	Stars       float64 `json:"stars"`
	ReviewedPRs float64 `json:"reviewed_prs"`
	Landed      float64 `json:"landed"`
	// Own marks the user's own repository (v9 own-repo community facts).
	Own bool `json:"own,omitempty"`
	// OutsideAuthors counts distinct established outside authors of substantive merged PRs (own repos).
	OutsideAuthors *float64 `json:"outside_authors,omitempty"`
	// MergedExternal caps counted reviews at other people's merged PRs, when known.
	MergedExternal *float64 `json:"merged_external,omitempty"`
	// ContentShare is the repo's content/skill/prompt share (0..1).
	ContentShare *float64 `json:"content_share,omitempty"`
}
