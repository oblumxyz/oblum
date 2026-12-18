/*
 * The publisher's decision about one deposit, without any chain access, so it can be tested.
 *
 * The address a deposit names as its payer is not always where the money came from: a one-time address is a contract that anybody can
 * send tokens to. So for those every transfer into the address is looked at, and the transfers found must cover the amount. Money
 * that passed through any other contract has no known source here and waits for a person.
 */
export type Transfer = { from: string; amount: bigint; block: number; log: number };
export type Deposit = { label: string; payer: string; exit: string; amount: bigint; block: number; log: number };
export type Known = {
  blocked: Set<string>;
  /** Labels the operator has looked at by hand. Only lifts "hold", never a blocked address. */
  reviewed: Set<string>;
  /** Addresses our own factory opened. Read from its events, so a look-alike contract is not in here. */
  oneTime: Set<string>;
  /** Paid out by the vault: that money left an approved note. */
  vault: string;
  isContract: (address: string) => Promise<boolean>;
  /** Every transfer of the asset into the address. */
  into: (address: string) => Promise<Transfer[]>;
};
export type Verdict = { act: "add" | "skip" | "hold"; why: string };

const ZERO = "0x0000000000000000000000000000000000000000";

export async function screen(d: Deposit, k: Known): Promise<Verdict> {
  const payer = d.payer.toLowerCase();
  if (k.blocked.has(payer) || k.blocked.has(d.exit.toLowerCase())) return { act: "skip", why: "paid by a blocked address" };
  const hold = (why: string): Verdict => (k.reviewed.has(d.label) ? { act: "add", why: `reviewed by hand: ${why}` } : { act: "hold", why });

  if (!k.oneTime.has(payer)) return (await k.isContract(payer)) ? hold("paid by a contract, the source is not known") : { act: "add", why: "" };

  // Later transfers are not part of this note; the exit address can take them back.
  const funds = (await k.into(payer)).filter((t) => t.amount > 0n && (t.block < d.block || (t.block === d.block && t.log < d.log)));
  if (funds.some((t) => k.blocked.has(t.from.toLowerCase()))) return { act: "skip", why: "a blocked address sent money to this one-time address" };
  if (funds.reduce((s, t) => s + t.amount, 0n) < d.amount) return hold("not every transfer into this one-time address was found");
  for (const from of new Set(funds.map((t) => t.from.toLowerCase()))) {
    if (from === k.vault.toLowerCase()) continue;
    if (from === ZERO || (await k.isContract(from))) return hold("a contract sent money to this one-time address, the source is not known");
  }
  return { act: "add", why: "" };
}

/** Code at an address means a contract, except for the short marker of a wallet that borrows code for its own key (EIP-7702). */
export const codeIsContract = (code: string) => code.length > 2 && !/^0xef0100[0-9a-f]{40}$/i.test(code);
