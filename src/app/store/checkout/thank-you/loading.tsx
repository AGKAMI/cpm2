import { StoreShell } from "@/components/StoreShell";
import { PageHeading } from "@/components/PageHeading";
import { ThankYouSkeleton } from "@/components/skeleton";

export default function Loading() {
  return (
    <StoreShell>
      <PageHeading folio="TY" title="Thank You" backHref="/store/dashboard" />
      <ThankYouSkeleton />
    </StoreShell>
  );
}
