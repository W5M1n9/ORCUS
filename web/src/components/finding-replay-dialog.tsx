"use client";

import * as React from "react";

import { Loader2Icon, PlusIcon, SendIcon, XIcon } from "lucide-react";
import { toast } from "sonner";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { t } from "@/i18n";
import { api } from "@/lib/api";
import { parseRawRequest, splitReplayHeaders } from "@/lib/replay";
import { applyAuthRefresh } from "@/lib/replay-auth";
import { HttpExchangeWorkbench } from "@/components/http-exchange-workbench";
import type {
  FindingTrafficBinding,
  TrafficEvidenceRef,
  TrafficExchange,
  TrafficReplayHeader,
  TrafficReplayResult,
} from "@/lib/types";

export function FindingReplayDialog({
  findingId,
  binding,
  taskId,
  contextTask,
  onClose,
  onRecorded,
}: {
  findingId: string;
  binding: FindingTrafficBinding | null;
  taskId?: string;
  contextTask?: string;
  onClose: () => void;
  onRecorded: () => void;
}) {
  const [method, setMethod] = React.useState("");
  const [url, setUrl] = React.useState("");
  const [headers, setHeaders] = React.useState<TrafficReplayHeader[]>([]);
  const [body, setBody] = React.useState("");
  const [binaryBody, setBinaryBody] = React.useState(false);
  const [requestReady, setRequestReady] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [sending, setSending] = React.useState(false);
  const [error, setError] = React.useState("");
  const [result, setResult] = React.useState<TrafficReplayResult | null>(null);
  const [authResults, setAuthResults] = React.useState<TrafficReplayResult[]>([]);
  const [authStepFailed, setAuthStepFailed] = React.useState(false);
  const [responseAuthRejected, setResponseAuthRejected] = React.useState(false);
  const [captured, setCaptured] = React.useState<TrafficExchange[]>([]);
  const [loadingAuthTraffic, setLoadingAuthTraffic] = React.useState(false);
  const [selectedAuth, setSelectedAuth] = React.useState("");
  const [authSteps, setAuthSteps] = React.useState<string[]>([]);
  const [savingRole, setSavingRole] = React.useState(false);
  const [tokenExtractionRegex, setTokenExtractionRegex] = React.useState("");
  const [successPhrase, setSuccessPhrase] = React.useState("");
  const [failurePhrase, setFailurePhrase] = React.useState("");
  const [verificationOutcome, setVerificationOutcome] = React.useState<"success" | "failure" | "uncertain" | null>(null);
  const authStorageKey = binding ? `orcus:replay-auth:${findingId}:${binding.id}` : "";

  React.useEffect(() => {
    if (!binding) return;
    let active = true;
    setLoading(true);
    setRequestReady(false);
    setError("");
    setResult(null);
    setAuthResults([]);
    setAuthStepFailed(false);
    api
      .findingTrafficDetail(findingId, binding.id, contextTask)
      .then(async (detail) => {
        let requestBody = detail.request.content;
        if (detail.request.binary) {
          requestBody = await api.findingTrafficBodyBase64(findingId, binding.id, "request", contextTask);
        } else {
          let offset = detail.request.next_offset;
          let truncated = detail.request.truncated;
          while (truncated) {
            const next = await api.findingTrafficBody(findingId, binding.id, "request", offset, contextTask);
            requestBody += next.content;
            offset = next.next_offset;
            truncated = next.truncated;
          }
        }
        if (!active) return;
        const raw = `${(detail.binding.snapshot.req_head ?? "").trimEnd()}\n\n${requestBody}`;
        const parsed = parseRawRequest(raw);
        setMethod(parsed.method);
        setUrl(detail.binding.snapshot.url);
        setHeaders(splitReplayHeaders(parsed.headers).sent);
        setBody(parsed.body);
        setBinaryBody(detail.request.binary);
        setRequestReady(true);
      })
      .catch((e: Error) => active && setError(e.message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [binding, contextTask, findingId]);

  const loadAuthTraffic = React.useCallback(
    async (targetURL: string) => {
      setLoadingAuthTraffic(true);
      try {
        const target = new URL(targetURL);
        const targetHost = target.hostname.toLowerCase();
        // Keep same-host traffic available for APIs whose login endpoint does
        // not have an obvious name. Include login/refresh/SSO exchanges on a
        // different host because an identity provider commonly lives on a
        // separate subdomain.
        const page = await api.traffic(0, 500, "", "", "", { taskId });
        return (page.exchanges ?? []).filter((exchange) => {
          try {
            const url = new URL(exchange.url);
            const host = url.hostname.toLowerCase();
            if (host === targetHost) return true;
            return /(?:^|\.)auth\.|(?:login|logon|signin|sign-in|auth|oauth|token|refresh|session|sso|authorize|callback)/i.test(
              `${host}${url.pathname}${url.search}`,
            );
          } catch {
            return false;
          }
        });
      } catch {
        return [];
      } finally {
        setLoadingAuthTraffic(false);
      }
    },
    [taskId],
  );

  React.useEffect(() => {
    if (!binding) {
      setCaptured([]);
      setAuthSteps([]);
      return;
    }
    let active = true;
    let loadedProfile = false;
    const saved = window.localStorage.getItem(`orcus:replay-auth:${findingId}:${binding.id}`);
    try {
      const config = saved ? JSON.parse(saved) : null;
      setAuthSteps(Array.isArray(config?.steps) ? config.steps : saved ? saved.split(",").filter(Boolean) : []);
      setTokenExtractionRegex(typeof config?.tokenExtractionRegex === "string" ? config.tokenExtractionRegex : "");
      setSuccessPhrase(typeof config?.successPhrase === "string" ? config.successPhrase : "");
      setFailurePhrase(typeof config?.failurePhrase === "string" ? config.failurePhrase : "");
    } catch {
      setAuthSteps(saved ? saved.split(",").filter(Boolean) : []);
    }
    void api.findingReplayProfile(findingId, contextTask).then((profile) => {
      if (!active || loadedProfile) return;
      loadedProfile = true;
      const steps = Array.isArray(profile.auth_steps) ? profile.auth_steps : [];
      const extraction = (profile.extraction_rules?.[0] as { pattern?: string } | undefined)?.pattern ?? "";
      const verification = (profile.verification_rules as { success?: string; failure?: string } | undefined) ?? {};
      setAuthSteps(steps);
      setTokenExtractionRegex(extraction);
      setSuccessPhrase(verification.success ?? "");
      setFailurePhrase(verification.failure ?? "");
      window.localStorage.removeItem(`orcus:replay-auth:${findingId}:${binding.id}`);
    }).catch(() => {
      // The local profile remains usable while an older server has no profile endpoint.
    });
    if (taskId) void loadAuthTraffic(binding.snapshot.url).then((exchanges) => active && setCaptured(exchanges));
    return () => {
      active = false;
    };
  }, [binding, contextTask, findingId, taskId, loadAuthTraffic]);

  function saveAuthSteps(next: string[]) {
    setAuthSteps(next);
  }

  React.useEffect(() => {
    if (!authStorageKey) return;
    window.localStorage.setItem(authStorageKey, JSON.stringify({
      steps: authSteps,
      tokenExtractionRegex,
      successPhrase,
      failurePhrase,
    }));
  }, [authStorageKey, authSteps, tokenExtractionRegex, successPhrase, failurePhrase]);

  React.useEffect(() => {
    if (!binding) return;
    const timer = window.setTimeout(() => {
      void api.saveFindingReplayProfile(findingId, {
        auth_steps: authSteps,
        extraction_rules: tokenExtractionRegex ? [{ type: "regex", pattern: tokenExtractionRegex }] : [],
        verification_rules: { success: successPhrase, failure: failurePhrase },
      }, contextTask).catch(() => undefined);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [binding, findingId, authSteps, tokenExtractionRegex, successPhrase, failurePhrase]);

  async function send() {
    if (!binding || !method.trim() || !url.trim()) return;
    setSending(true);
    setError("");
    setResult(null);
    setAuthResults([]);
    setAuthStepFailed(false);
    setResponseAuthRejected(false);
    try {
      let currentHeaders = headers;
      let currentBody = body;
      let currentURL = url.trim();
      let latestAuthResponse: TrafficReplayResult | null = null;
      for (const trafficId of authSteps) {
        const capturedAuth = await api.trafficExchange(trafficId);
        const parsedAuth = parseRawRequest(capturedAuth.req);
        if (parsedAuth.bodyPreviewOnly || parsedAuth.binary) {
          throw new Error(
            t("Selected authentication request body is incomplete or binary. Choose a complete text request."),
          );
        }
        let authHeaders = splitReplayHeaders(parsedAuth.headers).sent;
        let authBody = parsedAuth.body;
        if (latestAuthResponse) {
          const state = applyAuthRefresh(authHeaders, authBody, latestAuthResponse.raw, "", tokenExtractionRegex);
          if (state.needsOperator) {
            setAuthStepFailed(true);
            setResult(latestAuthResponse);
            setError(state.reason);
            return;
          }
          authHeaders = state.headers;
          authBody = state.body;
        }
        const refreshed = await api.trafficReplayCaptured(trafficId, authHeaders, authBody);
        latestAuthResponse = refreshed;
        setAuthResults((current) => [...current, refreshed]);
        const state = applyAuthRefresh(currentHeaders, currentBody, refreshed.raw, currentURL, tokenExtractionRegex);
        if (state.needsOperator) {
          setAuthStepFailed(true);
          setResult(refreshed);
          setError(state.reason);
          return;
        }
        currentHeaders = state.headers;
        currentBody = state.body;
        currentURL = state.url || currentURL;
      }
      if (latestAuthResponse) {
        const refreshedRequest = applyAuthRefresh(currentHeaders, currentBody, latestAuthResponse.raw, currentURL, tokenExtractionRegex);
        if (refreshedRequest.needsOperator) {
          setAuthStepFailed(true);
          setResult(latestAuthResponse);
          setError(refreshedRequest.reason);
          return;
        }
        currentHeaders = refreshedRequest.headers;
        currentBody = refreshedRequest.body;
        currentURL = refreshedRequest.url || currentURL;
      }
      const replay = await api.trafficReplay({
        method: method.trim(),
        url: currentURL,
        headers: currentHeaders,
        body: currentBody,
        body_base64: binaryBody,
      });
      setResult(replay);
      const responseBody = replay.raw.split(/\r?\n\r?\n/, 2)[1] ?? "";
      const successMatch = successPhrase.trim() && responseBody.includes(successPhrase.trim());
      const failureMatch = failurePhrase.trim() && responseBody.includes(failurePhrase.trim());
      const outcome = replay.status < 200 || replay.status >= 400 || failureMatch
        ? "failure"
        : successMatch
          ? "success"
          : "uncertain";
      setVerificationOutcome(outcome);
      const redirectedToLogin = replay.headers.some(
        (header) =>
          header.name.toLowerCase() === "location" && /(?:login|logon|signin|sign-in|auth|sso)/i.test(header.value),
      );
      const authenticationRejected = replay.status === 401 || replay.status === 403 || redirectedToLogin;
      setResponseAuthRejected(authenticationRejected);
      if (authenticationRejected) {
        setError(
          t(
            "The live response rejected authentication. Add the captured login or refresh flow before marking this finding reproducible.",
          ),
        );
      }
      if (!replay.traffic_id) {
        toast.message(
          replay.capture_error
            ? t("The live response was not saved as traffic evidence: {error}", { error: replay.capture_error })
            : t("Response received, but this exchange was not captured for evidence."),
        );
      }
      if (replay.traffic_id && binding) {
        const note = `Replay verification ${outcome}: HTTP ${replay.status}; success rule ${successPhrase.trim() || "unset"}; failure rule ${failurePhrase.trim() || "unset"}.`;
        await api.bindFindingTraffic(findingId, [{
          traffic_id: replay.traffic_id,
          role: outcome === "success" ? "verification" : "supporting",
          note,
        }], contextTask);
        await api.saveFindingReplayRun(findingId, {
          source_traffic_id: binding.snapshot.source_traffic_id,
          replay_traffic_id: replay.traffic_id,
          verdict: outcome,
          verification_rules: { success: successPhrase, failure: failurePhrase },
          note,
        }, contextTask);
        onRecorded();
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  }

  async function saveResponse(role: "proof" | "verification" | "supporting") {
    if (!binding || !result?.traffic_id) return;
    setSavingRole(true);
    try {
      const refs: TrafficEvidenceRef[] = authResults
        .filter((exchange) => exchange.traffic_id)
        .map((exchange, index) => ({
          traffic_id: exchange.traffic_id as string,
          role: "supporting" as const,
          note: `Replayed authentication refresh step ${index + 1}; HTTP ${exchange.status}.`,
        }));
      refs.push({
        traffic_id: result.traffic_id,
        role,
        note: `${role === "proof" ? "Operator confirmed current reproduction" : "Operator recorded current verification"}; HTTP ${result.status}.`,
      });
      await api.bindFindingTraffic(findingId, refs, contextTask);
      onRecorded();
      let successMessage = t("Authentication response saved as supporting evidence");
      if (role === "proof") successMessage = t("Live response saved as vulnerability proof");
      else if (role === "verification") successMessage = t("Live response saved as verification evidence");
      toast.success(successMessage);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSavingRole(false);
    }
  }

  return (
    <Dialog open={binding !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[90rem]">
        <DialogHeader>
          <DialogTitle>{t("Reproduce finding")}</DialogTitle>
          <DialogDescription>
            {t(
              "The captured request, including its authentication headers, is loaded for editing. Replay shows the live response. Confirm that it still reproduces before saving it as proof.",
            )}
          </DialogDescription>
        </DialogHeader>
        {loading ? (
          <div className="flex items-center gap-2 py-12 text-sm text-muted-foreground">
            <Loader2Icon className="size-4 animate-spin" /> {t("Loading captured request…")}
          </div>
        ) : (
          <div className="space-y-4">
            {error ? (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}
            {result && responseAuthRejected ? (
              <Alert variant="destructive">
                <AlertDescription>
                  {t(
                    "The live response rejected authentication. Add the captured login or refresh flow before marking this finding reproducible.",
                  )}
                </AlertDescription>
              </Alert>
            ) : null}
            <div className="flex gap-2">
              <Input
                aria-label={t("Method")}
                className="w-32 font-mono"
                value={method}
                onChange={(e) => setMethod(e.target.value.toUpperCase())}
              />
              <Input aria-label="URL" className="font-mono" value={url} onChange={(e) => setUrl(e.target.value)} />
            </div>
            {taskId ? (
              <div className="space-y-2 rounded-md border p-3">
                <div>
                  <h3 className="text-sm font-medium">{t("Refresh authentication")}</h3>
                  <p className="text-xs text-muted-foreground">
                    {t(
                      "Choose captured login or refresh requests in order. Fresh cookies and token fields are applied before the vulnerability request.",
                    )}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Select value={selectedAuth} onValueChange={setSelectedAuth}>
                    <SelectTrigger className="min-w-0 flex-1">
                      <SelectValue placeholder={t("Select a captured auth request")} />
                    </SelectTrigger>
                    <SelectContent>
                      {captured
                        .filter((exchange) => !authSteps.includes(exchange.id))
                        .map((exchange) => (
                          <SelectItem key={exchange.id} value={exchange.id}>
                            {exchange.method} {new URL(exchange.url).pathname} · HTTP {exchange.status}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                  <Button
                    size="icon"
                    variant="outline"
                    aria-label={t("Add authentication step")}
                    disabled={!selectedAuth}
                    onClick={() => {
                      saveAuthSteps([...authSteps, selectedAuth]);
                      setSelectedAuth("");
                    }}
                  >
                    <PlusIcon />
                  </Button>
                </div>
                <div className="grid gap-2 lg:grid-cols-3">
                  <Input aria-label={t("Token extraction regex")} placeholder={t("Token extraction regex (capture group 1)")} value={tokenExtractionRegex} onChange={(event) => setTokenExtractionRegex(event.target.value)} />
                  <Input aria-label={t("Success response phrase")} placeholder={t("Success response phrase")} value={successPhrase} onChange={(event) => setSuccessPhrase(event.target.value)} />
                  <Input aria-label={t("Failure response phrase")} placeholder={t("Failure response phrase")} value={failurePhrase} onChange={(event) => setFailurePhrase(event.target.value)} />
                </div>
                <p className="text-xs text-muted-foreground">{t("Token extraction uses capture group 1, or the full match. A matching success or failure phrase determines the replay verdict; otherwise it remains uncertain.")}</p>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={loadingAuthTraffic}
                  onClick={() => binding && void loadAuthTraffic(binding.snapshot.url).then(setCaptured)}
                >
                  {loadingAuthTraffic ? <Loader2Icon className="animate-spin" /> : null}
                  {t("Refresh captured requests")}
                </Button>
                {authSteps.length ? (
                  <ol className="space-y-1">
                    {authSteps.map((id, index) => {
                      const exchange = captured.find((item) => item.id === id);
                      return (
                        <li key={id} className="flex items-center justify-between gap-2 text-xs">
                          <span className="min-w-0 truncate font-mono">
                            {index + 1}. {exchange ? `${exchange.method} ${new URL(exchange.url).pathname}` : id}
                          </span>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={t("Remove authentication step")}
                            onClick={() => saveAuthSteps(authSteps.filter((step) => step !== id))}
                          >
                            <XIcon />
                          </Button>
                        </li>
                      );
                    })}
                  </ol>
                ) : null}
                <a
                  className="text-xs text-primary underline"
                  href={`/function/browser/?task_id=${encodeURIComponent(taskId)}`}
                >
                  {t("Open task browser for MFA or sign-in")}
                </a>
              </div>
            ) : null}
            <div className="space-y-2">
              <h3 className="text-sm font-medium">{t("Headers")}</h3>
              <div className="max-h-48 overflow-auto rounded-md border p-3">
                {headers.map((header, index) => (
                  <div
                    key={`${header.name}-${index}`}
                    className="grid grid-cols-[minmax(8rem,0.7fr)_minmax(0,2fr)] gap-2 py-1"
                  >
                    <Input
                      aria-label={t("Header name")}
                      className="font-mono text-xs"
                      value={header.name}
                      onChange={(event) =>
                        setHeaders((current) =>
                          current.map((item, itemIndex) =>
                            itemIndex === index ? { ...item, name: event.target.value } : item,
                          ),
                        )
                      }
                    />
                    <Input
                      aria-label={t("Header value")}
                      className="font-mono text-xs"
                      value={header.value}
                      onChange={(event) =>
                        setHeaders((current) =>
                          current.map((item, itemIndex) =>
                            itemIndex === index ? { ...item, value: event.target.value } : item,
                          ),
                        )
                      }
                    />
                  </div>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <h3 className="text-sm font-medium">{t("Request body")}</h3>
              {binaryBody ? (
                <p className="rounded-md border bg-muted/30 p-3 text-xs text-muted-foreground">
                  {t("Binary request body will be replayed byte-for-byte.")}
                </p>
              ) : (
                <Textarea
                  aria-label={t("Request body")}
                  className="min-h-32 font-mono text-xs"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                />
              )}
            </div>
            <DialogFooter>
              <Button onClick={() => void send()} disabled={sending || !requestReady || !method || !url}>
                {sending ? <Loader2Icon className="animate-spin" /> : <SendIcon />}
                {t("Refresh auth and send")}
              </Button>
            </DialogFooter>
            {result ? (
              <section className="space-y-2">
                <h3 className="text-sm font-medium">
                  {t(
                    authStepFailed
                      ? "Authentication response · HTTP {status} · {duration} ms"
                      : "Response · HTTP {status} · {duration} ms",
                    {
                      status: result.status,
                      duration: result.duration_ms,
                    },
                  )}
                </h3>
                <div className="rounded-md border p-3 text-sm">{t("Verification result")}: <strong>{t(verificationOutcome ?? "uncertain")}</strong></div>
                <HttpExchangeWorkbench request={`${method} ${url} HTTP/1.1\r\n${headers.map((header) => `${header.name}: ${header.value}`).join("\r\n")}\r\n\r\n${body}`} response={result.raw} />
                <div className="flex flex-wrap gap-2">
                  {authStepFailed || responseAuthRejected ? (
                    <Button
                      variant="outline"
                      disabled={savingRole || !result.traffic_id}
                      onClick={() => void saveResponse("supporting")}
                    >
                      {authStepFailed
                        ? t("Save authentication response as supporting evidence")
                        : t("Save auth-rejected response as supporting evidence")}
                    </Button>
                  ) : (
                    <>
                      <Button
                        disabled={savingRole || !result.traffic_id || responseAuthRejected}
                        onClick={() => void saveResponse("proof")}
                      >
                        {t("I confirm it still reproduces · Save as proof")}
                      </Button>
                      <Button
                        variant="outline"
                        disabled={savingRole || !result.traffic_id}
                        onClick={() => void saveResponse("verification")}
                      >
                        {t("Save as verification evidence")}
                      </Button>
                    </>
                  )}
                </div>
              </section>
            ) : null}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
