import { StoreShell } from "@/components/StoreShell";
import { PageHeading } from "@/components/PageHeading";
import { AdminAnalyticsSkeleton } from "@/components/skeleton";

export default function Loading() {
  return (
    <StoreShell>
      <PageHeading folio="AN" title="Analytics & Financial" backHref="/store/admin" />
      <AdminAnalyticsSkeleton />
    </StoreShell>
  );
}
