import type { CoverageProfile } from "@/lib/types";

export type MobileAnalysisMode = "static" | "dynamic";

export type MobileAnalysisCapability = {
  static: boolean;
  dynamic: boolean;
  modes: readonly MobileAnalysisMode[];
};

export const MOBILE_ANALYSIS_CAPABILITIES: Partial<Record<CoverageProfile, MobileAnalysisCapability>> = {
  android_apk: { static: true, dynamic: true, modes: ["static", "dynamic"] },
  wechat_miniapp: { static: true, dynamic: false, modes: ["static"] },
};

export function mobileAnalysisCapability(profile?: string | null): MobileAnalysisCapability | null {
  if (!profile) return null;
  return MOBILE_ANALYSIS_CAPABILITIES[profile as CoverageProfile] ?? null;
}
