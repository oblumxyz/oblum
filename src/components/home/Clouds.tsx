"use client";

import { useEffect, useRef } from "react";

/* Slow clouds behind the two large cards: layered value noise in a small canvas, stretched by CSS. Paused when out of view. */
const FRAG = `
precision mediump float; uniform vec2 r; uniform float t;
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=a*n(p);p=p*2.03+vec2(1.7,9.2);a*=.5;}return v;}
void main(){vec2 u=gl_FragCoord.xy/r.y*2.6;float a=fbm(u+vec2(t*.035,t*.012));float c=fbm(u*1.3+a*1.6-vec2(t*.02,0.));
float v=smoothstep(.36,.86,c);float y=gl_FragCoord.y/r.y;gl_FragColor=vec4(vec3(v*(.30+.35*(1.-y))),1.);}`;

export function Clouds() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const gl = c.getContext("webgl", { antialias: false, alpha: false, powerPreference: "low-power" });
    if (!gl) return;
    const sh = (k: number, s: string) => {
      const o = gl.createShader(k)!;
      gl.shaderSource(o, s);
      gl.compileShader(o);
      return o;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}"));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return;
    gl.useProgram(p);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const at = gl.getAttribLocation(p, "p");
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
    const b = c.getBoundingClientRect();
    c.width = Math.max(2, Math.round(b.width / 2));
    c.height = Math.max(2, Math.round(b.height / 2));
    gl.viewport(0, 0, c.width, c.height);
    gl.uniform2f(gl.getUniformLocation(p, "r"), c.width, c.height);
    const ut = gl.getUniformLocation(p, "t");
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let seen = false;
    let skip = 0;
    const draw = (now: number) => {
      raf = 0;
      if (skip++ % 2 === 0) {
        gl.uniform1f(ut, 40 + now / 1000);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      if (seen && !still && !document.hidden) raf = requestAnimationFrame(draw);
    };
    draw(0);
    const wake = () => {
      if (!raf && seen && !still && !document.hidden) raf = requestAnimationFrame(draw);
    };
    const io = new IntersectionObserver(([e]) => {
      seen = e.isIntersecting;
      wake();
    });
    io.observe(c);
    document.addEventListener("visibilitychange", wake);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      document.removeEventListener("visibilitychange", wake);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
  }, []);
  return <canvas ref={ref} className="ob-clouds" aria-hidden />;
}
