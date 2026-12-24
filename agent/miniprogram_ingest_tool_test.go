package agent

import (
	"slices"
	"strings"
	"testing"

	"github.com/Autumn-27/orcus/miniprogram"
)

func TestMiniProgramSurfaceCells(t *testing.T) {
	appID := "wx" + strings.Repeat("0", 16)
	surface := &miniprogram.Surface{
		AppID:   appID,
		Pages:   []string{"pages/home/index", "pages/profile/index"},
		APIs:    []string{"request", "login"},
		Secrets: []miniprogram.Secret{{Kind: "embedded_credential", ValueSHA256: "fingerprint"}},
	}
	cells := miniprogramSurfaceCells(surface, 42)
	if len(cells) != 9 {
		t.Fatalf("got %d cells, want 9: %#v", len(cells), cells)
	}
	if cells[0].Surface != "wechat:"+appID+"/pages/home/index" || cells[0].RiskArea != "miniapp_route_auth" || cells[0].RequiresDevice || cells[0].AssetID != 42 {
		t.Fatalf("first page cell = %#v", cells[0])
	}
	if cells[len(cells)-1].RiskArea != "miniapp_secret" || cells[len(cells)-1].RequiresDevice {
		t.Fatalf("secret review cell = %#v", cells[len(cells)-1])
	}
	for _, cell := range cells {
		if cell.RequiresDevice {
			t.Fatalf("Mini Program cell unexpectedly requires a device: %#v", cell)
		}
	}
	riskAreas := make([]string, 0, len(cells))
	for _, cell := range cells {
		riskAreas = append(riskAreas, cell.RiskArea)
	}
	if !slices.Contains(riskAreas, "miniapp_api_auth") || !slices.Contains(riskAreas, "miniapp_privacy") {
		t.Fatalf("cells miss app review risks: %v", riskAreas)
	}
}
