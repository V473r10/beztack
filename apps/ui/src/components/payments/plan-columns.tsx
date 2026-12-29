import { Children, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Plans side by side with no gap, split by a hairline; stacked on a phone. Every column has a left
 * hairline, and the row is pulled one pixel out of its frame to hide those of the first column.
 */
export function PlanColumns({ children, className }: { children: ReactNode; className?: string }) {
  const count = Children.count(children);

  return (
    <div className={cn("md:overflow-x-clip", count === 1 && "mx-auto max-w-sm", className)}>
      <div
        className={cn(
          "grid grid-cols-1 gap-y-10 md:-ml-px md:*:border-l md:*:border-l-border md:*:[--card-px:1.25rem]",
          count === 2 && "md:grid-cols-2",
          count === 3 && "md:grid-cols-3",
          count > 3 && "md:grid-cols-2 xl:grid-cols-4",
        )}
      >
        {children}
      </div>
    </div>
  );
}
