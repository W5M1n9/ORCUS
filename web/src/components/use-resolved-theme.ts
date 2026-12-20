"use client";

import { useEffect, useState } from "react";

/**
 * The theme the page is actually rendered in ("dark" when <html> has the
 * `dark` class), whatever the user picked: a manual mode or "system".
 * The server and the first client render agree on "light", so there is no
 * hydration mismatch; the real value arrives with the first effect.
 */
export function useResolvedTheme(): "light" | "dark" {
  const [theme, setTheme] = useState<"light" | "dark">("light");

  useEffect(() => {
    const root = document.documentElement;
    const update = () => setTheme(root.classList.contains("dark") ? "dark" : "light");
    update();
    const observer = new MutationObserver(update);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  return theme;
}
