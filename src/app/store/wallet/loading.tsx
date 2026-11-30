import { StoreShell } from "@/components/StoreShell";
import { PageHeading } from "@/components/PageHeading";
import { WalletSkeleton } from "@/components/skeleton";

export default function Loading() {
  return (
    <StoreShell>
      <PageHeading folio="W" title="Wallet" backHref="/store" />
      <WalletSkeleton />
    </StoreShell>
  );
}
