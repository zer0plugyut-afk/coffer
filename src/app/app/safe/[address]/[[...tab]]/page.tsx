import { WorkspacePage } from "@/components/app/workspace-page";

export const metadata = { title: "Safe · Coffer (Wallet)" };

export default async function SafePage({ params }: { params: Promise<{ address: string; tab?: string[] }> }) {
  const { address, tab } = await params;
  return <WorkspacePage kind="safe" address={address} tab={tab?.[0]} />;
}
