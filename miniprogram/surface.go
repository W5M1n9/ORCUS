// Package miniprogram extracts a deterministic static view from an unpacked
// WeChat Mini Program package (.wxapkg). It reads package metadata and source
// files without executing package code or making network requests.
package miniprogram

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/url"
	"os"
	"path"
	"regexp"
	"sort"
	"strings"
)

const SchemaVersion = "orcus.wechat_miniprogram_surface.v1"

const (
	maxPackageBytes = 128 << 20
	maxPackageFiles = 50000
	maxFileBytes    = 64 << 20
	maxScanBytes    = 64 << 20
	maxPages        = 5000
	maxEndpoints    = 10000
)

var urlPattern = regexp.MustCompile(`(?i)https?://[A-Za-z0-9._~:/?#\[\]@!$&()*+,;=%-]+`)
var apiPattern = regexp.MustCompile(`\bwx\.([A-Za-z_$][A-Za-z0-9_$]*)\s*\(`)
var secretPattern = regexp.MustCompile(`(?i)(?:api[_-]?key|access[_-]?token|secret|password)\s*["']?\s*[:=]\s*["']([^"']{8,})["']`)

type PackageInfo struct {
	Path   string `json:"path,omitempty"`
	SHA256 string `json:"sha256"`
	Size   int64  `json:"size"`
}

type FileInfo struct {
	Path   string `json:"path"`
	Size   int64  `json:"size"`
	SHA256 string `json:"sha256"`
}

type Endpoint struct {
	Host    string   `json:"host"`
	URLs    []string `json:"urls"`
	Sources []string `json:"sources"`
}

type Secret struct {
	Kind        string `json:"kind"`
	Preview     string `json:"preview"`
	ValueSHA256 string `json:"value_sha256"`
	Source      string `json:"source"`
}

type Surface struct {
	Schema    string      `json:"schema"`
	AppID     string      `json:"app_id,omitempty"`
	Package   PackageInfo `json:"package"`
	Pages     []string    `json:"pages"`
	APIs      []string    `json:"apis"`
	Endpoints []Endpoint  `json:"endpoints"`
	Secrets   []Secret    `json:"secrets"`
	Files     []FileInfo  `json:"files"`
	Truncated []string    `json:"truncated,omitempty"`
}

type packageEntry struct {
	name   string
	offset uint64
	size   uint64
}

// Parse reads an unencrypted WeChat Mini Program .wxapkg file and extracts a
// deterministic surface. Encrypted packages are rejected with an explicit
// error because they require an app-specific key that is not part of the file.
func Parse(packagePath string) (*Surface, error) {
	return ParseWithAppID(packagePath, "")
}

// ParseWithAppID reads an unencrypted package and attaches its WeChat AppID,
// which is supplied by the operator because it is not stored in wxapkg files.
func ParseWithAppID(packagePath, appID string) (*Surface, error) {
	appID, err := NormalizeAppID(appID)
	if err != nil {
		return nil, err
	}
	info, err := os.Stat(packagePath)
	if err != nil {
		return nil, fmt.Errorf("stat wxapkg: %w", err)
	}
	if !info.Mode().IsRegular() {
		return nil, fmt.Errorf("wxapkg must be a regular file")
	}
	if info.Size() < 18 || info.Size() > maxPackageBytes {
		return nil, fmt.Errorf("wxapkg size %d is outside supported range", info.Size())
	}
	raw, err := os.ReadFile(packagePath)
	if err != nil {
		return nil, fmt.Errorf("read wxapkg: %w", err)
	}
	if raw[0] != 0xbe || raw[1] != 0xed {
		return nil, fmt.Errorf("unsupported wxapkg header: expected 0xbeed unencrypted package")
	}
	indexLength := uint64(readU32(raw[6:10]))
	bodyLength := uint64(readU32(raw[10:14]))
	fileCount := uint64(readU32(raw[14:18]))
	if fileCount == 0 || fileCount > maxPackageFiles {
		return nil, fmt.Errorf("wxapkg file count %d is outside supported range", fileCount)
	}
	indexEnd := uint64(14) + indexLength
	if indexEnd < 18 || indexEnd > uint64(len(raw)) {
		return nil, fmt.Errorf("wxapkg index length exceeds package bounds")
	}
	entries, err := readIndex(raw[18:indexEnd], fileCount)
	if err != nil {
		return nil, err
	}
	bodyStart := indexEnd
	if bodyLength > uint64(len(raw))-bodyStart {
		return nil, fmt.Errorf("wxapkg body length exceeds package bounds")
	}
	files := make(map[string][]byte, len(entries))
	for _, entry := range entries {
		if entry.size > maxFileBytes || entry.offset > bodyLength || entry.size > bodyLength-entry.offset {
			return nil, fmt.Errorf("wxapkg entry %q exceeds package bounds", entry.name)
		}
		files[entry.name] = raw[bodyStart+entry.offset : bodyStart+entry.offset+entry.size]
	}
	surface, err := makeSurface(packagePath, raw, files)
	if err != nil {
		return nil, err
	}
	surface.AppID = appID
	return surface, nil
}

// NormalizeAppID accepts the 18-character wx + hexadecimal WeChat AppID.
func NormalizeAppID(raw string) (string, error) {
	id := strings.ToLower(strings.TrimSpace(raw))
	if id == "" {
		return "", nil
	}
	if id == "touristappid" {
		return id, nil
	}
	if len(id) != 18 || !strings.HasPrefix(id, "wx") {
		return "", fmt.Errorf("invalid WeChat AppID %q", raw)
	}
	for i := 2; i < len(id); i++ {
		if !((id[i] >= '0' && id[i] <= '9') || (id[i] >= 'a' && id[i] <= 'f')) {
			return "", fmt.Errorf("invalid WeChat AppID %q", raw)
		}
	}
	return id, nil
}

func readIndex(index []byte, count uint64) ([]packageEntry, error) {
	entries := make([]packageEntry, 0, count)
	seen := make(map[string]struct{}, count)
	for i := uint64(0); i < count; i++ {
		if len(index) < 4 {
			return nil, fmt.Errorf("wxapkg index ended before entry %d", i)
		}
		nameLength := uint64(readU32(index[:4]))
		index = index[4:]
		if nameLength == 0 || nameLength > 4096 || uint64(len(index)) < nameLength+8 {
			return nil, fmt.Errorf("wxapkg entry %d has invalid name length", i)
		}
		name := string(index[:nameLength])
		index = index[nameLength:]
		normalizedName, ok := normalizeEntryName(name)
		if !ok {
			return nil, fmt.Errorf("wxapkg entry %d has unsafe path", i)
		}
		if _, exists := seen[normalizedName]; exists {
			return nil, fmt.Errorf("wxapkg contains duplicate entry %q", normalizedName)
		}
		seen[normalizedName] = struct{}{}
		entries = append(entries, packageEntry{name: normalizedName, offset: uint64(readU32(index[:4])), size: uint64(readU32(index[4:8]))})
		index = index[8:]
	}
	if len(index) != 0 {
		return nil, fmt.Errorf("wxapkg index contains trailing bytes")
	}
	return entries, nil
}

func readU32(raw []byte) uint32 {
	return uint32(raw[0])<<24 | uint32(raw[1])<<16 | uint32(raw[2])<<8 | uint32(raw[3])
}

func normalizeEntryName(name string) (string, bool) {
	name = strings.TrimLeft(strings.ReplaceAll(name, "\\", "/"), "/")
	clean := path.Clean(name)
	if name == "" || clean == "." || clean == ".." || strings.HasPrefix(clean, "../") {
		return "", false
	}
	return clean, true
}

func makeSurface(packagePath string, raw []byte, files map[string][]byte) (*Surface, error) {
	hash := sha256.Sum256(raw)
	surface := &Surface{Schema: SchemaVersion, Package: PackageInfo{Path: packagePath, SHA256: hex.EncodeToString(hash[:]), Size: int64(len(raw))}, Pages: []string{}, APIs: []string{}, Endpoints: []Endpoint{}, Secrets: []Secret{}, Files: []FileInfo{}}
	names := make([]string, 0, len(files))
	for name := range files {
		names = append(names, name)
	}
	sort.Strings(names)
	endpointSources := make(map[string]map[string]struct{})
	endpointURLs := make(map[string]map[string]struct{})
	apiSet := make(map[string]struct{})
	pageSet := make(map[string]struct{})
	var scanned int
	for _, name := range names {
		body := files[name]
		fileHash := sha256.Sum256(body)
		surface.Files = append(surface.Files, FileInfo{Path: name, Size: int64(len(body)), SHA256: hex.EncodeToString(fileHash[:])})
		if name == "app.json" || name == "app-config.json" {
			var config struct {
				Pages       []string `json:"pages"`
				Subpackages []struct {
					Root  string   `json:"root"`
					Pages []string `json:"pages"`
				} `json:"subPackages"`
				SubPackages []struct {
					Root  string   `json:"root"`
					Pages []string `json:"pages"`
				} `json:"subpackages"`
			}
			if json.Unmarshal(body, &config) == nil {
				for _, page := range config.Pages {
					if !addPage(pageSet, page) {
						markTruncated(surface, "pages")
					}
				}
				for _, group := range append(config.Subpackages, config.SubPackages...) {
					for _, page := range group.Pages {
						if !addPage(pageSet, path.Join(group.Root, page)) {
							markTruncated(surface, "pages")
						}
					}
				}
			}
		}
		if scanned >= maxScanBytes {
			markTruncated(surface, "source_scan")
			continue
		}
		textBytes := body
		if len(textBytes) > maxScanBytes-scanned {
			textBytes = textBytes[:maxScanBytes-scanned]
			markTruncated(surface, "source_scan")
		}
		if bytes.IndexByte(textBytes, 0) >= 0 {
			continue
		}
		scanned += len(textBytes)
		text := string(textBytes)
		for _, match := range apiPattern.FindAllStringSubmatch(text, -1) {
			if len(match) > 1 {
				apiSet[match[1]] = struct{}{}
			}
		}
		for _, rawURL := range urlPattern.FindAllString(text, -1) {
			u, err := url.Parse(strings.TrimRight(rawURL, ".,;)]}\"'"))
			if err != nil || u.Hostname() == "" {
				continue
			}
			host := strings.ToLower(strings.TrimSuffix(u.Hostname(), "."))
			if endpointSources[host] == nil {
				endpointSources[host] = make(map[string]struct{})
				endpointURLs[host] = make(map[string]struct{})
			}
			endpointSources[host][name] = struct{}{}
			port := u.Port()
			if (u.Scheme == "http" && port == "80") || (u.Scheme == "https" && port == "443") {
				port = ""
			}
			hostPort := host
			if strings.Contains(host, ":") {
				hostPort = "[" + host + "]"
			}
			if port != "" {
				hostPort = net.JoinHostPort(u.Hostname(), port)
			}
			cleanPath := u.EscapedPath()
			if cleanPath == "" {
				cleanPath = "/"
			}
			endpointURLs[host][strings.ToLower(u.Scheme)+"://"+hostPort+cleanPath] = struct{}{}
		}
		for _, match := range secretPattern.FindAllStringSubmatch(text, -1) {
			if len(match) < 2 {
				continue
			}
			secretHash := sha256.Sum256([]byte(match[1]))
			surface.Secrets = append(surface.Secrets, Secret{Kind: "embedded_credential", Preview: "[redacted]", ValueSHA256: hex.EncodeToString(secretHash[:]), Source: name})
		}
	}
	for page := range pageSet {
		surface.Pages = append(surface.Pages, page)
	}
	for api := range apiSet {
		surface.APIs = append(surface.APIs, api)
	}
	sort.Strings(surface.Pages)
	sort.Strings(surface.APIs)
	hosts := make([]string, 0, len(endpointSources))
	for host := range endpointSources {
		hosts = append(hosts, host)
	}
	sort.Strings(hosts)
	if len(hosts) > maxEndpoints {
		hosts = hosts[:maxEndpoints]
		markTruncated(surface, "endpoints")
	}
	for _, host := range hosts {
		endpoint := Endpoint{Host: host}
		for value := range endpointURLs[host] {
			endpoint.URLs = append(endpoint.URLs, value)
		}
		for source := range endpointSources[host] {
			endpoint.Sources = append(endpoint.Sources, source)
		}
		sort.Strings(endpoint.URLs)
		sort.Strings(endpoint.Sources)
		surface.Endpoints = append(surface.Endpoints, endpoint)
	}
	sort.Slice(surface.Secrets, func(i, j int) bool {
		if surface.Secrets[i].Source != surface.Secrets[j].Source {
			return surface.Secrets[i].Source < surface.Secrets[j].Source
		}
		return surface.Secrets[i].ValueSHA256 < surface.Secrets[j].ValueSHA256
	})
	return surface, nil
}

func addPage(pages map[string]struct{}, page string) bool {
	page = strings.Trim(strings.TrimSpace(page), "/")
	if page == "" {
		return true
	}
	if _, exists := pages[page]; exists {
		return true
	}
	if len(pages) >= maxPages {
		return false
	}
	pages[page] = struct{}{}
	return true
}

func markTruncated(surface *Surface, reason string) {
	for _, existing := range surface.Truncated {
		if existing == reason {
			return
		}
	}
	surface.Truncated = append(surface.Truncated, reason)
}

// WriteJSON writes a compact JSON surface to w.
func WriteJSON(w io.Writer, surface *Surface, pretty bool) error {
	encoder := json.NewEncoder(w)
	if pretty {
		encoder.SetIndent("", "  ")
	}
	return encoder.Encode(surface)
}
