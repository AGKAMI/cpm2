import type { Metadata, Viewport } from "next";
import "@/app/globals.css";
import { ToastProvider } from "@/components/ui/Toaster";

export const metadata: Metadata = {
  title: "VANTA GARAGE - CPM2 vehicles for sale",
  description: "Premium CPM2 vehicle storefront. Ready-to-purchase cars, limited editions, One of One builds.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f1f3f5" },
    { media: "(prefers-color-scheme: dark)", color: "#090b0f" },
  ],
};

// NESTED layout — must NOT render <html>/<body>: the root layout already
// owns the document (and wraps every route in the fleet AppShell). Rendering a
// second document here left the streamed Suspense boundary stranded at body
// level and duplicated the whole storefront after hydration.
//
// Theme bootstrapping lives in the root layout's path-aware Next Script, while
// useTheme handles client-side route changes. The Telegram Web App SDK,
// ready()/expand() bridge, and header-colour adapter also live in the root.
// Keeping executable elements out of this nested React tree avoids the
// runtime error caused by rendering raw scripts during client navigation.
export default function StoreLayout({ children }: { children: React.ReactNode }) {
  return <ToastProvider>{children}</ToastProvider>;
}
