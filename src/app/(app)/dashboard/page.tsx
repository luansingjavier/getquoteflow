import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { requireOrg } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const { organization } = await requireOrg();
  return <PageHeader title="Dashboard" description={organization.name} />;
}
