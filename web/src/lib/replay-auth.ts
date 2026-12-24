import type { TrafficReplayHeader } from "@/lib/types";

export type AuthRefreshResult = {
  headers: TrafficReplayHeader[];
  body: string;
  url: string;
  needsOperator: boolean;
  reason: string;
};

const TOKEN_KEYS =
  /^(?:access[_-]?token|accesstoken|refresh[_-]?token|refreshtoken|token|jwt|id[_-]?token|idtoken|auth[_-]?token|authtoken|session[_-]?token|sessiontoken|api[_-]?key|apikey)$/i;
const QUERY_TOKEN_KEYS = /^(?:access[_-]?token|accesstoken|token|jwt|id[_-]?token|idtoken|auth[_-]?token|authtoken|session[_-]?token|sessiontoken|api[_-]?key|apikey)$/i;

function splitResponse(raw: string): { status: number; headers: TrafficReplayHeader[]; body: string } {
  const separator = /\r?\n\r?\n/.exec(raw);
  const head = separator ? raw.slice(0, separator.index) : raw;
  const body = separator ? raw.slice(separator.index + separator[0].length) : "";
  const lines = head.split(/\r?\n/);
  const status = Number(/\s(\d{3})(?:\s|$)/.exec(lines[0] ?? "")?.[1] ?? 0);
  const headers: TrafficReplayHeader[] = [];
  for (const line of lines.slice(1)) {
    const colon = line.indexOf(":");
    if (colon > 0) headers.push({ name: line.slice(0, colon).trim(), value: line.slice(colon + 1).trim() });
  }
  return { status, headers, body };
}

function collectTokens(value: unknown, found: Map<string, string>, depth = 0) {
  if (depth > 6 || value === null || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) collectTokens(item, found, depth + 1);
    return;
  }
  for (const [name, item] of Object.entries(value)) {
    if (typeof item === "string" && TOKEN_KEYS.test(name) && item.trim()) found.set(name.toLowerCase(), item.trim());
    if (item !== null && typeof item === "object") collectTokens(item, found, depth + 1);
  }
}

function mergedCookies(headers: TrafficReplayHeader[], setCookies: string[]): string | null {
  const cookieHeader = headers.find((header) => header.name.toLowerCase() === "cookie");
  const cookies = new Map<string, string>();
  for (const pair of cookieHeader?.value.split(";") ?? []) {
    const [name, ...value] = pair.trim().split("=");
    if (name) cookies.set(name, value.join("="));
  }
  for (const setCookie of setCookies) {
    const pair = setCookie.split(";", 1)[0];
    const [name, ...value] = pair.split("=");
    if (!name) continue;
    const cookieName = name.trim();
    const cookieAttributes = setCookie
      .split(";")
      .slice(1)
      .map((part) => part.trim().toLowerCase());
    const expiry = cookieAttributes.find((attribute) => attribute.startsWith("expires="));
    const expired =
      cookieAttributes.some(
        (attribute) => /^max-age\s*=\s*-?\d+$/i.test(attribute) && Number(attribute.split("=")[1]) <= 0,
      ) || Boolean(expiry && Date.parse(expiry.slice("expires=".length)) <= Date.now());
    if (expired) cookies.delete(cookieName);
    else cookies.set(cookieName, value.join("=").trim());
  }
  return cookies.size ? [...cookies].map(([name, value]) => `${name}=${value}`).join("; ") : null;
}

function tokenValue(tokens: Map<string, string>) {
  for (const key of [
    "access_token",
    "accesstoken",
    "auth_token",
    "authtoken",
    "token",
    "jwt",
    "id_token",
    "idtoken",
    "session_token",
    "sessiontoken",
  ]) {
    const value = tokens.get(key);
    if (value) return value;
  }
  return null;
}

export function applyAuthRefresh(
  headers: TrafficReplayHeader[],
  body: string,
  raw: string,
  url = "",
  extractionPattern = "",
): AuthRefreshResult {
  const parsed = splitResponse(raw);
  const refreshedHeaders = headers.map((header) => ({ ...header }));
  const setCookies = parsed.headers
    .filter((header) => header.name.toLowerCase() === "set-cookie")
    .map((header) => header.value);
  const cookie = mergedCookies(refreshedHeaders, setCookies);
  if (cookie) {
    const existing = refreshedHeaders.find((header) => header.name.toLowerCase() === "cookie");
    if (existing) existing.value = cookie;
    else refreshedHeaders.push({ name: "Cookie", value: cookie });
  }

  const tokens = new Map<string, string>();
  try {
    collectTokens(JSON.parse(parsed.body), tokens);
  } catch {
    // A login endpoint can return plain text or HTML. Cookie updates still apply.
  }
  if (extractionPattern.trim()) {
    try {
      const match = new RegExp(extractionPattern).exec(raw);
      const extracted = match?.[1] ?? match?.[0];
      if (extracted) tokens.set("token", extracted.trim());
    } catch {
      return {
        headers: refreshedHeaders,
        body,
        url,
        needsOperator: true,
        reason: "The configured token extraction rule is not a valid regular expression.",
      };
    }
  }
  const token = tokenValue(tokens);
  if (token) {
    const authorization = refreshedHeaders.find((header) => header.name.toLowerCase() === "authorization");
    if (authorization) {
      const scheme = /^(\S+)\s+/.exec(authorization.value)?.[1] ?? "Bearer";
      if (!/^basic$/i.test(scheme)) authorization.value = `${scheme} ${token}`;
    }
    const apiKey = refreshedHeaders.find((header) => header.name.toLowerCase() === "x-api-key");
    if (apiKey) apiKey.value = token;
  }

  let refreshedBody = body;
  if (body.trimStart().startsWith("{")) {
    try {
      const requestBody = JSON.parse(body) as unknown;
      const update = (value: unknown, depth = 0): unknown => {
        if (depth > 6 || value === null || typeof value !== "object") return value;
        if (Array.isArray(value)) return value.map((item) => update(item, depth + 1));
        return Object.fromEntries(
          Object.entries(value).map(([key, item]) => {
            const replacement = tokens.get(key.toLowerCase());
            return [key, replacement ?? update(item, depth + 1)];
          }),
        );
      };
      refreshedBody = JSON.stringify(update(requestBody));
    } catch {
      // Leave a non-JSON body byte-for-byte unchanged.
    }
  } else if (body.includes("=") && body.includes("&")) {
    const form = new URLSearchParams(body);
    for (const name of form.keys()) {
      const replacement = tokens.get(name.toLowerCase());
      if (replacement) form.set(name, replacement);
    }
    refreshedBody = form.toString();
  }

  let refreshedURL = url;
  if (token && url) {
    try {
      const parsedURL = new URL(url);
      for (const [name] of parsedURL.searchParams) {
        if (QUERY_TOKEN_KEYS.test(name)) parsedURL.searchParams.set(name, token);
      }
      refreshedURL = parsedURL.toString();
    } catch {
      // Leave a non-URL target unchanged. The replay endpoint will validate it.
    }
  }

  const challenge =
    /(?:mfa|two[- ]factor|otp|one[- ]time password|captcha|verification code|enter code|login required|sign in required)/i.test(
      parsed.body,
    );
  const loginRedirect = parsed.headers.some(
    (header) =>
      header.name.toLowerCase() === "location" && /(?:login|logon|signin|sign-in|auth|sso)/i.test(header.value),
  );
  const needsOperator = parsed.status >= 400 || challenge || loginRedirect;
  let reason = "";
  if (challenge) {
    reason =
      "The authentication flow requires MFA, a CAPTCHA, or a verification code. Complete the sign-in in the task browser, then retry.";
  } else if (loginRedirect) {
    reason = "The authentication flow redirected to sign-in. Complete the login in the task browser, then retry.";
  } else if (parsed.status >= 400) {
    reason = `The authentication flow returned HTTP ${parsed.status}. Sign in again in the task browser, then retry.`;
  }
  return { headers: refreshedHeaders, body: refreshedBody, url: refreshedURL, needsOperator, reason };
}
