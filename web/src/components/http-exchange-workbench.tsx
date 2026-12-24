"use client";

import { HttpCodeBlock } from "@/components/http-code-block";
import { t } from "@/i18n";

export function HttpExchangeWorkbench({
  request,
  response,
  requestTitle,
  responseTitle,
}: {
  request: string;
  response: string;
  requestTitle?: string;
  responseTitle?: string;
}) {
  return (
    <div className="grid min-w-0 gap-3 xl:grid-cols-2">
      <section className="min-w-0 overflow-hidden rounded-md border">
        <h3 className="border-b px-3 py-2 text-sm font-medium">{requestTitle ?? t("Request")}</h3>
        <div className="min-w-0 [&>div]:mx-0 [&>div]:my-0 [&>div]:rounded-none [&>div]:border-0 [&>div]:shadow-none">
          <HttpCodeBlock raw={request} />
        </div>
      </section>
      <section className="min-w-0 overflow-hidden rounded-md border">
        <h3 className="border-b px-3 py-2 text-sm font-medium">{responseTitle ?? t("Response")}</h3>
        <div className="min-w-0 [&>div]:mx-0 [&>div]:my-0 [&>div]:rounded-none [&>div]:border-0 [&>div]:shadow-none">
          <HttpCodeBlock raw={response} />
        </div>
      </section>
    </div>
  );
}
