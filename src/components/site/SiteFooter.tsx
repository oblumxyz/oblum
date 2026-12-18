import Link from "next/link";
import { BRAND, CHAIN, hasGithub } from "@/config/brand";
import { MORE, NAV } from "@/config/nav";
import { ArrowUpRight, BlocksIcon, CodeIcon, GithubIcon, XIcon } from "@/components/site/Icons";
import { Wordmark } from "@/components/site/Mark";
import { CaPill } from "@/components/site/CaPill";

export function SiteFooter() {
  const icon = "opacity-40 transition-opacity hover:opacity-100";
  return (
    <footer data-testid="footer" className="relative">
      <div className="ob-ruler" aria-hidden />
      <div className="px-6 pb-12 pt-[76px] md:px-10">
        <Wordmark className="h-auto w-full max-w-[640px]" />
        <div className="mt-12 flex flex-wrap items-center justify-between gap-x-10 gap-y-8">
          <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-4">
            {[...NAV, ...MORE].map((l) => (
              <Link key={l.href} href={l.href} className="ob-foot-link">
                {l.label} <ArrowUpRight size={16} />
              </Link>
            ))}
          </nav>
          <CaPill />
        </div>
        <p className="ob-body mt-8 max-w-[760px]">
          Not affiliated with Robinhood, Uniswap, Chainlink or the companies behind the stock tokens. Deposits, withdrawals, amounts and times are public, and funds can be lost to a bug, a lost backup or an issuer freezing a token.
        </p>
      </div>
      <div className="flex h-20 items-center justify-between border-t border-[var(--color-line)] px-6 md:px-10">
        <span className="text-[14px] text-[var(--color-faint)]">© 2026 {BRAND.name}</span>
        <div className="flex items-center gap-6">
          {BRAND.hasX ? (
            <a className={icon} href={BRAND.x} target="_blank" rel="noreferrer" aria-label={`${BRAND.name} on X`}>
              <XIcon size={20} />
            </a>
          ) : null}
          {hasGithub ? (
            <a className={icon} href={BRAND.github} target="_blank" rel="noreferrer" aria-label="Source code">
              <GithubIcon size={20} />
            </a>
          ) : null}
          <a className={icon} href={CHAIN.explorer} target="_blank" rel="noreferrer" aria-label={`${CHAIN.name} explorer`}>
            <BlocksIcon size={20} />
          </a>
          <a className={icon} href="/api/proof" aria-label="Machine readable status">
            <CodeIcon size={20} />
          </a>
        </div>
      </div>
    </footer>
  );
}
