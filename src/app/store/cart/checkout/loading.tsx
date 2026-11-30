import { StoreShell } from "@/components/StoreShell";
import { BulkCheckoutSkeleton } from "@/components/skeleton";

export default function Loading() {
  return (
    <StoreShell>
      <BulkCheckoutSkeleton />
    </StoreShell>
  );
}
