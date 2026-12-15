import Link from "next/link";
import { Logo } from "@/components/shared/logo";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-full flex-1 flex-col items-center justify-center bg-muted/50 px-4 py-12">
      <Link href="/" className="mb-6" aria-label="GetQuoteFlow home">
        <Logo />
      </Link>
      <div className="w-full max-w-sm rounded-xl border border-border bg-card p-6 shadow-xs">
        {children}
      </div>
    </div>
  );
}
