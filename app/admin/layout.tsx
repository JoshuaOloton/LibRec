import { StaffSidebar } from "@/components/staff-sidebar";
import { requireAdmin } from "@/server/services/auth";

// Every admin page re-checks the role here; the proxy is only an optimistic first line.
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  return (
    <div className="page flex min-h-dvh flex-wrap">
      <StaffSidebar />
      <main id="main" className="page-main flex min-w-0 flex-[999_1_560px] flex-col gap-6 px-5 pt-9 pb-16 sm:px-10">
        {children}
      </main>
    </div>
  );
}
