import { Block, PageHero } from "@/components/site/PageHero";
import { ASSETS, SWAP_ROUTER } from "@/config/assets";
import { explorerAddress, explorerTx } from "@/config/brand";
import { CONTRACTS, CONTRACT_LIST, EVIDENCE_TXS, POSEIDON, contractsLive } from "@/config/contracts";
import { LIMITS } from "@/lib/copy";
import sums from "@/lib/contracts/sums.json";
import { ZK_FILES } from "@/lib/zk/prove";
import { pageMeta } from "@/lib/seo";

export const metadata = pageMeta({ path: "/evidence", title: "Evidence | OBLUM", description: "Addresses, code hashes, proving files and token sources behind OBLUM, and what it does not claim." });

const Addr = ({ a }: { a: string }) => (
  <a className="ob-link ob-mono" href={explorerAddress(a)} target="_blank" rel="noreferrer">
    {a}
  </a>
);

export default function EvidencePage() {
  const live = contractsLive();
  const contracts = [
    ...CONTRACT_LIST.map((c) => ({ name: c.name as string, what: c.what, at: CONTRACTS[c.key] as string, sum: (sums as Record<string, string>)[c.name] })),
    ...ASSETS.map((a, i) => ({ name: `OblumPool, ${a.symbol}`, what: `The pool for ${a.name} notes.`, at: (CONTRACTS.pools[a.symbol] ?? "") as string, sum: i ? "" : sums.OblumPool })),
  ];
  return (
    <>
      <PageHero title={<>Nothing to <em>take on trust</em></>} lede="Every address, file and source the site relies on, so you can compare them yourself." />
      <Block title="OBLUM's contracts">
        <p className="ob-body max-w-[820px]">{live ? "Live on Robinhood Chain since 21 December 2026, with the source verified on Blockscout. The numbers under the names are the sha256 of the creation code in the public repository. Its script, npm run verify-deployment, compares the code on the chain with it." : "Not deployed yet. The numbers below are the sha256 of the creation code in the repository; the deployed code can be compared with it later."}</p>
        <ul className="ob-list mt-6" data-testid="contracts">
          {contracts.map((c) => (
            <li key={c.name} className="grid grid-cols-1 gap-2 py-5 md:grid-cols-[340px_minmax(0,1fr)] md:gap-8">
              <div>
                <p className="ob-title">{c.name}</p>
                <p className="ob-body mt-1">{c.what}</p>
              </div>
              <div className="grid content-center gap-1.5">
                {c.at ? <Addr a={c.at} /> : <span className="ob-body">No address yet</span>}
                {c.sum ? <span className="ob-mono text-[var(--color-faint)]">{c.sum}</span> : null}
              </div>
            </li>
          ))}
        </ul>
      </Block>
      <Block title="Transactions by the team">
        {EVIDENCE_TXS.length === 0 ? <p className="ob-body">None yet. No deposit, trade or withdrawal has been made by the team. The first ones will be listed here.</p> : null}
        <ul className="ob-list">
          {EVIDENCE_TXS.map((t) => (
            <li key={t.hash} className="grid gap-1 py-4">
              <span>{t.what}</span>
              <a className="ob-link ob-mono" href={explorerTx(t.hash)} target="_blank" rel="noreferrer">
                {t.hash}
              </a>
            </li>
          ))}
        </ul>
      </Block>
      <Block title="The proving files">
        <p className="ob-body max-w-[820px]">Circuits and keys are the published ones of Privacy Pools by 0xbow (source commit 6f82c0b7ca0e8cfdbcb693cc15af35a457ab978a). Your browser computes these sums before it uses a file, and stops if one differs. The verifier contracts were compared with the same keys, number by number.</p>
        <ul className="ob-list mt-6">
          {Object.entries(ZK_FILES).flatMap(([c, fs]) =>
            Object.entries(fs).map(([k, f]) => (
              <li key={c + k} className="grid gap-1 py-4">
                <a className="ob-link justify-self-start" href={f.path} download>
                  {f.path.slice(4)}
                </a>
                <span className="ob-mono text-[var(--color-muted)]">{f.sha256}</span>
              </li>
            )),
          )}
        </ul>
      </Block>
      <Block title="Assets and prices">
        <p className="ob-body max-w-[820px]">The stock tokens are Robinhood&apos;s own: each was made by its factory and follows its beacon. They were never picked by ticker, because copies with the same name exist.</p>
        <ul className="ob-list mt-6">
          {ASSETS.map((a) => (
            <li key={a.symbol} className="grid grid-cols-1 gap-2 py-5 md:grid-cols-[220px_minmax(0,1fr)] md:gap-8">
              <p className="ob-title">
                {a.name} <span className="text-[var(--color-faint)]">{a.symbol}</span>
              </p>
              <dl className="grid gap-2">
                {([["Token", a.address], ["Chainlink feed", a.feed], ["Uniswap v3 pool", a.pool]] as const).filter(([, v]) => v).map(([k, v]) => (
                  <div key={k} className="grid gap-0.5 sm:grid-cols-[140px_minmax(0,1fr)]">
                    <dt className="ob-k self-center">{k}</dt>
                    <dd>
                      <Addr a={v} />
                    </dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
        <p className="ob-body mt-6">Also used, already on the chain: the Uniswap swap router and two hash libraries.</p>
        <ul className="mt-3 grid gap-1">
          {[SWAP_ROUTER, POSEIDON.T3, POSEIDON.T4].map((a) => (
            <li key={a}>
              <Addr a={a} />
            </li>
          ))}
        </ul>
      </Block>
      <div className="pb-[120px] md:pb-[200px]">
        <Block title="What OBLUM does not claim">
          <ul className="ob-list border-t border-[var(--color-line)]">
            {LIMITS.map((l) => (
              <li key={l} className="ob-body py-5">
                {l}
              </li>
            ))}
          </ul>
        </Block>
      </div>
    </>
  );
}
