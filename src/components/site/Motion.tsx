"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

declare global {
  interface Window {
    __obMotion?: boolean;
  }
}

/*
 * Reveal on scroll. Elements are hidden only under html.js (set before paint by MOTION_BOOT) and shown here; a timer shows
 * everything if an observer never fires. Like the reference, the star keeps turning each time it comes back into view.
 */
export function Motion() {
  const path = usePathname();
  useEffect(() => {
    window.__obMotion = true;
    if (!document.documentElement.classList.contains("js")) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.target.classList.contains("ob-spin")) e.target.classList.toggle("on", e.isIntersecting);
          else if (e.isIntersecting) {
            e.target.classList.add("on");
            io.unobserve(e.target);
          }
        }
      },
      { rootMargin: "0px 0px -6% 0px", threshold: 0.05 },
    );
    const watch = () => document.querySelectorAll("[data-reveal]:not(.on), .ob-spin").forEach((el) => io.observe(el));
    watch();
    const mo = new MutationObserver(watch);
    mo.observe(document.body, { childList: true, subtree: true });
    const fallback = setTimeout(() => {
      if (document.hidden) document.querySelectorAll("[data-reveal]").forEach((el) => el.classList.add("on"));
    }, 2500);
    return () => {
      io.disconnect();
      mo.disconnect();
      clearTimeout(fallback);
    };
  }, [path]);
  return null;
}
