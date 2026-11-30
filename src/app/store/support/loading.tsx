import { StoreShell } from "@/components/StoreShell";
import { PageHeading } from "@/components/PageHeading";
import { SupportSkeleton } from "@/components/skeleton";

export default function Loading() {
  return (
    <StoreShell>
      <PageHeading folio="SP" title="Support" backHref="/store" />
      <SupportSkeleton />
    </StoreShell>
  );
}
