import type { ReactNode } from "react";
import { Providers } from "@/lib/client/session";

export default function AppLayout({ children }: { children: ReactNode }) {
  return <Providers>{children}</Providers>;
}
