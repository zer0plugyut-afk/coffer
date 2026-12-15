import type { Metadata } from "next";
import { ViewingPage } from "@/components/app/viewing-page";

export const metadata: Metadata = {
  title: "Read-only view · Coffer (Wallet)",
  description: "Read-only view of private balances and history on Stellar Testnet.",
  robots: { index: false, follow: false },
};

export default async function ViewPage({ params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  return <ViewingPage address={address} />;
}
