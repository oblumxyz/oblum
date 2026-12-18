/* The solids every drawing on the site is made of: cubes, tiles and spheres lit from above, drawn for OBLUM. */

/** Gradients shared by all drawings; rendered once per page. */
export function ShapeDefs() {
  const lin = (id: string, a: string, b: string, dir: [number, number, number, number] = [0, 0, 0, 1]) => (
    <linearGradient id={id} x1={dir[0]} y1={dir[1]} x2={dir[2]} y2={dir[3]}>
      <stop offset="0" stopColor={a} />
      <stop offset="1" stopColor={b} />
    </linearGradient>
  );
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden>
      <defs>
        {lin("g-top", "#6a6a6a", "#585858", [0, 0, 1, 1])}
        {lin("g-left", "#5c5c5c", "#333333")}
        {lin("g-right", "#4a4a4a", "#2a2a2a")}
        {lin("d-top", "#3a3a3a", "#333333", [0, 0, 1, 1])}
        {lin("d-left", "#303030", "#232323")}
        {lin("d-right", "#2a2a2a", "#1e1e1e")}
        {lin("b-top", "#b9cdfb", "#8fb0f6", [0, 0, 1, 1])}
        {lin("b-left", "#8db0f8", "#f1f4fb")}
        {lin("b-right", "#5f86da", "#c9d5ee")}
        {lin("t-top", "#4a4a4a", "#2c2c2c")}
        {lin("t-lit", "#e9f0ff", "#90b1f7")}
        {lin("t-front", "#c9c9c9", "#7d7d7d")}
        {lin("beam", "#31508f", "#4f7ee0", [0, 0, 1, 0])}
        {lin("fadeup", "#ffffff", "#ffffff00", [0, 1, 0, 0])}
        {lin("trail", "#8a8a8a", "#8a8a8a00", [0.1, 0.85, 0.72, 0.3])}
        <radialGradient id="ball" cx="0.5" cy="0.12" r="0.95">
          <stop offset="0" stopColor="#5c5c5c" />
          <stop offset="0.6" stopColor="#2e2e2e" />
          <stop offset="1" stopColor="#202020" />
        </radialGradient>
        <radialGradient id="ball-blue" cx="0.5" cy="0.1" r="1">
          <stop offset="0" stopColor="#dfe9ff" />
          <stop offset="0.45" stopColor="#8fb0f2" />
          <stop offset="1" stopColor="#3d5c9e" />
        </radialGradient>
        <radialGradient id="ball-white" cx="0.5" cy="0.1" r="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.5" stopColor="#b9b9b9" />
          <stop offset="1" stopColor="#5a5a5a" />
        </radialGradient>
        <radialGradient id="orb" cx="0.5" cy="0.35" r="0.65">
          <stop offset="0" stopColor="#4c4c4c" />
          <stop offset="0.7" stopColor="#6f6f6f" />
          <stop offset="1" stopColor="#d4d4d4" />
        </radialGradient>
        <radialGradient id="halo" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0.5" stopColor="#ffffff" stopOpacity="0.5" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="ring-in" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#1b2130" />
          <stop offset="1" stopColor="#2c4270" />
        </radialGradient>
        <radialGradient id="blue-halo" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#7ea3f4" stopOpacity="0.75" />
          <stop offset="1" stopColor="#3f66b8" stopOpacity="0.55" />
        </radialGradient>
      </defs>
    </svg>
  );
}

/** A cube seen from a corner; r is its edge. */
export function Cube({ x, y, r, tone = "g" }: { x: number; y: number; r: number; tone?: "g" | "d" | "b" }) {
  const w = r * 0.866;
  const h = r / 2;
  return (
    <g transform={`translate(${x} ${y})`} strokeLinejoin="round" strokeWidth="1">
      <path d={`M0 ${-r}L${w} ${-h}L0 0L${-w} ${-h}Z`} fill={`url(#${tone}-top)`} stroke={`url(#${tone}-top)`} />
      <path d={`M${-w} ${-h}L0 0V${r}L${-w} ${h}Z`} fill={`url(#${tone}-left)`} stroke={`url(#${tone}-left)`} />
      <path d={`M${w} ${-h}L0 0V${r}L${w} ${h}Z`} fill={`url(#${tone}-right)`} stroke={`url(#${tone}-right)`} />
    </g>
  );
}

export type GlyphName = "dollar" | "ether" | "stock" | "mark";
/** Small signs on tiles and in the ring: a dollar, ether's diamond, a price line, the OBLUM ring. Centred, 24 units high. */
export function Glyph({ name }: { name: GlyphName }) {
  if (name === "dollar") return <path d="M1.2-12v2.300c3 .4 5 2.100 5.300 4.700H3.400C3.100-6.500 1.900-7.300 0-7.300c-2 0-3.300.9-3.300 2.400 0 1.400 1.100 2 3.700 2.600C4.200-1.500 6.800-.4 6.800 3.200c0 3-2.200 5-5.600 5.400V12h-2.400V8.600C-4.700 8.200-6.700 6.200-6.900 3.100h3.200C-3.500 4.900-2.200 5.900 0 5.900c2.100 0 3.500-.9 3.500-2.500S2.400 1.200-.4.600C-4.100-.3-6.500-1.500-6.500-4.700c0-2.700 2.100-4.600 5.300-5V-12Z" fill="currentColor" />;
  if (name === "ether") return <path d="M0-12L7.300.2 0 4.400-7.300.2ZM0 12L-7.300 1.900 0 6.100 7.300 1.900Z" fill="currentColor" />;
  if (name === "stock") return <path d="M-11 6L-4.500-2 1 3 11-8M11-8H4.600M11-8V-1.600" fill="none" stroke="currentColor" strokeWidth="2.800" strokeLinecap="round" strokeLinejoin="round" />;
  return <path transform="translate(-12 -12) scale(.24)" fillRule="evenodd" d="M50 0C22.400 0 0 22.400 0 50s22.400 50 50 50 50-22.400 50-50S77.600 0 50 0Zm0 4.200c16.900 0 28.400 19.600 28.400 45.800S66.900 95.800 50 95.800 21.600 76.200 21.600 50 33.100 4.200 50 4.200ZM33.500 47.400h33v5.200h-33Z" fill="currentColor" />;
}

/** A thin square tile lying flat, with a sign on it. */
export function TileShape({ glyph, top, side, ink }: { glyph: GlyphName; top: string; side: string; ink: string }) {
  return (
    <g strokeLinejoin="round">
      <path d="M0-17L41 6V14L0 37L-41 14V6Z" fill={side} stroke={side} strokeWidth="12" transform="translate(0 -4)" />
      <path d="M0-24L41 0L0 24L-41 0Z" fill={top} stroke={top} strokeWidth="12" />
      <g transform="matrix(.75 .43 -.75 .43 0 0)" color={ink}>
        <Glyph name={glyph} />
      </g>
    </g>
  );
}
