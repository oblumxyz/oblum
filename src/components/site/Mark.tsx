import { MARK, WORDMARK } from "@/config/letters";

export function Mark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" fill="currentColor" aria-hidden className={className}>
      <path d={MARK.path} fillRule="evenodd" />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <svg viewBox={`0 -1.5 ${WORDMARK.width} 103`} fill="currentColor" role="img" aria-label="OBLUM" className={className}>
      {WORDMARK.letters.map((l) => (
        <path key={l.x} d={l.d} transform={`translate(${l.x})`} fillRule="evenodd" />
      ))}
    </svg>
  );
}
