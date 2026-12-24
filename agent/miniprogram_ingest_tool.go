package agent

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/url"
	"strings"

	acperm "github.com/Autumn-27/norma/permission"
	actool "github.com/Autumn-27/norma/tool"
	"github.com/Autumn-27/orcus/db"
	"github.com/Autumn-27/orcus/miniprogram"
)

const miniprogramSurfaceMaxBytes = 16 << 20

func miniprogramSurfaceCells(surface *miniprogram.Surface, appAssetID int64) []db.AppFrontierCell {
	const caller = "miniapp:user"
	cells := make([]db.AppFrontierCell, 0, len(surface.Pages)*2+7)
	add := func(surfaceName, vector, risk string, requiresDevice bool) {
		cells = append(cells, db.AppFrontierCell{
			Surface:        surfaceName,
			Vector:         vector,
			RiskArea:       risk,
			Actor:          caller,
			RequiresDevice: requiresDevice,
			AssetID:        appAssetID,
		})
	}
	for _, page := range surface.Pages {
		add("wechat:"+surface.AppID+"/"+page, "page", "miniapp_route_auth", false)
	}
	for _, api := range surface.APIs {
		add("wechat:"+surface.AppID, "api:"+api, "miniapp_api_auth", false)
	}
	add("wechat:"+surface.AppID, "storage", "miniapp_storage", false)
	add("wechat:"+surface.AppID, "privacy", "miniapp_privacy", false)
	add("wechat:"+surface.AppID, "webview", "miniapp_webview", false)
	add("wechat:"+surface.AppID, "update", "miniapp_update", false)
	add("wechat:"+surface.AppID, "static:secrets", "miniapp_secret", false)
	return cells
}

func (t *ToolSet) ingestMiniProgramSurface() actool.CoreTool {
	const name = "ingest_miniprogram_surface"
	return actool.Build(actool.Spec{
		Name: name,
		Description: "Ingest the JSON output of orcus-miniprogram-surface (-app-id wx<16 hex> -o miniapp_surface.json). " +
			"Registers the WeChat Mini Program as an app asset using its supplied AppID. Registers embedded HTTP(S) endpoints only when their hosts are already inside declared domain or IP scope. " +
			"Seeds route, API, storage, privacy, WebView, update and secret-review cells only when the AppID is a declared app-scope root and the task uses the wechat_miniapp coverage profile. The AppID itself never grants network scope. " +
			"The analyzer supports unencrypted wxapkg packages; it does not decrypt packages. The surface document contains hashes and redacted secret previews, not credential values.",
		Schema: obj(map[string]any{
			"path": str("path of the orcus.wechat_miniprogram_surface.v1 JSON file, relative to your working directory"),
		}, "path"),
		Permissions: func(context.Context, json.RawMessage, acperm.Context) acperm.Decision { return acperm.Allowed() },
		Run: func(ctx context.Context, in json.RawMessage, tc *actool.ToolContext) (actool.Result, error) {
			return t.needExploration(name, func(ctx context.Context, in json.RawMessage) (actool.Result, error) {
				return t.runIngestMiniProgramSurface(ctx, in, tc)
			})(ctx, in)
		},
	})
}

func (t *ToolSet) runIngestMiniProgramSurface(ctx context.Context, in json.RawMessage, tc *actool.ToolContext) (actool.Result, error) {
	if t.as == nil {
		return actool.Errorf("ingest_miniprogram_surface is not enabled: AssetStore is not initialized"), nil
	}
	if t.taskID <= 0 {
		return actool.Errorf("ingest_miniprogram_surface requires a task context"), nil
	}
	var input struct {
		Path string `json:"path"`
	}
	if err := json.Unmarshal(in, &input); err != nil || strings.TrimSpace(input.Path) == "" {
		return actool.Errorf("path is required"), nil
	}
	base := ""
	if tc != nil {
		base = tc.WorkingDir
	}
	f, err := openScanOutputInBase(t.workBase, base, input.Path)
	if err != nil {
		return actool.Errorf(err.Error()), nil
	}
	defer f.Close()
	raw, err := io.ReadAll(io.LimitReader(f, miniprogramSurfaceMaxBytes+1))
	if err != nil {
		return actool.Errorf("read: the surface file could not be read"), nil
	}
	if len(raw) > miniprogramSurfaceMaxBytes {
		return actool.Errorf(fmt.Sprintf("the surface file is over the %d byte cap", miniprogramSurfaceMaxBytes)), nil
	}
	var surface miniprogram.Surface
	if err := json.Unmarshal(raw, &surface); err != nil || surface.Schema != miniprogram.SchemaVersion {
		return actool.Errorf(fmt.Sprintf("the file is not an %s document", miniprogram.SchemaVersion)), nil
	}
	appID, err := miniprogram.NormalizeAppID(surface.AppID)
	if err != nil || appID == "" {
		return actool.Errorf("surface document must include a valid WeChat AppID; regenerate it with -app-id"), nil
	}
	packageSHA := strings.ToLower(strings.TrimSpace(surface.Package.SHA256))
	if !androidValidSHA256(packageSHA) {
		return actool.Errorf("surface document must include the package SHA-256 emitted by the analyzer"), nil
	}
	if len(surface.Pages) > db.MaxFrontierCellsPerTask {
		surface.Pages = surface.Pages[:db.MaxFrontierCellsPerTask]
	}
	appAssetID, err := t.as.UpsertApp(db.UpsertAppReq{Name: "WeChat Mini Program " + appID, BundleID: appID, Category: "wechat_miniapp", TaskID: t.taskID})
	if err != nil {
		return actool.Errorf("register Mini Program app asset: " + err.Error()), nil
	}
	var sourceNodeID *int64
	if t.ownerNode > 0 {
		id := t.ownerNode
		sourceNodeID = &id
	}
	_ = t.as.SetTaskAssetSource(t.taskID, appAssetID, "agent", "registered via ingest_miniprogram_surface (wxapkg sha256 "+packageSHA+")", sourceNodeID)
	t.writes.Assets++
	t.anchorOwner(appAssetID)
	if t.notify != nil {
		t.notify()
	}
	declared, err := t.as.AppInDeclaredScope(t.taskID, appID)
	if err != nil {
		return actool.Errorf("app scope check: " + err.Error()), nil
	}
	mode, profile, _, err := t.as.TaskCoverageConfig(t.taskID)
	if err != nil {
		return actool.Errorf("coverage config: " + err.Error()), nil
	}
	cells := miniprogramSurfaceCells(&surface, appAssetID)
	frontierAdded, ledgerAdded, capped := 0, 0, false
	frontierSeeded := false
	if mode == db.TaskModeCoverage && profile == "wechat_miniapp" && declared {
		evidence := "miniapp_surface.json sha256=" + packageSHA
		frontierAdded, ledgerAdded, capped, err = t.as.IngestAppSurfaceCells(t.taskID, appID, cells, evidence, len(surface.Pages) >= db.MaxFrontierCellsPerTask)
		if err != nil {
			return actool.Errorf("seed Mini Program coverage: " + err.Error()), nil
		}
		frontierSeeded = true
	}
	endpointsRegistered, endpointErrors := 0, 0
	for _, endpoint := range surface.Endpoints {
		inScope, scopeErr := t.as.HostInDeclaredScope(t.taskID, endpoint.Host)
		if scopeErr != nil {
			return actool.Errorf("endpoint scope check: " + scopeErr.Error()), nil
		}
		if !inScope {
			continue
		}
		for _, rawURL := range endpoint.URLs {
			u, parseErr := url.Parse(rawURL)
			if parseErr != nil || (u.Scheme != "http" && u.Scheme != "https") || !strings.EqualFold(u.Hostname(), endpoint.Host) || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
				continue
			}
			if _, upsertErr := t.as.UpsertHTTPService(db.UpsertHTTPServiceReq{URL: u.String(), TaskID: t.taskID}); upsertErr == nil {
				endpointsRegistered++
			} else {
				endpointErrors++
			}
		}
	}
	return jsonResult(map[string]any{
		"app_id":                appID,
		"app_asset_id":          appAssetID,
		"pages":                 len(surface.Pages),
		"apis":                  surface.APIs,
		"embedded_endpoints":    endpointsRegistered,
		"endpoint_errors":       endpointErrors,
		"frontier_candidates":   len(cells),
		"frontier_cells_added":  frontierAdded,
		"ledger_entries_added":  ledgerAdded,
		"frontier_seeded":       frontierSeeded,
		"frontier_capped":       capped,
		"app_in_declared_scope": declared,
		"coverage_mode":         mode == db.TaskModeCoverage,
		"coverage_profile":      profile,
	})
}
