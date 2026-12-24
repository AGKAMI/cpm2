import type { Metadata, Viewport } from "next";
import "@/app/globals.css";
import { ToastProvider } from "@/components/ui/Toaster";
import { siteUrl } from "@/lib/site";

const storeTitle = "VANTA GARAGE - CPM vehicles for sale";
const storeDescription = "Shop premium Car Parking Multiplayer vehicles, limited editions and One of One builds at VANTA GARAGE.";
const storePreviewImage = "/og-image.png";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: storeTitle,
  description: storeDescription,
  openGraph: {
    title: storeTitle,
    description: storeDescription,
    type: "website",
    url: "/store",
    siteName: "VANTA GARAGE",
    images: [{ url: storePreviewImage, width: 1200, height: 630, alt: "VANTA GARAGE — CPM vehicles for sale" }],
  },
  twitter: {
    card: "summary_large_image",
    title: storeTitle,
    description: storeDescription,
    images: [storePreviewImage],
  },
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
