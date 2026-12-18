import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { Shell } from "@/components/shell";
import { NAV_COOKIE } from "@/lib/prefs-shared";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const collapsed = (await cookies()).get(NAV_COOKIE)?.value === "collapsed";
  return <Shell navCollapsed={collapsed}>{children}</Shell>;
}
