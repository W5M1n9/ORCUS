import assert from "node:assert/strict";
import test from "node:test";

import { mobileAnalysisCapability } from "./mobile-analysis.ts";

test("Android APK supports static and dynamic analysis", () => {
  assert.deepEqual(mobileAnalysisCapability("android_apk"), {
    static: true,
    dynamic: true,
    modes: ["static", "dynamic"],
  });
});

test("WeChat Mini Program is static-only", () => {
  assert.deepEqual(mobileAnalysisCapability("wechat_miniapp"), {
    static: true,
    dynamic: false,
    modes: ["static"],
  });
});

test("non-mobile profiles have no mobile runtime capability", () => {
  assert.equal(mobileAnalysisCapability("web_api"), null);
});
