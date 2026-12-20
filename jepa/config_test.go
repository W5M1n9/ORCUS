package jepa

import (
	"testing"
	"time"
)

func setEnv(t *testing.T, kv map[string]string) {
	t.Helper()
	for _, name := range []string{
		"ORCUS_JEPA_MODE", "ORCUS_JEPA_URL", "ORCUS_JEPA_TOKEN", "ORCUS_JEPA_RECORD",
		"ORCUS_JEPA_TIMEOUT", "ORCUS_JEPA_TAU_SURPRISE", "ORCUS_JEPA_TAU_UNCERTAIN",
	} {
		t.Setenv(name, kv[name])
	}
}

func TestFromEnvDefaultsToOff(t *testing.T) {
	setEnv(t, nil)
	c, err := FromEnv()
	want := Config{Mode: ModeOff, Timeout: 25 * time.Millisecond, TauSurprise: 1, TauUncertain: 0.5}
	if err != nil || c != want || c.Enabled() {
		t.Fatalf("FromEnv() = %+v, %v", c, err)
	}
}

func TestFromEnvReadsEveryVariable(t *testing.T) {
	setEnv(t, map[string]string{
		"ORCUS_JEPA_MODE": " Active ", "ORCUS_JEPA_URL": "http://jepa:8790", "ORCUS_JEPA_TOKEN": testToken,
		"ORCUS_JEPA_RECORD": "true", "ORCUS_JEPA_TIMEOUT": "40ms",
		"ORCUS_JEPA_TAU_SURPRISE": "1.5", "ORCUS_JEPA_TAU_UNCERTAIN": "0.25",
	})
	c, err := FromEnv()
	want := Config{
		Mode: ModeActive, URL: "http://jepa:8790", Token: testToken, Record: true,
		Timeout: 40 * time.Millisecond, TauSurprise: 1.5, TauUncertain: 0.25,
	}
	if err != nil || c != want || !c.Enabled() {
		t.Fatalf("FromEnv() = %+v, %v", c, err)
	}
	// Recording alone is enough to start the engine, without any service.
	setEnv(t, map[string]string{"ORCUS_JEPA_RECORD": "1"})
	if c, err := FromEnv(); err != nil || c.Mode != ModeOff || !c.Record || !c.Enabled() {
		t.Fatalf("recording alone: %+v, %v", c, err)
	}
}

func TestFromEnvRefusesWhatItCannotRead(t *testing.T) {
	for name, env := range map[string]map[string]string{
		"unknown mode":           {"ORCUS_JEPA_MODE": "on"},
		"shadow without address": {"ORCUS_JEPA_MODE": "shadow", "ORCUS_JEPA_TOKEN": testToken},
		"active without token":   {"ORCUS_JEPA_MODE": "active", "ORCUS_JEPA_URL": "http://jepa:8790"},
		"address with a path":    {"ORCUS_JEPA_MODE": "shadow", "ORCUS_JEPA_URL": "http://jepa:8790/v1", "ORCUS_JEPA_TOKEN": testToken},
		"command as the token":   {"ORCUS_JEPA_MODE": "shadow", "ORCUS_JEPA_URL": "http://jepa:8790", "ORCUS_JEPA_TOKEN": "$(openssl rand -hex 32)"},
		"variable as the token":  {"ORCUS_JEPA_TOKEN": "${ORCUS_JEPA_TOKEN_FROM_A_VAULT}"},
		"record":                 {"ORCUS_JEPA_RECORD": "sometimes"},
		"timeout":                {"ORCUS_JEPA_TIMEOUT": "fast"},
		"timeout too long":       {"ORCUS_JEPA_TIMEOUT": "5s"},
		"timeout too short":      {"ORCUS_JEPA_TIMEOUT": "10us"},
		"threshold":              {"ORCUS_JEPA_TAU_SURPRISE": "high"},
		"negative threshold":     {"ORCUS_JEPA_TAU_UNCERTAIN": "-1"},
		"zero threshold":         {"ORCUS_JEPA_TAU_SURPRISE": "0"},
	} {
		setEnv(t, env)
		if c, err := FromEnv(); err == nil {
			t.Errorf("%s: accepted as %+v", name, c)
		}
	}
}
