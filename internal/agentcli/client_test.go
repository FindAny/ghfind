package agentcli

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestClientScanCallsWebsiteAPI(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/scan" {
			t.Fatalf("unexpected path %s", r.URL.Path)
		}
		if r.Header.Get("Authorization") != "Bearer secret" {
			t.Fatalf("missing bearer auth")
		}
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Fatal(err)
		}
		if body["username"] != "DemoDev" || body["turnstileToken"] != "turnstile" {
			t.Fatalf("unexpected request body: %#v", body)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"metrics":{"username":"DemoDev"},"scoring":{"final_score":68}}`))
	}))
	defer server.Close()

	client := Client{Host: server.URL, APIKey: "secret", TurnstileToken: "turnstile", HTTP: server.Client()}
	scan, err := client.Scan(context.Background(), "DemoDev")
	if err != nil {
		t.Fatal(err)
	}
	if scan["metrics"].(map[string]any)["username"] != "DemoDev" {
		t.Fatalf("unexpected scan response: %#v", scan)
	}
}

func TestClientScanPollsAcceptedJob(t *testing.T) {
	const jobPath = "/api/scan/jobs/job_aaaaaaaaaaaaaaaa"
	polls := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodPost && r.URL.Path == "/api/scan":
			w.Header().Set("Location", jobPath)
			w.WriteHeader(http.StatusAccepted)
			_, _ = w.Write([]byte(`{"id":"job_aaaaaaaaaaaaaaaa","state":"queued"}`))
		case r.Method == http.MethodGet && r.URL.Path == jobPath:
			if r.Header.Get("Authorization") != "" {
				t.Error("the public status request sent authorization")
			}
			polls++
			if polls == 1 {
				w.Header().Set("Retry-After", "1")
				w.WriteHeader(http.StatusAccepted)
				_, _ = w.Write([]byte(`{"status":{"state":"running"}}`))
				return
			}
			_, _ = w.Write([]byte(`{"status":{"state":"completed"},"result":{"metrics":{"username":"DemoDev"},"scoring":{"final_score":68}}}`))
		default:
			t.Errorf("unexpected request: %s %s", r.Method, r.URL)
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	client := Client{Host: server.URL, APIKey: "secret", HTTP: server.Client()}
	scan, err := client.Scan(context.Background(), "DemoDev")
	if err != nil {
		t.Fatal(err)
	}
	scoring, ok := scan["scoring"].(map[string]any)
	if !ok || scoring["final_score"] != 68.0 {
		t.Fatalf("expected a completed scan, got %#v", scan)
	}
}

func TestClientScanJobErrors(t *testing.T) {
	tests := []struct {
		name       string
		location   string
		status     int
		body       string
		wantStatus int
		wantCode   string
	}{
		{"missing location", "", 0, "", http.StatusAccepted, "scan_status_missing"},
		{"failed job", "/job", http.StatusOK, `{"status":{"state":"failed","error":"github_unavailable"}}`, http.StatusOK, "github_unavailable"},
		{"expired job", "/job", http.StatusNotFound, `{"error":"scan_job_not_found"}`, http.StatusNotFound, "scan_job_not_found"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method == http.MethodPost {
					w.Header().Set("Location", tt.location)
					w.WriteHeader(http.StatusAccepted)
					_, _ = w.Write([]byte(`{"state":"queued"}`))
					return
				}
				w.WriteHeader(tt.status)
				_, _ = w.Write([]byte(tt.body))
			}))
			defer server.Close()

			client := Client{Host: server.URL, HTTP: server.Client()}
			_, err := client.Scan(context.Background(), "DemoDev")
			var apiErr APIError
			if !errors.As(err, &apiErr) || apiErr.Status != tt.wantStatus || apiErr.Code != tt.wantCode {
				t.Fatalf("expected HTTP %d with code %q, got %#v", tt.wantStatus, tt.wantCode, err)
			}
		})
	}
}

func TestClientScanJobHonorsContextDeadline(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPost {
			w.Header().Set("Location", "/job")
		}
		w.WriteHeader(http.StatusAccepted)
	}))
	defer server.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()
	client := Client{Host: server.URL, HTTP: server.Client()}
	if _, err := client.Scan(ctx, "DemoDev"); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("expected caller deadline, got %v", err)
	}
}

func TestClientRoastParsesMetaFrames(t *testing.T) {
	meta := map[string]any{"final_score": 71.0, "tier": "人上人"}
	metaBytes, _ := json.Marshal(meta)
	encoded := base64.StdEncoding.EncodeToString(metaBytes)

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/roast" {
			t.Fatalf("unexpected path %s", r.URL.Path)
		}
		w.Header().Set(roastMetaHeader, encoded)
		_, _ = w.Write([]byte("\x1fTCalibrating\n\x1fM" + encoded + "\n## Demo\nReport\n"))
	}))
	defer server.Close()

	client := Client{Host: server.URL, HTTP: server.Client()}
	result, err := client.Roast(context.Background(), map[string]any{"metrics": map[string]any{"username": "DemoDev"}}, "zh", nil)
	if err != nil {
		t.Fatal(err)
	}
	if result.Report != "## Demo\nReport" {
		t.Fatalf("unexpected report: %q", result.Report)
	}
	if len(result.Progress) != 1 || result.Progress[0] != "Calibrating" {
		t.Fatalf("unexpected progress: %#v", result.Progress)
	}
	if result.Meta["tier"] != "人上人" {
		t.Fatalf("unexpected meta: %#v", result.Meta)
	}
}

func TestClientDiscoveryGETs(t *testing.T) {
	var paths []string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		paths = append(paths, r.URL.RequestURI())
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"ok":true}`))
	}))
	defer server.Close()

	client := Client{Host: server.URL, HTTP: server.Client()}
	if _, err := client.Stats(context.Background()); err != nil {
		t.Fatal(err)
	}
	if _, err := client.Leaderboard(context.Background(), "score", "7d"); err != nil {
		t.Fatal(err)
	}
	if _, err := client.Developers(context.Background(), "language", "Go"); err != nil {
		t.Fatal(err)
	}

	want := []string{
		"/api/stats",
		"/api/leaderboard?view=score&window=7d",
		"/api/developers?type=language&value=Go",
	}
	for i := range want {
		if paths[i] != want[i] {
			t.Fatalf("path %d: want %q, got %q", i, want[i], paths[i])
		}
	}
}
