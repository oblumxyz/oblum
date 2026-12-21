import type { Metadata } from "next";
import Link from "next/link";
import { ArtHeld, ArtMatch, ArtPrice, ArtSet, ArtShared } from "@/components/home/BentoArt";
import { Clouds } from "@/components/home/Clouds";
import { HeroLights } from "@/components/home/HeroLights";
import { Scene } from "@/components/home/Scene";
import { StatusNote } from "@/components/home/StatusNote";
import { ArrowDown, ArrowUpRight } from "@/components/site/Icons";
import { ASSETS } from "@/config/assets";
import { depositsOpen } from "@/config/contracts";
import { HOME_DESCRIPTION, HOME_TITLE, pageMeta } from "@/lib/seo";

export const metadata: Metadata = pageMeta({ path: "/", title: HOME_TITLE, description: HOME_DESCRIPTION });

const CARDS = [
  { tag: "Shared Account", title: "One account trades for everyone", body: "A contract takes your note, swaps on Uniswap and returns the result as a new note in the same transaction. The pool sees that contract, and the contract keeps nothing.", Art: ArtShared, wide: true },
  { tag: "Price Check", title: "No fill far from the price", body: "A fill more than 3% away from the Chainlink price is refused, and so is a price older than 25 hours. Your own minimum is sealed inside the proof.", Art: ArtPrice },
  { tag: "Private Balance", title: "Notes only your keys can spend", body: "Keys are made in your browser. The server never receives a key, a note or a proof input.", Art: ArtHeld },
  { tag: "Matching", title: "Opposite orders can meet", body: "If two traders both allow it, their orders settle with each other at the feed price, and only the difference goes to Uniswap.", Art: ArtMatch },
  { tag: "Deposit Check", title: "Flagged deposits stay out", body: "A deposit joins the private set after a check. One that does not can still be taken back by its owner.", Art: ArtSet },
];

const NOTES = [
  { href: "/method#public", title: "What everyone can still see", body: "Who deposited, who was paid, who sent each transaction, how much and when. With few users, matching amounts and times can be enough to connect the two." },
  { href: "/method#losses", title: "How funds can be lost", body: "A bug in the contracts or the proofs, a lost backup, or an issuer freezing or burning a stock token. Deposit limits start small for this reason." },
  { href: "/timelock", title: "What can be changed, and how slowly", body: "Every change to limits, price sources, the publisher or the processors waits six hours in public. Nobody can move funds out of a pool without a valid proof." },
];

export default function Home() {
  return (
    <>
      <section className="ob-hero">
        <div className="outer" />
        <div className="frame">
          <div className="poster" aria-hidden />
          <HeroLights />
          <div className="ob-holds">
            <span>Can hold:</span>
            <div className="win">
              <div className="ob-run" style={{ ["--dur" as string]: "48s" }}>
                {[0, 1].map((k) => (
                  <ul key={k} className="flex" aria-hidden={k === 1}>
                    {[...ASSETS, ...ASSETS].map((a, i) => (
                      <li key={i} aria-hidden={i >= ASSETS.length}>
                        {a.name} <i>{String((i % ASSETS.length) + 1).padStart(2, "0")}</i>
                      </li>
                    ))}
                  </ul>
                ))}
              </div>
            </div>
          </div>
        </div>
        <div className="copy">
          <div>
            <h1 className="ob-display">
              Trade from a <em className="block md:inline">Private Balance</em>
            </h1>
            <p className="ob-lede mt-2 max-w-[1000px] text-white/75">Stock tokens on Robinhood Chain, held as notes only your keys can spend and traded through one shared account.</p>
          </div>
          <a href="#about" className="ob-down" aria-label="Read on">
            <ArrowDown size={24} />
          </a>
        </div>
      </section>

      <div className="relative">
        <div className="ob-rails" aria-hidden />
        <section id="about" className="ob-text relative scroll-mt-10 pt-[120px] md:pt-[200px]">
          <span className="ob-tag" data-reveal>
            OBLUM
          </span>
          <p className="ob-h2 mt-6" data-reveal>
            OBLUM is a private balance for stock tokens on Robinhood Chain. Trades go through one shared account, so Uniswap sees that account. The wallet that sends the transaction stays public.
          </p>
        </section>

        <section className="ob-wrap ob-cards pt-20 md:pt-[112px]" aria-label="What it does">
          <div className="ob-bento">
            {CARDS.map(({ tag, title, body, Art, wide }, i) => (
              <article key={tag} className={`ob-card ${wide ? "wide" : ""}`} data-reveal="card" style={{ ["--i" as string]: i }}>
                <p className="ob-no">
                  <i>{String(i + 1).padStart(2, "0")}</i>
                  {tag}
                </p>
                <div className="art">
                  <Art />
                </div>
                <h2 className="ob-title">{title}</h2>
                <p className="ob-body mt-3 max-w-[720px]">{body}</p>
              </article>
            ))}
          </div>
        </section>
      </div>

      <section className="ob-text pt-24 md:pt-[200px]">
        <span className="ob-tag" data-reveal>
          Assets
        </span>
        <h2 className="ob-h2 mt-6" data-reveal>
          It is built for dollars, ether and five of Robinhood&apos;s own stock tokens, and it shows how many notes share each pool.
        </h2>
      </section>
      <div className="ob-marquee mt-16 md:mt-[120px]">
        <div className="ob-run" style={{ ["--dur" as string]: "76s" }}>
          {[0, 1].map((k) => (
            <ul key={k} aria-hidden={k === 1}>
              {[...ASSETS, ...ASSETS].map((a, i) => (
                <li key={i} aria-hidden={i >= ASSETS.length}>
                  <Link href={`/vault#${a.symbol}`} className="ob-asset" tabIndex={k || i >= ASSETS.length ? -1 : undefined}>
                    <span className="top block">
                      <img src={a.logo} alt="" width={56} height={56} />
                    </span>
                    <span className="ob-arrow">
                      <ArrowUpRight size={24} />
                    </span>
                    <span className="name">
                      {a.name} <i>{a.symbol}</i>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ))}
        </div>
      </div>

      <Scene />

      <section className="ob-text pt-10 lg:pt-0">
        <span className="ob-tag" data-reveal>
          Code
        </span>
        <h2 className="ob-h2 mt-6" data-reveal>
          The proofs come from <em>Privacy Pools</em>
        </h2>
        <p className="ob-lede mt-6" data-reveal>
          The circuits, their published keys and the note logic are open source work by 0xbow, used unchanged. What OBLUM adds is the shared account, the one-time addresses and the fees, and you can check a proof against the same verifier code yourself.
        </p>
        <div className="mt-6 flex flex-wrap gap-2.5" data-reveal>
          <Link href="/evidence" className="ob-pill">
            Evidence <ArrowUpRight size={16} />
          </Link>
          <Link href="/verify" className="ob-pill">
            Check a proof <ArrowUpRight size={16} />
          </Link>
        </div>
      </section>

      <section className="ob-wrap ob-cards pt-24 md:pt-[200px]" aria-label="Start">
        <div className="ob-cta">
          <Link href="/app" data-reveal style={{ ["--glow" as string]: "#abc7ff", ["--glow-o" as string]: 0.6 }}>
            <Clouds />
            <span className="flex items-start justify-between">
              <h3>
                Open your
                <br />
                private balance
              </h3>
              <span className="ob-arrow">
                <ArrowUpRight size={24} />
              </span>
            </span>
            <span className="max-w-[312px] text-[14px] leading-[18.2px] text-white/70">
              Make the keys in your browser and save the backup.
              <br />
              No sign-up.
            </span>
          </Link>
          <Link href="/vault" data-reveal style={{ ["--glow" as string]: "#fff", ["--glow-o" as string]: 0.3, ["--i" as string]: 1 }}>
            <Clouds />
            <span className="flex items-start justify-between">
              <h3>See the vault</h3>
              <span className="ob-arrow">
                <ArrowUpRight size={24} />
              </span>
            </span>
            <span className="max-w-[312px] text-[14px] leading-[18.2px] text-white/70">Totals per asset, notes sharing each pool, and what has been burned. Read from the chain.</span>
          </Link>
        </div>
      </section>

      <section className="ob-wrap pb-[160px] pt-24 md:pb-[240px] md:pt-[240px]" aria-label="Read before you use it">
        <div className="grid grid-cols-1 border-[var(--color-line)] md:grid-cols-[300px_minmax(0,1fr)] md:border-t">
          <div className="pb-8 md:pt-8">
            <svg className="ob-spin" width="72" height="72" viewBox="0 0 72 72" aria-hidden>
              <path d="M36 0c.6 24 2 31 11 34.500C50 35.400 58 35.700 72 36c-14 .3-22 .6-25 1.500C38 41 36.600 48 36 72c-.6-24-2-31-11-34.500C22 36.600 14 36.300 0 36c14-.3 22-.6 25-1.500C34 31 35.400 24 36 0Z" fill="#fff" />
            </svg>
          </div>
          <div>
            {NOTES.map((n) => (
              <Link key={n.href} href={n.href} className="ob-row" data-reveal>
                <h3 className="ob-h3">{n.title}</h3>
                <p className="ob-body mt-3">{n.body}</p>
              </Link>
            ))}
          </div>
        </div>
      </section>
      {depositsOpen() ? null : <StatusNote />}
    </>
  );
}
