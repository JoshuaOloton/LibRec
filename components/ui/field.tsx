import { cn } from "@/lib/utils";

/** 44px input from the design: 1px line-2 border, 10px radius, 15px text. */
export const inputClasses =
  "min-h-11 w-full rounded-[10px] border border-line-2 bg-surface px-3 py-2.5 text-[15px] text-ink placeholder:text-muted";

export const labelClasses = "block text-sm font-semibold text-ink-2";

export function Field({
  label,
  name,
  error,
  hint,
  className,
  ...props
}: React.ComponentProps<"input"> & { label: string; name: string; error?: string; hint?: string }) {
  const describedBy = [error && `${name}-error`, hint && `${name}-hint`].filter(Boolean).join(" ") || undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={name} className={labelClasses}>
        {label}
      </label>
      <input
        id={name}
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={cn(inputClasses, error && "border-late", className)}
        {...props}
      />
      {hint && !error && (
        <p id={`${name}-hint`} className="text-[13px] text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${name}-error`} className="text-[13px] text-late">
          {error}
        </p>
      )}
    </div>
  );
}
