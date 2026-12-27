import type { ComponentProps, ReactNode } from "react";

type AuthHeaderProps = Pick<ComponentProps<"h1">, "ref" | "tabIndex"> & {
  title: string;
  description?: string;
  /** Decorative icon above the title. */
  icon?: ReactNode;
};

/**
 * Title and description of an auth page: its only `h1`. `ref` and `tabIndex` go to the `h1`, for a
 * screen that moves focus to its title when it replaces another one.
 */
export function AuthHeader({ title, description, icon, ref, tabIndex }: AuthHeaderProps) {
  return (
    <div className="space-y-3 text-center">
      {icon}
      <h1
        className="wrap-anywhere pb-1 font-black text-4xl leading-none lg:text-5xl"
        ref={ref}
        tabIndex={tabIndex}
      >
        {title}
      </h1>
      {description ? (
        <p className="wrap-anywhere text-balance text-muted-foreground">{description}</p>
      ) : null}
    </div>
  );
}
