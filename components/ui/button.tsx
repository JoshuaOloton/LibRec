import { cn } from "@/lib/utils";

/** primary: green fill · secondary: white with a border (the design's "ghost") · danger: red outline · light: on navy panels · amber: Top pick. */
type Variant = "primary" | "secondary" | "danger" | "light" | "amber";
type Size = "sm" | "md" | "lg";

const variants: Record<Variant, string> = {
  primary: "btn-primary",
  secondary: "btn-ghost",
  danger: "btn-danger",
  light: "btn-light",
  amber: "btn-amber",
};

const sizes: Record<Size, string> = { sm: "btn-sm", md: "", lg: "btn-lg" };

/** Class string for styling a <Link> or <a> as a button. */
export function buttonClasses(variant: Variant = "primary", className?: string, size: Size = "md") {
  return cn("btn", variants[variant], sizes[size], className);
}

export function Button({
  variant = "primary",
  size = "md",
  className,
  type = "button",
  ...props
}: React.ComponentProps<"button"> & { variant?: Variant; size?: Size }) {
  return <button type={type} className={buttonClasses(variant, className, size)} {...props} />;
}
