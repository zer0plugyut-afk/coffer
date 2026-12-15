import type { Metadata } from "next";
import { ProofReceipt } from "@/components/app/proof-receipt";

export const metadata: Metadata = {
  title: "Payment proof · Coffer (Wallet)",
  description: "A private payment on Stellar Testnet, checked automatically.",
  robots: { index: false, follow: false },
};

export default async function ProofPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ProofReceipt id={id} />;
}
