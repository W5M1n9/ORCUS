"use client";

import * as React from "react";

import Link from "next/link";

import { ArrowUpRight, Bug, Cable, FileArchive, Radio, Smartphone } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { t } from "@/i18n";
import { api } from "@/lib/api";
import { mobileAnalysisCapability } from "@/lib/mobile-analysis";
import type { Task } from "@/lib/types";
import { useActiveCompanyID } from "@/stores/company/company-store";

const MOBILE_PROFILES = new Set(["android_apk", "wechat_miniapp"]);

function MobileTaskCard({ task }: { task: Task }) {
  const profile = task.coverage_profile === "android_apk" ? t("Android APK") : t("WeChat Mini Program");
  const capability = mobileAnalysisCapability(task.coverage_profile);
  const taskName = [task.name, task.description].find((value) => value?.trim()) ?? t("Untitled task");
  return (
    <Link
      href={`/function/tasks/detail?id=${encodeURIComponent(task.id)}`}
      className="group flex min-w-0 items-center justify-between gap-4 rounded-lg border p-4 transition-colors hover:bg-muted/50"
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate font-medium">{taskName}</span>
          <Badge variant="secondary">{profile}</Badge>
          {capability?.dynamic ? (
            <Badge variant="outline">{t("Static + Dynamic")}</Badge>
          ) : (
            <Badge variant="outline">{t("Static only")}</Badge>
          )}
          <Badge variant="outline">{task.status}</Badge>
        </div>
        <p className="mt-1 truncate text-muted-foreground text-sm">{task.goal || task.description}</p>
      </div>
      <ArrowUpRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
    </Link>
  );
}

export default function MobileAppsPage() {
  const companyID = useActiveCompanyID();
  const [tasks, setTasks] = React.useState<Task[]>([]);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    let active = true;
    api
      .tasks(companyID)
      .then(({ tasks: available }) => {
        if (active) setTasks(available.filter((task) => MOBILE_PROFILES.has(task.coverage_profile ?? "")));
      })
      .catch(() => {
        if (active) setTasks([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [companyID]);

  let taskList: React.ReactNode;
  if (loading) {
    taskList = <p className="py-4 text-muted-foreground text-sm">{t("Loading tasks…")}</p>;
  } else if (tasks.length > 0) {
    taskList = tasks.map((task) => <MobileTaskCard key={task.id} task={task} />);
  } else {
    taskList = (
      <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed p-5">
        <p className="text-muted-foreground text-sm">
          {t("No mobile assessment tasks yet. Create a coverage task and choose Android APK or WeChat Mini Program.")}
        </p>
        <Button size="sm" asChild>
          <Link href="/function/tasks">
            {t("Create mobile assessment")}
            <ArrowUpRight data-icon="inline-end" />
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <main className="flex min-w-0 flex-1 flex-col gap-6 p-4 md:p-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="mb-2 flex items-center gap-2 text-muted-foreground">
            <Smartphone className="size-4" />
            <span className="text-sm">{t("Mobile Apps")}</span>
          </div>
          <h1 className="font-semibold text-2xl tracking-tight">{t("Mobile application security")}</h1>
          <p className="mt-1 max-w-3xl text-muted-foreground text-sm">
            {t(
              "Assess Android apps and WeChat Mini Programs with task-scoped coverage, runtime observations and shared traffic evidence.",
            )}
          </p>
        </div>
        <Button asChild>
          <Link href="/function/tasks">
            {t("Create mobile assessment")}
            <ArrowUpRight data-icon="inline-end" />
          </Link>
        </Button>
      </header>

      <section className="grid gap-4 xl:grid-cols-3">
        <Card>
          <CardHeader>
            <div className="mb-1 flex size-9 items-center justify-center rounded-md bg-muted">
              <FileArchive className="size-4" />
            </div>
            <CardTitle>{t("Android APK")}</CardTitle>
            <CardDescription>{t("Static APK surface analysis and task coverage")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-muted-foreground text-sm">
            <p>
              {t(
                "Inspect exported components, deep links, providers, WebViews, storage, secrets and embedded API endpoints.",
              )}
            </p>
            <p>
              {t(
                "Create from here to preselect the Android APK profile. Upload the APK in the task form, then run android-surface and ingest its surface report.",
              )}
            </p>
            <Badge variant="secondary">{t("Static + Dynamic")}</Badge>
            <p>
              {t(
                "Android tasks can continue into device runtime checks with ADB, Frida, screenshots, logcat and captured traffic.",
              )}
            </p>
            <Button variant="outline" size="sm" asChild>
              <Link href="/function/tasks?mobile=android_apk">
                {t("Create Android assessment")}
                <ArrowUpRight data-icon="inline-end" />
              </Link>
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="mb-1 flex size-9 items-center justify-center rounded-md bg-muted">
              <Smartphone className="size-4" />
            </div>
            <CardTitle>{t("WeChat Mini Program")}</CardTitle>
            <CardDescription>{t("Package routes, wx APIs and backend endpoints")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-muted-foreground text-sm">
            <p>
              {t(
                "Create from here to preselect the Mini Program profile. Upload the wxapkg in the task form, then run miniprogram-surface and ingest its report with the matching AppID scope.",
              )}
            </p>
            <p>
              {t(
                "The task tracks route authorization, API authorization, storage, privacy, WebView, update and secret-review coverage.",
              )}
            </p>
            <Badge variant="secondary">{t("Static only")}</Badge>
            <p>
              {t(
                "Mini Program tasks stop at package and API-surface analysis. They do not expose an Android or WeChat runtime session.",
              )}
            </p>
            <Button variant="outline" size="sm" asChild>
              <Link href="/function/tasks?mobile=wechat_miniapp">
                {t("Create Mini Program assessment")}
                <ArrowUpRight data-icon="inline-end" />
              </Link>
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="mb-1 flex size-9 items-center justify-center rounded-md bg-muted">
              <Cable className="size-4" />
            </div>
            <CardTitle>{t("Android runtime")}</CardTitle>
            <CardDescription>{t("Dynamic checks are available for Android APK tasks")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-muted-foreground text-sm">
            <p>
              {t(
                "Use task-scoped ADB and Frida observation workflows for Android device checks. Frida client availability is provided by the worker image.",
              )}
            </p>
            <p>
              {t(
                "Import Reqable HAR 1.2 captures for Android into the shared traffic store, attribute them to a task, then search, replay and link exchanges to findings.",
              )}
            </p>
            <p>
              {t(
                "Configure an HTTP, HTTPS or SOCKS5 upstream for ORCUS task egress in System Settings. Device-side routing depends on the Android network configuration.",
              )}
            </p>
            <Button variant="outline" size="sm" asChild>
              <Link href="/system/settings">
                {t("Proxy settings")}
                <ArrowUpRight data-icon="inline-end" />
              </Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href="/function/tasks?mobile=android_apk">
                {t("Create Android runtime task")}
                <ArrowUpRight data-icon="inline-end" />
              </Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href="/function/traffic">
                {t("Open traffic")}
                <ArrowUpRight data-icon="inline-end" />
              </Link>
            </Button>
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Bug className="size-4" />
            {t("Mobile assessment tasks")}
          </CardTitle>
          <CardDescription>{t("Tasks using Android APK or WeChat Mini Program coverage profiles")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">{taskList}</CardContent>
      </Card>
      <p className="flex items-center gap-2 text-muted-foreground text-xs">
        <Radio className="size-3.5" />
        {t(
          "ORCUS provides native coverage and evidence workflows. Connect optional MCP services for external mobile tooling such as DevTools automation.",
        )}
      </p>
    </main>
  );
}
