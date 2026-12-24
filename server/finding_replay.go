package server

import (
	"encoding/json"
	"github.com/Autumn-27/orcus/server/perm"
	"net/http"
	"strings"
)

type findingReplayProfileInput struct {
	AuthSteps         []string        `json:"auth_steps"`
	ExtractionRules   json.RawMessage `json:"extraction_rules"`
	VerificationRules json.RawMessage `json:"verification_rules"`
}
type findingReplayRunInput struct {
	SourceTrafficID   string          `json:"source_traffic_id"`
	ReplayTrafficID   string          `json:"replay_traffic_id"`
	Verdict           string          `json:"verdict"`
	VerificationRules json.RawMessage `json:"verification_rules"`
	Note              string          `json:"note"`
}

func replayJSON(raw json.RawMessage, fallback string) string {
	if len(raw) == 0 || !json.Valid(raw) {
		return fallback
	}
	return string(raw)
}

func (s *Server) registerFindingReplay(mux *apiMux) {
	base := "/api/exploration/findings/{id}/replay"
	s.handle(mux, "GET "+base+"/profile", perm.Authenticated, s.getFindingReplayProfile)
	s.handle(mux, "PUT "+base+"/profile", perm.Authenticated, s.putFindingReplayProfile)
	s.handle(mux, "GET "+base+"/runs", perm.Authenticated, s.listFindingReplayRuns)
	s.handle(mux, "POST "+base+"/runs", perm.Authenticated, s.createFindingReplayRun)
}

func (s *Server) replayFindingID(w http.ResponseWriter, r *http.Request) (int64, bool) {
	// Reuse the evidence access guard so inherited findings cannot have a
	// replay profile or run written outside the caller's task context.
	return s.findingTrafficAccess(w, r, true)
}

func (s *Server) getFindingReplayProfile(w http.ResponseWriter, r *http.Request) {
	id, ok := s.replayFindingID(w, r)
	if !ok {
		return
	}
	var auth, extract, verify string
	err := s.m.pg.QueryRowContext(r.Context(), `SELECT auth_steps::text, extraction_rules::text, verification_rules::text FROM finding_replay_profiles WHERE finding_id=$1`, id).Scan(&auth, &extract, &verify)
	if err != nil {
		if strings.Contains(err.Error(), "no rows") {
			writeJSON(w, 200, map[string]any{"finding_id": id, "auth_steps": []string{}, "extraction_rules": []any{}, "verification_rules": map[string]any{}})
			return
		}
		writeErr(w, 500, err.Error())
		return
	}
	var a, e, v any
	_ = json.Unmarshal([]byte(auth), &a)
	_ = json.Unmarshal([]byte(extract), &e)
	_ = json.Unmarshal([]byte(verify), &v)
	writeJSON(w, 200, map[string]any{"finding_id": id, "auth_steps": a, "extraction_rules": e, "verification_rules": v})
}

func (s *Server) putFindingReplayProfile(w http.ResponseWriter, r *http.Request) {
	id, ok := s.replayFindingID(w, r)
	if !ok {
		return
	}
	var in findingReplayProfileInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeErr(w, 400, "invalid replay profile: "+err.Error())
		return
	}
	a, _ := json.Marshal(in.AuthSteps)
	e := replayJSON(in.ExtractionRules, "[]")
	v := replayJSON(in.VerificationRules, "{}")
	_, err := s.m.pg.ExecContext(r.Context(), `INSERT INTO finding_replay_profiles(finding_id,auth_steps,extraction_rules,verification_rules,updated_at) VALUES($1,$2::jsonb,$3::jsonb,$4::jsonb,now()) ON CONFLICT(finding_id) DO UPDATE SET auth_steps=EXCLUDED.auth_steps,extraction_rules=EXCLUDED.extraction_rules,verification_rules=EXCLUDED.verification_rules,updated_at=now()`, id, string(a), e, v)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	s.getFindingReplayProfile(w, r)
}

func (s *Server) listFindingReplayRuns(w http.ResponseWriter, r *http.Request) {
	id, ok := s.replayFindingID(w, r)
	if !ok {
		return
	}
	rows, err := s.m.pg.QueryContext(r.Context(), `SELECT id,source_traffic_id,COALESCE(replay_traffic_id,''),verdict,verification_rules,note,created_at FROM finding_replay_runs WHERE finding_id=$1 ORDER BY id DESC LIMIT 100`, id)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	defer rows.Close()
	out := []map[string]any{}
	for rows.Next() {
		var rid int64
		var src, rep, ver, rules, note string
		var at any
		if err := rows.Scan(&rid, &src, &rep, &ver, &rules, &note, &at); err != nil {
			writeErr(w, 500, err.Error())
			return
		}
		var rr any
		_ = json.Unmarshal([]byte(rules), &rr)
		out = append(out, map[string]any{"id": rid, "source_traffic_id": src, "replay_traffic_id": rep, "verdict": ver, "verification_rules": rr, "note": note, "created_at": at})
	}
	writeJSON(w, 200, out)
}

func (s *Server) createFindingReplayRun(w http.ResponseWriter, r *http.Request) {
	id, ok := s.replayFindingID(w, r)
	if !ok {
		return
	}
	var in findingReplayRunInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeErr(w, 400, "invalid replay run: "+err.Error())
		return
	}
	in.Verdict = strings.ToLower(strings.TrimSpace(in.Verdict))
	if in.SourceTrafficID == "" || (in.Verdict != "success" && in.Verdict != "failure" && in.Verdict != "uncertain") {
		writeErr(w, 400, "source_traffic_id and verdict are required")
		return
	}
	rules := replayJSON(in.VerificationRules, "{}")
	var rid int64
	err := s.m.pg.QueryRowContext(r.Context(), `INSERT INTO finding_replay_runs(finding_id,source_traffic_id,replay_traffic_id,verdict,verification_rules,note) VALUES($1,$2,NULLIF($3,''),$4,$5::jsonb,$6) RETURNING id`, id, in.SourceTrafficID, in.ReplayTrafficID, in.Verdict, rules, in.Note).Scan(&rid)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	writeJSON(w, 201, map[string]any{"id": rid, "finding_id": id, "source_traffic_id": in.SourceTrafficID, "replay_traffic_id": in.ReplayTrafficID, "verdict": in.Verdict, "verification_rules": json.RawMessage(rules), "note": in.Note})
}
