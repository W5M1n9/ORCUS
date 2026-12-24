---
name: miniprogram-surface
description: "Static analysis of an unencrypted WeChat Mini Program wxapkg artifact, extraction of routes, wx APIs and embedded endpoints, and ingestion into the ORCUS task coverage frontier."
---

# WeChat Mini Program static surface

Use this workflow when a task has a WeChat Mini Program package and an AppID.
The analyzer reads an unencrypted `.wxapkg` package offline. It does not run
package code, make network requests or decrypt a package.

```sh
orcus-miniprogram-surface -app-id "$WECHAT_APP_ID" -o miniapp_surface.json ./app.wxapkg
jq '{app_id, package, pages, apis, endpoints, secrets, truncated}' miniapp_surface.json
```

The output contains the package SHA-256, page routes from `app.json`, observed
`wx.*` API names, normalized HTTP(S) hosts and URL paths, file hashes, and
redacted credential fingerprints. URL query strings and fragments are omitted
from endpoint records. Secret values are never included.

For coverage tracking, create a coverage task with the **WeChat Mini Program**
profile and declare the AppID as an `app` scope entry. Then ingest the generated
surface:

```text
ingest_miniprogram_surface({"path":"miniapp_surface.json"})
```

The AppID matches only an app scope root. It does not grant network scope.
Embedded endpoints are registered only when their hosts already match a
declared domain or IP scope. The tool creates route, API, storage, privacy,
WebView, update and secret-review frontier cells for a declared AppID.

This workflow is static-only. It does not start WeChat, drive WeChat DevTools,
attach to a Mini Program process, or create a runtime device session. Embedded
endpoints can still be reviewed as static surface and replayed through the
normal task HTTP tools when they are already in scope. Reqable HAR files may be
imported as separately captured evidence, but they do not turn this coverage
profile into a live Mini Program runtime assessment.

The current package reader accepts the unencrypted `0xbeed` wxapkg format and
rejects encrypted packages. Provide a package that is already available in the
task workspace. Do not place downloaded artifacts outside the project or task
workspace.
