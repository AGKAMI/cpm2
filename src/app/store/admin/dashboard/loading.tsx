import { StoreShell } from "@/components/StoreShell";
import { PageHeading } from "@/components/PageHeading";
import { AdminDashboardSkeleton } from "@/components/skeleton";

export default function Loading() {
  return (
    <StoreShell>
      <PageHeading folio="AD" title="Admin Dashboard" backHref="/store/admin" />
      <AdminDashboardSkeleton />
    </StoreShell>
  );
}
