import { Cube, Glyph, TileShape, type GlyphName } from "@/components/home/shapes";

const s = (d: number, extra: Record<string, string> = {}) => ({ ["--d" as string]: `${d}s`, ...extra }) as React.CSSProperties;

/** Many notes, one account: tiles take turns in front, light runs along a beam to the shared account. */
export function ArtShared() {
  const tiles: GlyphName[] = ["dollar", "stock", "ether"];
  return (
    <svg viewBox="0 0 480 240" fill="none" aria-hidden>
      {tiles.map((g, i) => (
        <g key={g} transform="translate(140 120)">
          <g className="a1-tile" style={s(-i * 3)}>
            <TileShape glyph={g} top="#1f1f1f" side="#171717" ink="#fff" />
          </g>
        </g>
      ))}
      <rect x="168" y="101" width="140" height="38" fill="url(#beam)" />
      {[106, 113, 120, 127, 134].map((y, i) => (
        <path key={y} className="a1-line" style={s(-i * 0.35)} d={`M172 ${y}H306`} stroke="#a9c5ff" strokeOpacity=".8" />
      ))}
      {[
        [110, 0],
        [130, -1.1],
        [119, -2.2],
      ].map(([y, d]) => (
        <circle key={y} className="a1-bit" style={s(d)} cx="186" cy={y} r="3.2" stroke="#8fb5ff" strokeWidth="1.5" />
      ))}
      {tiles.map((g, i) => (
        <g key={g} transform="translate(140 120)">
          <g className="a1-tile" style={s(-i * 3)}>
            <g className="front" style={s(-i * 3)}>
              <TileShape glyph={g} top="url(#t-front)" side="#5b5b5b" ink="#fff" />
            </g>
          </g>
        </g>
      ))}
      {[
        [363, 60, 17, 0],
        [400, 133, 12, -2],
        [374, 178, 23, -4],
        [420, 161, 5, -1],
      ].map(([x, y, r, d]) => (
        <circle key={x} className="a-float" style={s(d)} cx={x} cy={y} r={r} fill="url(#ball)" />
      ))}
      <circle cx="324" cy="120" r="66" fill="url(#halo)" />
      <circle cx="324" cy="120" r="38" fill="url(#orb)" stroke="#e8e8e8" strokeOpacity=".7" />
      <g transform="translate(324 120) scale(1.35)" color="#fff">
        <Glyph name="mark" />
      </g>
    </svg>
  );
}

/** The checked price holds still while the fills around it move. */
export function ArtPrice() {
  return (
    <svg viewBox="0 0 347 240" fill="none" aria-hidden>
      <g transform="translate(173 120)">
        <g className="a2-a">
          <path className="a2-trail" d="M-16 -18L70 -68L96 -22L12 26Z" fill="url(#trail)" />
          <Cube x={0} y={-30} r={30} />
        </g>
        <g className="a2-b">
          <Cube x={26} y={46} r={30} />
        </g>
        <Cube x={-26} y={0} r={30} tone="b" />
        <g transform="translate(-26 -15) matrix(.62 .36 -.62 .36 0 0)" color="#fff">
          <Glyph name="dollar" />
        </g>
      </g>
    </svg>
  );
}

/** What you hold passes behind a closed circle. */
export function ArtHeld() {
  return (
    <svg viewBox="0 0 347 240" fill="none" aria-hidden>
      <clipPath id="held">
        <circle cx="173" cy="120" r="56" />
      </clipPath>
      {[
        [104, "#1f222a", 0],
        [82, "#2a2b2e", -1.3],
      ].map(([r, f, d]) => (
        <circle key={r} className="a-box a3-ring" style={s(d as number)} cx="173" cy="120" r={r} fill={f as string} />
      ))}
      <circle className="a-box a3-ring" style={s(-2.4)} cx="173" cy="120" r="60" fill="url(#ring-in)" stroke="#5b86dd" strokeWidth="1.5" />
      <g clipPath="url(#held)">
        {(["ether", "dollar", "stock"] as GlyphName[]).map((g, i) => (
          <g key={g} className="a3-glyph" style={s(-i * 3)}>
            <g transform="translate(173 120) scale(2.3)" color="#f4f6fb">
              <Glyph name={g} />
            </g>
          </g>
        ))}
      </g>
    </svg>
  );
}

/** Orders move along one belt; the one that met its opposite carries a ring. */
export function ArtMatch() {
  return (
    <svg viewBox="0 0 347 240" fill="none" aria-hidden>
      <path d="M44 196L262 83M74 214L292 101" stroke="#fff" strokeOpacity=".22" />
      <path d="M44 196L262 83L292 101L74 214Z" fill="url(#fadeup)" opacity=".05" />
      {[1, 2, 3, 4, 0].map((i) => (
        <g key={i} className="a4-cube" style={s(-i * 2)}>
          <g transform="translate(76 176)">
            {i === 0 ? (
              <g className="a-box a4-ring">
                <circle r="38" fill="url(#blue-halo)" stroke="#8db2ff" strokeWidth="1.5" />
              </g>
            ) : null}
            <Cube x={0} y={0} r={25} tone={i === 0 ? "b" : "g"} />
          </g>
        </g>
      ))}
    </svg>
  );
}

/** Deposits that passed the check carry a tick. */
export function ArtSet() {
  const balls: [number, number, number | null][] = [
    [62, 122, null],
    [116, 88, 0],
    [186, 62, null],
    [160, 118, null],
    [226, 112, -2.6],
    [98, 176, null],
    [166, 182, -1.3],
    [232, 168, null],
  ];
  return (
    <svg viewBox="0 0 300 240" fill="none" aria-hidden>
      {balls.map(([x, y, on], i) => (
        <g key={i} className="a-float" style={s(-i * 1.7, { "--fx": `${(i % 3) * 5 - 5}px`, "--fy": `${i % 2 ? 7 : -8}px` })}>
          <circle cx={x} cy={y} r="16.500" fill="url(#ball)" />
          {on !== null ? (
            <g className="a5-on" style={s(on)}>
              <circle cx={x} cy={y} r="16.500" fill="url(#ball-blue)" />
              <path d={`M${x - 6} ${y + 0.5}l4 4 8-8.500`} stroke="#22375f" strokeWidth="2.600" strokeLinecap="round" strokeLinejoin="round" />
            </g>
          ) : null}
        </g>
      ))}
    </svg>
  );
}
