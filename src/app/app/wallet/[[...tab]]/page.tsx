import { WorkspacePage } from "@/components/app/workspace-page";

export const metadata = { title: "Personal wallet · Coffer (Wallet)" };

export default async function WalletPage({ params }: { params: Promise<{ tab?: string[] }> }) {
  const { tab } = await params;
  return <WorkspacePage kind="wallet" tab={tab?.[0]} />;
}
