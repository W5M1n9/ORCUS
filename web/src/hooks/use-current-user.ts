"use client";

import * as React from "react";

import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, type MeResponse } from "@/lib/api";
import { auth, type CurrentUser } from "@/lib/auth";

const FALLBACK: CurrentUser = {
  id: "1",
  name: "ARTEX",
  displayName: "",
  username: "artex",
  email: "",
  avatar: "",
  role: "operator",
};

// CURRENT_USER_QUERY_KEY is the cached profile of the signed-in user. The
// profile dialog updates it after a change (profile-dialog.tsx).
export const CURRENT_USER_QUERY_KEY = ["current-user"] as const;

// A profile is read on every mount of the sidebar and written from this
// console only, so it stays fresh for a minute.
const PROFILE_STALE_MS = 60_000;

// toCurrentUser maps GET /api/me to what the console shows: the display name,
// or the username while there is none.
function toCurrentUser(me: MeResponse): CurrentUser {
  const username = me.username || FALLBACK.username;
  const displayName = me.display_name || "";
  return {
    id: String(me.id),
    name: displayName || username,
    displayName,
    username,
    email: "",
    avatar: me.avatar || "",
    role: "operator",
  };
}

// seedCurrentUser shows what the session token itself says until /api/me
// answers (the mock demo has no backend to ask and keeps it). It writes only
// when no profile is cached, so a remount does not fall back from the profile
// to the token. The seed is dated to the epoch on purpose: written with the
// current time it would count as fresh for PROFILE_STALE_MS, and the first
// observer would not read /api/me at all.
export function seedCurrentUser(queryClient: QueryClient) {
  if (queryClient.getQueryData(CURRENT_USER_QUERY_KEY) === undefined) {
    queryClient.setQueryData<CurrentUser>(CURRENT_USER_QUERY_KEY, auth.getCurrentUser() ?? FALLBACK, { updatedAt: 0 });
  }
}

export function useCurrentUser(): CurrentUser {
  const queryClient = useQueryClient();
  // In an effect, not while rendering: the first render has to match the
  // static one.
  React.useEffect(() => seedCurrentUser(queryClient), [queryClient]);

  const { data } = useQuery({
    queryKey: CURRENT_USER_QUERY_KEY,
    queryFn: async () => toCurrentUser(await api.me()),
    staleTime: PROFILE_STALE_MS,
  });
  return data ?? FALLBACK;
}
