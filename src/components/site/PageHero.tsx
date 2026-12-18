/* Inner-page hero: the light wall of the home page in a lower frame, drawn with CSS only (two tubes drifting past each other). */
const TUBES = [
  { top: "26%", w: 260, warm: false, from: "-20vw", to: "104vw", dur: "38s", d: "-12s" },
  { top: "91%", w: 320, warm: true, from: "104vw", to: "-30vw", dur: "46s", d: "-8s" },
  { top: "12%", w: 200, warm: true, from: "104vw", to: "-20vw", dur: "52s", d: "-34s" },
];

export function PageHero({ title, lede, eyebrow, children }: { title: React.ReactNode; lede?: React.ReactNode; eyebrow?: string; children?: React.ReactNode }) {
  return (
    <section className="ob-pagehero">
      <div aria-hidden>
        {TUBES.map((t, i) => {
          const c = t.warm ? "240 160 100" : "130 165 230";
          return (
            <span
              key={i}
              className="ob-tube"
              style={{ top: t.top, width: t.w, background: t.warm ? "#ffd9bd" : "#dbe6ff", boxShadow: `0 0 18px rgb(${c} / .9), 0 -34px 110px 26px rgb(${c} / .34), 0 34px 110px 26px rgb(${c} / .34)`, ["--from" as string]: t.from, ["--to" as string]: t.to, ["--dur" as string]: t.dur, ["--d" as string]: t.d }}
            />
          );
        })}
        <div className="absolute inset-0 bg-[linear-gradient(90deg,rgb(13_14_16/.82),rgb(13_14_16/.35)_60%,rgb(13_14_16/.1))]" />
      </div>
      <div className="relative mx-auto max-w-[1248px] px-5 pb-12 pt-[120px] md:px-6 md:pb-16 md:pt-[176px]">
        {eyebrow ? <span className="ob-tag">{eyebrow}</span> : null}
        <h1 className={`ob-display max-w-[900px] ${eyebrow ? "mt-6" : ""}`}>{title}</h1>
        {lede ? <p className="ob-lede mt-4 max-w-[720px] text-white/75">{lede}</p> : null}
        {children ? <div className="mt-8">{children}</div> : null}
      </div>
    </section>
  );
}

export function Block({ id, title, children, tag }: { id?: string; title: React.ReactNode; children: React.ReactNode; tag?: string }) {
  return (
    <section id={id} className="ob-wrap scroll-mt-24 pt-20 md:pt-[120px]">
      <div data-reveal>
        {tag ? <span className="ob-tag mb-6">{tag}</span> : null}
        <h2 className="ob-h2 max-w-[880px]">{title}</h2>
      </div>
      <div className="mt-8" data-reveal>
        {children}
      </div>
    </section>
  );
}

/** Hairline list: a serif line and a paragraph, the same row as the home page's last section. */
export function Rows({ items }: { items: { title: React.ReactNode; body: React.ReactNode }[] }) {
  return (
    <div className="border-t border-[var(--color-line)]">
      {items.map((r, i) => (
        <div key={i} className="ob-row">
          <h3 className="ob-h3">{r.title}</h3>
          <div className="ob-body mt-3 max-w-[820px]">{r.body}</div>
        </div>
      ))}
    </div>
  );
}
