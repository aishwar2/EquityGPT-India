import * as React from "react";
import { cn } from "@/lib/utils";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "default" | "secondary" | "outline" | "ghost" | "destructive";
  size?: "sm" | "md" | "lg" | "icon";
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "default", size = "md", ...props }, ref) => {
    const variants: Record<string, string> = {
      default:
        "bg-sky-600 text-white font-semibold hover:bg-sky-500 shadow-lg shadow-sky-500/20 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400",
      secondary:
        "bg-secondary text-secondary-foreground hover:bg-secondary/80 border border-border",
      outline:
        "border border-border bg-transparent hover:bg-secondary/60 text-foreground",
      ghost: "bg-transparent hover:bg-secondary/60 text-foreground",
      destructive: "bg-rose-500 text-white hover:bg-rose-600",
    };
    const sizes: Record<string, string> = {
      sm: "h-9 sm:h-8 px-3 text-xs rounded-lg",
      md: "h-11 sm:h-10 px-4 text-sm rounded-xl",
      lg: "h-12 sm:h-11 px-6 text-sm rounded-xl",
      icon: "h-10 w-10 sm:h-9 sm:w-9 rounded-xl",
    };

    return (
      <button
        ref={ref}
        className={cn(
          "inline-flex items-center justify-center gap-2 whitespace-nowrap transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60 disabled:opacity-50 disabled:pointer-events-none active:scale-[0.98]",
          variants[variant],
          sizes[size],
          className
        )}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";
