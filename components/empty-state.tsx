import { cn } from "@/lib/utils";

/** Empty states give direction: say what is missing and what to do next. The design's dashed box. */
export function EmptyState({
  title,
  children,
  action,
  className,
}: {
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("rounded-[14px] border border-dashed border-dash bg-surface px-6 py-7 text-center", className)}>
      <h2 className="text-xl">{title}</h2>
      {children && <p className="mx-auto mt-1.5 max-w-prose text-[15px] text-ink-3">{children}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}
