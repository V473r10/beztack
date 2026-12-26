import { IconHelp, IconSearch, IconSettings } from "@tabler/icons-react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/ui/sidebar", () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return {
    SidebarGroup: ({ children, ...props }: React.ComponentProps<"div">) => (
      <section {...props}>{children}</section>
    ),
    SidebarGroupContent: Pass,
    SidebarGroupLabel: ({ children }: { children?: React.ReactNode }) => <h6>{children}</h6>,
    SidebarMenu: Pass,
    SidebarMenuButton: ({
      asChild,
      children,
      onClick,
    }: {
      asChild?: boolean;
      children?: React.ReactNode;
      onClick?: () => void;
    }) =>
      asChild ? (
        <div>{children}</div>
      ) : (
        <button onClick={onClick} type="button">
          {children}
        </button>
      ),
    SidebarMenuItem: Pass,
  };
});
vi.mock("react-router", () => ({
  Link: ({ children, to, ...props }: React.ComponentProps<"a"> & { to: string }) => (
    <a data-router="true" href={to} {...props}>
      {children}
    </a>
  ),
}));

import { NavSecondary } from "./nav-secondary";

describe("NavSecondary", () => {
  it("routes in-app items through the router", () => {
    const html = renderToStaticMarkup(
      <NavSecondary items={[{ title: "Settings", url: "/settings", icon: IconSettings }]} />,
    );

    expect(html).toContain('data-router="true"');
    expect(html).toContain('href="/settings"');
  });

  it("shows the group title as a label, not as a tooltip", () => {
    const html = renderToStaticMarkup(<NavSecondary items={[]} title="Platform" />);

    expect(html).toContain("<h6>Platform</h6>");
    expect(html).not.toContain("title=");
  });

  it("marks only the current page", () => {
    const html = renderToStaticMarkup(
      <NavSecondary
        currentUrl="/settings"
        items={[
          { title: "Search", url: "", icon: IconSearch, action: "open-command-palette" },
          { title: "Settings", url: "/settings", icon: IconSettings },
          { title: "Pricing", url: "/pricing", icon: IconHelp },
        ]}
      />,
    );

    expect(html.match(/<a[^>]*aria-current[^>]*>/g)).toEqual([
      '<a data-router="true" href="/settings" aria-current="page">',
    ]);
  });

  it("opens external items in a new tab without the opener", () => {
    const html = renderToStaticMarkup(
      <NavSecondary
        items={[{ title: "Help", url: "https://docs.example.com", icon: IconHelp, external: true }]}
      />,
    );

    expect(html).not.toContain("data-router");
    expect(html).toContain('href="https://docs.example.com"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it("renders an action item as a button that does not navigate", () => {
    const html = renderToStaticMarkup(
      <NavSecondary
        items={[{ title: "Search", url: "", icon: IconSearch, action: "open-command-palette" }]}
      />,
    );

    expect(html).toContain("<button");
    expect(html).not.toContain("<a");
    expect(html).not.toContain("data-router");
  });
});
