import Link from "next/link";
import { Block, PageHero, Rows } from "@/components/site/PageHero";
import { statusSentence } from "@/config/contracts";
import { RELAYER_LIVE } from "@/lib/copy";
import { pageMeta } from "@/lib/seo";

export const metadata = pageMeta({ path: "/method", title: "Method | OBLUM", description: "How OBLUM notes, proofs, the shared account and matching work, what stays public, and how funds can be lost." });

export default function MethodPage() {
  return (
    <>
      <PageHero title={<>How it <em>works</em></>} lede={`Notes, one shared account, and a proof in between. ${statusSentence()}`} />
      <Block title="A trade, step by step">
        <Rows
          items={[
            { title: "Keys", body: "Your browser picks one random number and derives every note secret from it. It is stored encrypted with your password, and the app asks you to save a backup file before the first deposit." },
            { title: "Deposit", body: "You send an asset to its pool, from your wallet or through a one-time address. The pool records a commitment: a hash of the amount, a label for this deposit, and a lock only your secrets open. The address that paid and the amount are public." },
            { title: "Check", body: "The publisher checks who paid and adds the deposit's label to the private set. For a one-time address it checks everyone who sent tokens to it. Money that came through another contract waits until a person has looked at it. Until then the note cannot trade or leave privately, and its exit address can take it back." },
            { title: "Trade", body: "Your browser proves: I own a note in this pool, its label is in the private set, it was not spent before, and I want exactly this order. The order fixes the asset, your minimum, the new note and the deadline; changing any of it breaks the proof. The executor contract swaps on Uniswap v3 and puts the result back as a new note." },
            { title: "Leave", body: "The same kind of proof pays any address you name, for a 0.5% fee. Or a ragequit, which needs no check by anyone, gives the whole note to its exit address in public: free for an original deposit, 0.5% for a note that came out of a trade." },
          ]}
        />
      </Block>
      <Block title="The shared account and matching">
        <Rows
          items={[
            { title: "One account", body: "Uniswap only ever trades with the executor contract. It holds nothing between transactions." },
            { title: "A price band", body: "A fill more than 3% away from the Chainlink price is refused, whatever the order says. The lower side protects the trader. The upper side keeps unchecked money out, because the result of a trade joins the private set at once. Only one named Uniswap pool per asset can be used. Prices older than 25 hours are refused as well, so stock trades stop for part of every weekend and on market holidays. Withdrawing and ragequit need no price." },
            { title: "Matching", body: "Two opposite orders can settle with each other at the Chainlink price, and only the difference goes to Uniswap. Both traders must have allowed it inside their proofs. The price must be under an hour old, the stock market open, and the pool's ten-minute average within 1%. On a quiet day that is often not the case, and the order simply swaps. The dollar feed moves only daily and is allowed to be 25 hours old." },
          ]}
        />
      </Block>
      <Block id="public" title="What everyone can still see">
        <Rows
          items={[
            { title: "Every deposit and every withdrawal", body: "Address, asset, amount and time." },
            { title: "Every trade", body: "Both assets, both amounts and the time, but not whose note paid." },
            { title: "Who sent the transaction", body: "If your wallet sends the trade, your wallet is on it. " + (RELAYER_LIVE ? "The relayer the app offers hides that." : "A relayer hides that, and OBLUM does not run one yet.") + " Without it, use a fresh wallet that never touched your deposits; whoever funds that wallet is visible as well." },
            { title: "Patterns", body: <>Deposit 173.21 USDG and withdraw 172.34 an hour later and anyone can connect the two. Round amounts, time and a busy pool help. The number of notes in each pool is on the <Link className="ob-link" href="/vault">Vault page</Link>.</> },
          ]}
        />
      </Block>
      <Block id="server" title="What this website and its RPC provider can see">
        <Rows
          items={[
            { title: "Not which notes are yours", body: "Your browser downloads the same list of every public note event as everybody else and picks out your own notes itself. One-time addresses are computed in the browser too. No request names a list of your notes." },
            { title: "Your IP address and the time", body: "Of every request, like any website. This site passes chain reads on to an RPC provider, which then sees the read but this server's address. If this server does not answer, your browser asks a public RPC directly, and that one sees your IP address." },
            { title: "A one-time address you check", body: "Pressing Check asks for the balance of that single address. Each is asked alone and never together with your wallet, yet two checks from one IP address within minutes can still be connected." },
            { title: "A transaction you are about to send", body: "It is tried against the chain first, so the relay sees the order, its sender and your IP address a few seconds before it is public. The same holds for the gas check and for waiting for its receipt. A ragequit by a note's own exit key is also sent through this site." },
            { title: "Your wallet address", body: "Its balance and its token allowance are read while it is connected, in requests of their own." },
          ]}
        />
      </Block>
      <Block id="copies" title="If somebody copies your note number">
        <Rows
          items={[
            { title: "It can happen", body: "The lock of a note is visible in a pending deposit, so a stranger can deposit their own money under the same lock, before or after you. We let it happen on purpose: refusing a used lock would let that stranger make your deposit fail." },
            { title: "It cannot take your funds", body: "Opening either note needs your secret, which is not in the transaction. The stranger can neither spend nor ragequit theirs. Your own note can still be withdrawn or ragequit in full." },
            { title: "Only one of the two can be spent", body: "They share one lock that opens once. So the app picks the note that matches your own record, then your exit address, and only without both the larger one. It shows the other as not spendable and never adds it to your balance." },
            { title: "Never use a number twice yourself", body: "That would lock your own money. The app writes each number down before it sends, skips numbers of orders that never landed, and refuses one that is already on the chain." },
          ]}
        />
      </Block>
      <div className="pb-[120px] md:pb-[200px]">
        <Block id="losses" title="How funds can be lost">
          <Rows
            items={[
              { title: "A bug", body: "In these contracts, in the circuits or in the browser code. The circuits and note logic are published work by 0xbow with a public key ceremony; the shared account, the one-time addresses and the fee contracts are new. Limits start at about 500 dollars per deposit." },
              { title: "A lost backup", body: "Without the file or its password there is no way to a note. A ragequit needs the same secrets. Nobody can reset it." },
              { title: "The issuer of a token", body: "Robinhood's stock tokens can be paused, blocked for an address, or destroyed by their issuer; USDG can be frozen. If that happens to a pool, its notes are worth what the pool still holds." },
              { title: "A bad moment", body: "A trade gets the Uniswap price at that second, at worst your own minimum." },
              { title: "A stolen or shared secret", body: "Whoever has the backup file and the password has the notes. A website that pretends to be this one could ask for both." },
            ]}
          />
        </Block>
      </div>
    </>
  );
}
