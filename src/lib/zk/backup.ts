import { masterFromBytes, validMaster } from "./notes";

/*
 * Keys at rest and the backup file: AES-GCM under a key stretched from the password with PBKDF2-SHA-256 (600,000 rounds). The
 * browser stores the same encrypted form, so the plain master number exists only in memory while the app is unlocked.
 */
export const ROUNDS = 600_000;
export type Sealed = { kind: "oblum-notes"; v: 1; rounds: number; salt: string; iv: string; data: string; made: string };

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const un64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function keyFrom(password: string, salt: Uint8Array, rounds: number) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password.normalize("NFKC")), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations: rounds }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export function newMaster(): bigint {
  return masterFromBytes(crypto.getRandomValues(new Uint8Array(32)));
}

export async function seal(master: bigint, password: string): Promise<Sealed> {
  if (password.length < 10) throw new Error("Use at least 10 characters.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFrom(password, salt, ROUNDS);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv as BufferSource }, key, new TextEncoder().encode(master.toString(16).padStart(64, "0"))));
  return { kind: "oblum-notes", v: 1, rounds: ROUNDS, salt: b64(salt), iv: b64(iv), data: b64(data), made: new Date().toISOString().slice(0, 10) };
}

export async function unseal(sealed: unknown, password: string): Promise<bigint> {
  const s = sealed as Sealed;
  if (!s || s.kind !== "oblum-notes" || s.v !== 1 || typeof s.data !== "string" || !(s.rounds >= 100_000 && s.rounds <= 5_000_000)) throw new Error("This is not an OBLUM backup file.");
  let text: string;
  try {
    const key = await keyFrom(password, un64(s.salt), s.rounds);
    text = new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: un64(s.iv) as BufferSource }, key, un64(s.data) as BufferSource));
  } catch {
    throw new Error("The password does not open this file.");
  }
  const master = /^[0-9a-f]{64}$/.test(text) ? BigInt(`0x${text}`) : 0n;
  if (!validMaster(master)) throw new Error("The file opened but its content is damaged.");
  return master;
}
