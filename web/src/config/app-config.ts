import { t } from "@/i18n";

import packageJson from "../../package.json";

const currentYear = new Date().getFullYear();

export const APP_CONFIG = {
  name: "ORCUS",
  version: packageJson.version,
  copyright: `© ${currentYear}, ORCUS.`,
  meta: {
    title: t("ORCUS — Autonomous Penetration Testing Console"),
    description: t("Console for the LLM-driven autonomous penetration testing system"),
  },
};
