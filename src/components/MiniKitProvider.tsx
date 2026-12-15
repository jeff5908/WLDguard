"use client";

import { ReactNode, useEffect } from "react";
import { MiniKit } from "@worldcoin/minikit-js";

const APP_ID = (
  process.env.NEXT_PUBLIC_APP_ID || "app_0881c30fd5dafbf26e91146ceed8b5d4"
).trim();

export default function MiniKitProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    MiniKit.install(APP_ID);
  }, []);

  return <>{children}</>;
}
