"use client";

import { useEffect, useRef } from "react";
import { MARK, WORDMARK } from "@/config/letters";

/*
 * The hero wall: light tubes slide along it on their own rows, blue from the left and warm from the right, and the lettering
 * hangs in front and throws soft shadows. One fragment shader, no library. The light of a tube has a closed form (a line of
 * small lamps close to a wall), which gives the glow above and below it and the dark line past its ends.
 */

type Tube = { y: number; len: number; from: number; to: number; start: number; span: number; warm: number };

/** Seconds for one full cycle; every tube enters and leaves outside the frame, so the loop has no seam. */
const LOOP = 21;
const TUBES: Tube[] = [
  { y: 0.243, len: 0.226, from: 0.3, to: 1.3, start: -1.2, span: 17, warm: 0 },
  { y: 0.115, len: 0.222, from: 1.2, to: -0.3, start: 1.6, span: 15, warm: 1 },
  { y: 0.71, len: 0.15, from: -0.2, to: 1.25, start: 2.4, span: 18, warm: 1 },
  { y: 0.872, len: 0.222, from: 1.25, to: -0.25, start: 3.0, span: 19, warm: 0 },
  { y: 0.755, len: 0.254, from: -0.25, to: 1.28, start: 4.4, span: 19, warm: 0 },
  { y: 0.302, len: 0.226, from: 1.25, to: -0.28, start: 6.0, span: 19, warm: 1 },
  { y: 0.054, len: 0.135, from: -0.15, to: 1.2, start: 8.0, span: 18, warm: 0 },
  { y: 0.83, len: 0.15, from: -0.2, to: 1.25, start: 10.5, span: 19, warm: 1 },
];

const VERT = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";
const FRAG = `
precision highp float;
uniform vec2 uRes; uniform float uTime; uniform sampler2D uMask; uniform vec4 uBox;
uniform vec4 uTube[8]; uniform float uOn[8];
float hash(vec2 q){return fract(sin(dot(q,vec2(12.9898,78.233)))*43758.5453);}
vec4 mask(vec2 px){vec2 u=(px-uBox.xy)/uBox.zw; if(u.x<0.||u.y<0.||u.x>1.||u.y>1.) return vec4(0.); return texture2D(uMask,u);}
void main(){
  vec2 px=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);
  float k=720./uRes.y;                      // work in the units of a 720px high frame
  vec3 col=vec3(.046,.048,.054);
  vec3 cool=vec3(.70,.86,1.06), warm=vec3(1.10,.70,.43);
  float core=0.; vec3 coreCol=vec3(0.);
  for(int i=0;i<8;i++){
    float on=uOn[i]; if(on<=.001) continue;
    vec4 t=uTube[i]; vec2 d=(px-t.xy)*k; float h=t.z*k;
    float dy=abs(d.y), a=d.x+h, b=d.x-h, q=dy*dy+9.;
    float e=.5*(a/sqrt(a*a+q)-b/sqrt(b*b+q));      // share of the tube this point of the wall sees
    e*=.30*exp(-dy/34.)+.98/(1.+pow(dy/150.,1.6)); // close glow plus the long fall-off along the wall
    e*=smoothstep(-.5,7.,dy)*.25+.75;
    // shadow of the lettering: look from the wall towards the tube, more blurred the further away the tube is
    vec2 near=vec2(clamp(px.x,t.x-t.z,t.x+t.z),t.y); vec2 dir=near-px; float dist=length(dir)*k;
    vec2 off=dir*min(.16,26./max(dist,1.));
    float s=mix(mask(px+off).g,mask(px+off*1.9).b,smoothstep(60.,330.,dist));
    vec3 c=mix(cool,warm,t.w);
    col+=c*e*on*(1.-.88*s);
    float in1=smoothstep(h+1.5,h-1.5,abs(d.x));
    float ln=in1*smoothstep(3.6,1.5,dy);
    core=max(core,ln*on); coreCol=mix(coreCol,mix(vec3(.84,.92,1.),vec3(1.,.84,.71),t.w),step(.001,ln));
  }
  col=col/(1.+col*.38); col=mix(vec3(dot(col,vec3(.3,.5,.2))),col,.92);
  vec4 m=mask(px);
  col=mix(col,coreCol,core*.93);
  float mid=1.-.32*exp(-pow((px.y-uBox.y-uBox.w*.5)/(uBox.w*.09),2.));
  col=mix(col,vec3(.018,.02,.025)+col*.06*(1.-mid),m.r*mid);
  vec2 v=px/uRes-.5; col*=1.-.42*dot(v,v);
  col+=(hash(px+fract(uTime)*61.)-.5)*.022;
  gl_FragColor=vec4(col,1.);
}`;

/** Lettering in three channels: sharp (r), soft (g), very soft (b). */
function makeMask(small: boolean): HTMLCanvasElement {
  const pad = 60;
  const w = small ? MARK.width : WORDMARK.width;
  const s = small ? 3.4 : 1.9;
  const layers = [0, 7, 22].map((blur) => {
    const c = document.createElement("canvas");
    c.width = Math.round((w + pad * 2) * s);
    c.height = Math.round((100 + pad * 2) * s);
    const g = c.getContext("2d", { willReadFrequently: true })!;
    if (blur) g.filter = `blur(${(blur * s) / 1.9}px)`;
    g.fillStyle = "#fff";
    g.setTransform(s, 0, 0, s, pad * s, pad * s);
    if (small) g.fill(new Path2D(MARK.path), "evenodd");
    else
      for (const l of WORDMARK.letters) {
        g.setTransform(s, 0, 0, s, (pad + l.x) * s, pad * s);
        g.fill(new Path2D(l.d), "evenodd");
      }
    return c;
  });
  const out = layers[0];
  const g = out.getContext("2d")!;
  const d = layers.map((c) => c.getContext("2d")!.getImageData(0, 0, out.width, out.height).data);
  const img = g.createImageData(out.width, out.height);
  for (let i = 0; i < img.data.length; i += 4) {
    img.data[i] = d[0][i + 3];
    img.data[i + 1] = d[1][i + 3];
    img.data[i + 2] = d[2][i + 3];
    img.data[i + 3] = 255;
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.putImageData(img, 0, 0);
  return out;
}

export function HeroLights() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const gl = canvas.getContext("webgl", { antialias: false, alpha: false, powerPreference: "low-power" });
    if (!gl) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const shader = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.bindAttribLocation(prog, 0, "p");
    gl.vertexAttribPointer(gl.getAttribLocation(prog, "p"), 2, gl.FLOAT, false, 0, 0);
    const u = (n: string) => gl.getUniformLocation(prog, n);
    const loc = { res: u("uRes"), time: u("uTime"), box: u("uBox"), tube: u("uTube"), on: u("uOn") };
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v);

    let small: boolean | null = null;
    let W = 0;
    let H = 0;
    const size = () => {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      W = canvas.width = Math.max(2, Math.round(r.width * dpr));
      H = canvas.height = Math.max(2, Math.round(r.height * dpr));
      gl.viewport(0, 0, W, H);
      const sm = r.width < 700;
      if (sm !== small) {
        small = sm;
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, makeMask(sm));
      }
      // The lettering is 46.6% of the frame wide (the mark on phones 26%), centred a little above the middle.
      const w = sm ? MARK.width : WORDMARK.width;
      const scale = (W * (sm ? 0.27 : 0.466)) / w;
      const pad = 60 * scale;
      gl.uniform2f(loc.res, W, H);
      gl.uniform4f(loc.box, (W - w * scale) / 2 - pad, H * 0.5 - 50 * scale - pad, w * scale + pad * 2, 100 * scale + pad * 2);
    };

    const tube = new Float32Array(32);
    const on = new Float32Array(8);
    const draw = (t: number) => {
      TUBES.forEach((b, i) => {
        // A tube is on its way for `span` seconds of each loop, then dark until the next one.
        const since = t - b.start;
        const a = since % LOOP;
        const age = since >= 0 && a <= b.span ? a : -1;
        const phone = small ? 1.9 : 1;
        const p = age < 0 ? 0 : age / b.span;
        tube[i * 4] = (b.from + (b.to - b.from) * p) * W;
        tube[i * 4 + 1] = b.y * H;
        tube[i * 4 + 2] = (b.len * W * phone) / 2;
        tube[i * 4 + 3] = b.warm;
        // Switching on: a short double flicker, then steady.
        const f = age < 0 ? 0 : age < 0.09 ? 0.7 : age < 0.17 ? 0.15 : age < 0.26 ? 0.85 : age < 0.33 ? 0.5 : 1;
        on[i] = age < 0 ? 0 : f * Math.min(1, Math.max(0, (b.span - age) / 0.6));
      });
      gl.uniform4fv(loc.tube, tube);
      gl.uniform1fv(loc.on, on);
      gl.uniform1f(loc.time, t);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    size();
    canvas.dataset.ready = "1";
    let raf = 0;
    let visible = true;
    let clock = still ? 12.6 : 0;
    let last = 0;
    const tick = (now: number) => {
      raf = 0;
      clock += last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      draw(clock);
      if (visible && !document.hidden) raf = requestAnimationFrame(tick);
    };
    const wake = () => {
      if (still || raf || !visible || document.hidden) return;
      last = 0;
      raf = requestAnimationFrame(tick);
    };
    const ro = new ResizeObserver(() => {
      size();
      draw(clock);
    });
    ro.observe(canvas);
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      wake();
    });
    io.observe(canvas);
    document.addEventListener("visibilitychange", wake);
    draw(clock);
    wake();
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", wake);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
  }, []);
  return <canvas ref={ref} className="ob-lights" aria-hidden />;
}
