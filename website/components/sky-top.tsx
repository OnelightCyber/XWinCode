"use client";

import { useEffect } from "react";

export function SkyTop({ until = 160 }: { until?: number }) {
  useEffect(() => {
    const root = document.documentElement;
    const read = () => root.toggleAttribute("data-sky", window.scrollY < until);
    read();
    window.addEventListener("scroll", read, { passive: true });
    return () => {
      window.removeEventListener("scroll", read);
      root.removeAttribute("data-sky");
    };
  }, [until]);
  return null;
}
