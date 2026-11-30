import { StoreShell } from "@/components/StoreShell";
import { PageHeading } from "@/components/PageHeading";
import { AdminPromotionsSkeleton } from "@/components/skeleton";

export default function Loading() {
  return (
    <StoreShell>
      <PageHeading folio="AP" title="Promotions" backHref="/store/admin" />
      <AdminPromotionsSkeleton />
    </StoreShell>
  );
}
