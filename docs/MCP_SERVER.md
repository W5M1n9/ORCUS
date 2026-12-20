# ORCUS MCP Stdio Server (`orcus-mcp-server`)

`cmd/orcus-mcp-server` exposes a running ORCUS instance over the Model Context Protocol (MCP) JSON-RPC 2.0 stdio transport so external MCP clients and IDEs can inspect tasks, coverage, findings, egress posture, and reports, or start tasks and finding retests via ORCUS's authenticated HTTP API.

## Build

```bash
go build -trimpath -o orcus-mcp-server ./cmd/orcus-mcp-server
```

## Configuration

| Environment variable | Required | Description |
| --- | --- | --- |
| `ORCUS_URL` | Yes | Base `http://` or `https://` URL of the ORCUS server (for example `http://127.0.0.1:8787`). Credentials embedded in the URL are rejected. |
| `ORCUS_TOKEN` | Recommended | Operator Bearer JWT sent in `Authorization: Bearer <token>`. Never logged or echoed in errors. |

## Security Boundaries

- **No approval bypass**: target-gate and command-intercept approvals remain human-only in the ORCUS Web UI and are intentionally not exposed as MCP tools.
- **No redirect following**: HTTP redirects are refused so Bearer tokens cannot leak to another origin.
- **Strict ID validation**: `task_id` and `finding_id` must be positive integers before constructing API paths.
- **Bounded payloads**: JSON-RPC input lines are capped at 1 MiB and HTTP responses at 512 KiB.

## Available Tools

- Read-only: `orcus_health`, `orcus_list_tasks`, `orcus_get_task`, `orcus_list_findings`, `orcus_get_task_coverage`, `orcus_get_task_frontier`, `orcus_get_task_egress`, `orcus_get_task_report`
- Operator actions: `orcus_create_task`, `orcus_start_finding_retest`
