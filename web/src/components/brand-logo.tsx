"use client";

import { APP_CONFIG } from "@/config/app-config";

import { useResolvedTheme } from "./use-resolved-theme";

type BrandLogoProps = Omit<React.ComponentProps<"img">, "src" | "srcSet" | "alt">;

/** The ORCUS emblem: the white-background artwork in light mode, the black one in dark mode. */
export function BrandLogo({ className, ...props }: BrandLogoProps) {
  const theme = useResolvedTheme();

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <picture className="contents">
      <source srcSet={`/logo-mark-${theme}.webp`} type="image/webp" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={`/logo-mark-${theme}.png`}
        alt={APP_CONFIG.name}
        width={512}
        height={512}
        className={className}
        {...props}
      />
    </picture>
  );
}
