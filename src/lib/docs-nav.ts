/** Docs navigation: every topic is its own page (GitBook style). Shared by the docs layout and pages. */
export type DocPage = { slug: string; title: string; nav: string; description: string };
export type DocGroup = { label: string; pages: DocPage[] };

export const DOC_GROUPS: DocGroup[] = [
  {
    label: "Start",
    pages: [
      { slug: "", title: "Overview", nav: "Overview", description: "What Coffer is, how personal wallets and Confidential Safes fit together, and what stays hidden on Stellar." },
      { slug: "getting-started", title: "Quick Start", nav: "Quick Start", description: "Connect a wallet, get test tokens, unlock your private key and set up your private balance." },
    ],
  },
  {
    label: "Personal Wallet",
    pages: [
      { slug: "personal-wallet", title: "Personal Confidential Wallet", nav: "Personal Wallet", description: "Shield, merge, send privately, unshield, and switch between private and public views." },
      { slug: "swap", title: "Confidential Swap", nav: "Swap", description: "Swap one private token for another with a market maker. Amounts stay private and both sides settle in one transaction." },
      { slug: "earn", title: "Earn", nav: "Earn", description: "Earn yield on private XLM natively on Stellar Testnet with Blend and DeFindex. Your amount stays private; only batch totals are public." },
      { slug: "borrow", title: "Private Borrow", nav: "Borrow", description: "Supply encrypted cUSDC or cXLM collateral and borrow privately on Blend Testnet v2.1 and XOXNO Lending with live LTV, liquidation prices, and encrypted collateral top-ups." },
    ],
  },
  {
    label: "Confidential Safes",
    pages: [
      { slug: "confidential-safes", title: "Creating a Confidential Safe", nav: "Creating a Safe", description: "How M-of-N Safes work, picking co-signers and the threshold, and the Safe's own auditor." },
      { slug: "co-signing-and-queue", title: "Proposing, Co-Signing & Executing", nav: "Co-Signing & Queue", description: "Propose a Safe transaction, review amounts, approve or reject, and execute once enough co-signers agree." },
    ],
  },
  {
    label: "Audit & Disclosure",
    pages: [
      { slug: "selective-disclosure", title: "Selective Disclosure Proofs", nav: "Selective Disclosure", description: "Share a one-click link that proves the amount of one private payment, checked automatically on Stellar Testnet." },
      { slug: "auditor-view", title: "Auditor View", nav: "Auditor View", description: "Share a read-only viewing link to a Personal Wallet's or Safe's private balances and history." },
      { slug: "privacy-model", title: "How Privacy Works", nav: "How Privacy Works", description: "Commitments, in-browser proofs, pending balances and Coffer's event indexer." },
    ],
  },
  {
    label: "Reference",
    pages: [
      { slug: "testnet-contracts", title: "Stellar Testnet Contracts & Tokens", nav: "Testnet Contracts", description: "Every contract and token Coffer uses on Stellar Testnet, with addresses." },
      { slug: "faq", title: "FAQ & Key Safety", nav: "FAQ & Key Safety", description: "Backing up keys, browser test keys vs. Varial Wallet, and Testnet scope." },
    ],
  },
];

export const DOC_PAGES: DocPage[] = DOC_GROUPS.flatMap((g) => g.pages);
export const docHref = (slug: string) => (slug ? `/docs/${slug}` : "/docs");
export function docNeighbors(slug: string) {
  const i = DOC_PAGES.findIndex((p) => p.slug === slug);
  return { prev: i > 0 ? DOC_PAGES[i - 1] : null, next: i >= 0 && i < DOC_PAGES.length - 1 ? DOC_PAGES[i + 1] : null, page: DOC_PAGES[i] };
}
