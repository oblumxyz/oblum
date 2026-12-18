type Item = { href: string; label: string };

/** Header links, centred, in the order they appear. */
export const NAV: Item[] = [
  { href: "/app", label: "App" },
  { href: "/vault", label: "Vault" },
  { href: "/verify", label: "Verify" },
  { href: "/method", label: "Method" },
];

/** Every other public page, shown in the footer. */
export const MORE: Item[] = [
  { href: "/fees", label: "Fees" },
  { href: "/timelock", label: "Timelock" },
  { href: "/evidence", label: "Evidence" },
  { href: "/roadmap", label: "Roadmap" },
  { href: "/token", label: "$OBLUM" },
];

/** Every public route, for the sitemap. */
export const ROUTES = ["/", "/app", "/vault", "/verify", "/method", "/fees", "/timelock", "/evidence", "/roadmap", "/token"];
