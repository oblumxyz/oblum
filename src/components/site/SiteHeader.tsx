"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { MORE, NAV } from "@/config/nav";
import { NavWallet } from "@/components/wallet/WalletButton";
import { CloseIcon, MenuIcon } from "@/components/site/Icons";
import { Mark } from "@/components/site/Mark";
import { useFocusTrap } from "@/components/site/useFocusTrap";

/* Eight stacked blurs, each masked to its own strip: the page melts away under the bar instead of meeting an edge. */
const BLURS = [0.08, 0.16, 0.31, 0.63, 1.25, 2.5, 5, 10].map((px, i) => {
  const at = (n: number) => `${Math.min(100, 12.5 * (i + n))}%`;
  const mask = `linear-gradient(to top, transparent ${at(0)}, #000 ${at(1)}, #000 ${at(2)}, ${i > 5 ? "#000" : "transparent"} ${at(3)})`;
  return { px, mask };
});

export function SiteHeader() {
  const path = usePathname();
  const [menu, setMenu] = useState(false);
  const home = path === "/";

  // On the home page the bar starts inside the hero frame and settles at the top as the page scrolls.
  useEffect(() => {
    const root = document.documentElement.style;
    const clear = () => ["--p", "--lag", "--nx", "--ny", "--ns", "--nb"].forEach((k) => root.removeProperty(k));
    if (!home) return clear;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    const apply = () => {
      raf = 0;
      const y = window.scrollY;
      const p = Math.min(1, y / 160);
      const wide = window.innerWidth >= 768;
      root.setProperty("--p", wide ? p.toFixed(4) : "0");
      root.setProperty("--lag", wide && !still ? `${Math.min(y, 1200) * 0.15}px` : "0px");
      root.setProperty("--nx", wide ? `${16 * (1 - p)}px` : "0px");
      root.setProperty("--ny", wide ? `${24 * (1 - p)}px` : "0px");
      root.setProperty("--ns", wide ? `${1 + 0.25 * (1 - p)}` : "1");
      root.setProperty("--nb", p.toFixed(3));
    };
    const ask = () => {
      if (!raf) raf = requestAnimationFrame(apply);
    };
    apply();
    window.addEventListener("scroll", ask, { passive: true });
    window.addEventListener("resize", ask);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", ask);
      window.removeEventListener("resize", ask);
      clear();
    };
  }, [home]);

  return (
    <>
      <header className="ob-nav">
        <div className="ob-blur" aria-hidden>
          {BLURS.map((b) => (
            <i key={b.px} style={{ backdropFilter: `blur(${b.px}px)`, WebkitBackdropFilter: `blur(${b.px}px)`, maskImage: b.mask, WebkitMaskImage: b.mask }} />
          ))}
        </div>
        <div className="row">
          <Link href="/" aria-label="OBLUM home" className="mark">
            <Mark size={32} />
          </Link>
          <nav aria-label="Main" className="links">
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} className="ob-navlink" aria-current={path === n.href ? "page" : undefined}>
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="wallet">
            <NavWallet label="Connect wallet" />
          </div>
          <button type="button" className="ob-burger" aria-label="Open menu" aria-expanded={menu} onClick={() => setMenu(true)} data-testid="menu-open">
            <MenuIcon size={18} />
          </button>
        </div>
      </header>
      {menu ? <MobileMenu path={path} onClose={() => setMenu(false)} /> : null}
    </>
  );
}

function MobileMenu({ path, onClose }: { path: string; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box, true, onClose);
  return (
    <div ref={box} className="ob-mobilemenu" role="dialog" aria-modal="true" aria-label="Menu" data-testid="mobile-menu">
      <div className="flex items-center justify-between">
        <Link href="/" aria-label="OBLUM home" onClick={onClose}>
          <Mark size={32} />
        </Link>
        <button type="button" className="ob-burger" aria-label="Close menu" onClick={onClose}>
          <CloseIcon size={18} />
        </button>
      </div>
      <div className="grid grid-cols-1 gap-6">
        <nav aria-label="Mobile" className="grid grid-cols-1 gap-1">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className="big" aria-current={path === n.href ? "page" : undefined} onClick={onClose}>
              {n.label}
            </Link>
          ))}
        </nav>
        <nav aria-label="More pages" className="flex flex-wrap gap-x-5 gap-y-1">
          {MORE.map((n) => (
            <Link key={n.href} href={n.href} className="ob-navlink" onClick={onClose}>
              {n.label}
            </Link>
          ))}
        </nav>
      </div>
      <div>
        <NavWallet label="Connect wallet" />
      </div>
    </div>
  );
}
