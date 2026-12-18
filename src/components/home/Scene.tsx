"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, ArrowUpRight } from "@/components/site/Icons";
import { Cube, TileShape, type GlyphName } from "@/components/home/shapes";

const STEPS = [
  {
    name: "Deposit",
    text: [
      "You send USDG, WETH or a stock token to an address made for one deposit. The vault records it as a note: an amount, and a lock only your keys can open. The keys are made in your browser and stay there.",
      "The deposit itself is public: who sent it, how much and when. It joins the private set after a check that it does not come from a flagged address.",
    ],
  },
  {
    name: "Trade",
    text: [
      "Your browser proves that you own a note from the set, without saying which one. The shared account takes it, trades, and puts the result back as a new note, all in one transaction.",
      "Two opposite orders can be settled with each other at the Chainlink price if both traders allowed it. Everything else goes to Uniswap, with your minimum fixed inside the proof.",
    ],
  },
  {
    name: "Leave",
    text: [
      "You can send any part of a note to any address, and the proof does not say which deposit paid for it. How hard that is to guess depends on how many notes share the pool, so the site shows that number, also when it is small.",
      "If anything stops working, ragequit returns the note to its own exit address. It needs no operator, no price and nobody's permission.",
    ],
  },
];

/* 34 spheres between the tiles and the cubes: x, y, r. */
const BALLS: [number, number, number][] = [
  [34, 214, 10], [52, 262, 9], [66, 196, 7], [78, 236, 11], [86, 290, 7], [98, 180, 7], [112, 212, 10], [108, 260, 8], [124, 310, 15], [140, 234, 7],
  [146, 186, 12], [156, 276, 11], [172, 214, 10], [180, 316, 8], [186, 250, 8], [196, 166, 9], [206, 292, 7], [214, 222, 14], [222, 268, 10], [236, 190, 8],
  [244, 320, 11], [252, 238, 9], [262, 160, 15], [270, 288, 12], [284, 210, 10], [292, 256, 8], [304, 310, 8], [312, 182, 8], [326, 230, 9], [334, 278, 13],
  [348, 196, 7], [362, 246, 8], [384, 214, 11], [404, 268, 9],
];
const TILES: [number, GlyphName][] = [[114, "dollar"], [228, "stock"], [342, "ether"]];
const WIRES = [
  ["M100 92V196", "M128 92V150L146 162V186", "M116 92V232L124 244V296"],
  ["M214 92V140L196 152V160", "M228 92V208", "M242 92V126L270 142V276"],
  ["M328 92V120L262 146V150", "M342 92V168L326 180V222", "M356 92V150L384 168V204"],
];
const PAIRS: [number, number][] = [[7, 11], [17, 18], [22, 27], [3, 6], [28, 31], [12, 14]];
const DROPS: [string, number][] = [["M124 326V380L114 388V424", 114], ["M222 280V424", 228], ["M304 320V372L342 392V424", 342]];
const d = (n: number) => ({ ["--d" as string]: `${n}s` }) as React.CSSProperties;

export function Scene() {
  const [step, setStep] = useState(0);
  const root = useRef<HTMLDivElement>(null);

  // On wide screens the scroll position picks the step while the card is held in place; on phones the arrows do.
  useEffect(() => {
    const wide = matchMedia("(min-width: 1024px)");
    const onScroll = () => {
      const el = root.current;
      if (!el || !wide.matches) return;
      const r = el.getBoundingClientRect();
      const p = -r.top / Math.max(1, r.height - window.innerHeight);
      setStep(p < 0.34 ? 0 : p < 0.67 ? 1 : 2);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  function go(i: number) {
    const el = root.current;
    if (el && matchMedia("(min-width: 1024px)").matches) {
      const top = el.getBoundingClientRect().top + window.scrollY;
      window.scrollTo({ top: top + (el.offsetHeight - window.innerHeight) * [0.05, 0.5, 0.85][i], behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    } else setStep(i);
  }

  return (
    <section ref={root} className="ob-scene" aria-label="How it works">
      <div className="pin">
        <div className="ob-wrap ob-cards">
          <div className="relative" data-reveal>
            <svg className="ob-dial" style={{ transform: `rotate(${-120 * step}deg)` }} viewBox="0 0 328 328" fill="none" aria-hidden>
              <circle cx="164" cy="164" r="163" stroke="#fff" strokeOpacity=".2" />
              {Array.from({ length: 72 }, (_, i) => (i % 24 ? <path key={i} d="M318 164h6" stroke="#fff" strokeOpacity=".25" transform={`rotate(${i * 5} 164 164)`} /> : null))}
              {["A", "B", "C"].map((k, i) => (
                <g key={k} transform={`rotate(${i * 120} 164 164)`}>
                  <text x="299" y="168" fill="#fff" fillOpacity=".7" fontSize="12" fontFamily="var(--font-wide)" fontWeight="500" textAnchor="middle">
                    {k}
                  </text>
                  <path d="M311 164h13" stroke="#fff" strokeOpacity=".8" />
                </g>
              ))}
            </svg>
            <div className="ob-scenecard" data-step={step} data-testid="scene">
              <div className="left">
                <div className="head">
                  <svg className="ob-star" style={{ transform: `rotate(${step * 45}deg)` }} width="72" height="72" viewBox="0 0 72 72" aria-hidden>
                    <path d="M36 0l1 27 9-8-7 10 33 7-33 7 7 10-10-8-1 27-1-27-9 8 7-10-32-7 32-7-7-10 9 8z" fill="#fff" />
                  </svg>
                  <div className="ob-steps" role="group" aria-label="Steps">
                    {STEPS.map((s, i) => (
                      <button key={s.name} type="button" onClick={() => go(i)} aria-current={step === i ? "step" : undefined}>
                        <span className="k" aria-hidden>
                          <b>{"ABC"[i]}</b>
                          <ArrowRight size={16} />
                        </span>
                        {s.name}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="body flex flex-1 flex-col">
                  <div className="ob-scenetext">
                    {STEPS.map((s, i) => (
                      <div key={s.name} className={step === i ? "on" : ""} aria-hidden={step !== i}>
                        {s.text.map((t) => (
                          <p key={t}>{t}</p>
                        ))}
                      </div>
                    ))}
                  </div>
                  <div className="p-6 pt-2">
                    <Link href="/method" className="ob-pill sm">
                      Read the method <ArrowUpRight size={14} />
                    </Link>
                  </div>
                </div>
              </div>
              <div className="ob-sceneart">
                <span className="dot" aria-hidden />
                <svg viewBox="0 0 460 535" fill="none" aria-hidden>
                  <g className="sc-wire" stroke="#cfd9ee" strokeOpacity=".55">
                    {WIRES.flatMap((w, i) => w.map((p, k) => <path key={p} d={p} pathLength={1} style={d(i * 0.45 + k * 0.15)} />))}
                  </g>
                  {BALLS.map(([x, y, r], i) => {
                    const pair = PAIRS.findIndex((p) => p.includes(i));
                    return (
                      <g key={i} className="sc-ball">
                        <circle cx={x} cy={y} r={r} fill="url(#ball)" />
                        {pair >= 0 ? <circle className="lit" style={d(pair * 1)} cx={x} cy={y} r={r} fill={pair % 2 ? "url(#ball-blue)" : "url(#ball-white)"} /> : null}
                      </g>
                    );
                  })}
                  <g className="sc-link" strokeWidth="2.500" strokeLinecap="round">
                    {PAIRS.map(([a, b], i) => (
                      <path key={i} pathLength={1} style={d(i * 1)} d={`M${BALLS[a][0]} ${BALLS[a][1]}L${BALLS[b][0]} ${BALLS[b][1]}`} stroke={i % 2 ? "#abc7ff" : i === 2 ? "#f0b489" : "#fff"} />
                    ))}
                  </g>
                  <g className="sc-drop" stroke="#dfe8fb" strokeWidth="1.500">
                    {DROPS.map(([p], i) => (
                      <path key={p} d={p} pathLength={1} style={d(i * 2)} />
                    ))}
                  </g>
                  {TILES.map(([x, g], i) => (
                    <g key={g} className="sc-tile" transform={`translate(${x} 52)`}>
                      <TileShape glyph={g} top="url(#t-top)" side="#202020" ink="#fff" />
                      <g className="lit" style={d(i * 0.45)}>
                        <TileShape glyph={g} top="url(#t-lit)" side="#6f95e8" ink="#fff" />
                      </g>
                    </g>
                  ))}
                  {DROPS.map(([, x], i) => (
                    <g key={x} className="sc-cube">
                      <Cube x={x} y={466} r={42} tone="d" />
                      <g className="lit" style={d(i * 2)}>
                        <circle cx={x} cy="466" r="57" fill="url(#blue-halo)" stroke="#8db2ff" strokeWidth="1.500" />
                        <Cube x={x} y={466} r={42} tone="b" />
                      </g>
                    </g>
                  ))}
                </svg>
                <div className="arrows">
                  <button type="button" aria-label="Previous step" disabled={step === 0} onClick={() => setStep(step - 1)} className="rotate-180">
                    <ArrowRight size={16} />
                  </button>
                  <button type="button" aria-label="Next step" disabled={step === 2} onClick={() => setStep(step + 1)} data-testid="scene-next">
                    <ArrowRight size={16} />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
