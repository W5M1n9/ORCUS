"use client";

import { useEffect } from "react";

import { useResolvedTheme } from "./use-resolved-theme";

// Pairs with the `icons` list in app/layout.tsx, in the same order.
const FAVICONS = {
  light: ["/favicon-light.ico", "/icon-light.png"],
  dark: ["/favicon-dark.ico", "/icon-dark.png"],
};

/** Points every icon link at the artwork of the theme in use. */
export function ThemedFavicon() {
  const theme = useResolvedTheme();

  useEffect(() => {
    const links = document.querySelectorAll<HTMLLinkElement>('link[rel="icon"]');
    links.forEach((link, i) => {
      const href = FAVICONS[theme][i];
      if (href) link.href = href;
    });
  }, [theme]);

  return null;
}
