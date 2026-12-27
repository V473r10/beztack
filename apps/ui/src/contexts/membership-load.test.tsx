// @vitest-environment jsdom
import { type DefaultOptions, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testI18n } from "@/test/translator";

/**
 * Which Membership status the provider asks for while the Active organization is still loading, and
 * what the pages behind it do meanwhile (BZ-193). Every answer is released by hand, so nothing here
 * depends on timing.
 */

const mocks = vi.hoisted(() => ({
  env: {
    VITE_API_URL: "https://api.example.test",
    VITE_PAYMENT_PROVIDER: "polar",
    VITE_SUBSCRIPTION_MODE: "organization",
  },
  getFullOrganization: vi.fn(),
  session: { data: null as { user: { id: string } } | null, isPending: false },
  setActive: vi.fn(),
}));

vi.mock("@/env", () => ({ env: mocks.env }));
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    organization: { getFullOrganization: mocks.getFullOrganization, setActive: mocks.setActive },
    useSession: () => mocks.session,
  },
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { AdminTierOverrideBanner } from "@/components/admin-tier-override-banner";
import { OrgAdminRoute } from "@/components/protected-route";
import { useActiveOrganization, useSetActiveOrganization } from "@/hooks/use-organizations";
import { MembershipProvider, useMembership } from "./membership-context";

const STATUS_PATH = "/api/membership/status";
const BANNER = "[data-slot=admin-tier-override-banner]";

type Answer = { resolve: (body: unknown) => void; reject: (error: Error) => void };
type Seen = { organizationId: string | undefined; tier: string; role: string | null };

let container: HTMLDivElement;
let root: Root;
/** Every Membership status request so far, by query string, with the way to answer it. */
let statusRequests: { search: string; answer: (body: unknown) => void }[];
let organizationRequests: Answer[];
let pageMounts: number;
let pageUnmounts: number;
/** What each render outside and inside the gated page was given. */
let seen: Seen[];
let seenByPage: Seen[];
let current: ReturnType<typeof useMembership>;
let switchOrganization: (organizationId: string) => Promise<unknown>;

function useSeen(): Seen {
  const { data: organization } = useActiveOrganization();
  const { currentTier, organizationRole } = useMembership();
  return { organizationId: organization?.id, tier: currentTier, role: organizationRole };
}

function Probe() {
  seen.push(useSeen());
  current = useMembership();
  switchOrganization = useSetActiveOrganization().mutateAsync;
  return null;
}

function GatedPage() {
  seenByPage.push(useSeen());
  useEffect(() => {
    pageMounts += 1;
    return () => {
      pageUnmounts += 1;
    };
  }, []);
  return <h1>Gated page</h1>;
}

function status(organizationId: string | undefined, data: Record<string, unknown> = {}) {
  return {
    success: true,
    data: {
      benefits: [],
      hasActiveSubscription: true,
      isAppAdmin: true,
      organizationId,
      organizationRole: "owner",
      tier: "pro",
      userId: "user_1",
      adminTierOverride: {
        target: { type: "organization", id: organizationId ?? "none" },
        tier: "pro",
        billingCadence: null,
        realSubscriptionsUnchanged: true,
      },
      ...data,
    },
  };
}

const TASKS_PER_ANSWER = 5;

/** Lets a released answer go through `Response.json()`, TanStack Query and React. */
async function flush() {
  for (let task = 0; task < TASKS_PER_ANSWER; task += 1) {
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  }
}

async function answerOrganization(organization: { id: string; name: string } | null) {
  organizationRequests.at(-1)?.resolve({ data: organization });
  await flush();
}

async function answerStatus(search: string, body: unknown) {
  const pending = statusRequests.filter((request) => request.search === search);
  expect(pending, `requests for "${search}"`).not.toHaveLength(0);
  for (const request of pending) {
    request.answer(body);
  }
  await flush();
}

const searches = () => statusRequests.map((request) => request.search);

async function load(queries: DefaultOptions["queries"] = { retry: false }) {
  const i18n = await testI18n("en");
  const queryClient = new QueryClient({ defaultOptions: { queries } });
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={["/organizations"]}>
            <MembershipProvider>
              <AdminTierOverrideBanner />
              <Probe />
              <Routes>
                <Route element={<p>Home</p>} index />
                <Route
                  element={
                    <OrgAdminRoute>
                      <GatedPage />
                    </OrgAdminRoute>
                  }
                  path="organizations"
                />
              </Routes>
            </MembershipProvider>
          </MemoryRouter>
        </QueryClientProvider>
      </I18nextProvider>,
    ),
  );
  await flush();
}

const ORG_1 = { id: "org_1", name: "Acme" };
const ORG_2 = { id: "org_2", name: "Globex" };

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  statusRequests = [];
  organizationRequests = [];
  pageMounts = 0;
  pageUnmounts = 0;
  seen = [];
  seenByPage = [];
  mocks.env.VITE_SUBSCRIPTION_MODE = "organization";
  mocks.session = { data: { user: { id: "user_1" } }, isPending: false };
  mocks.setActive.mockResolvedValue({ data: {} });
  mocks.getFullOrganization.mockImplementation(
    () =>
      new Promise((resolve, reject) => {
        organizationRequests.push({ resolve, reject });
      }),
  );
  vi.stubGlobal(
    "fetch",
    vi.fn((input: string | URL | Request) => {
      const url = new URL(input instanceof Request ? input.url : input, "https://api.example.test");
      if (url.pathname !== STATUS_PATH) {
        return Promise.resolve(Response.json({ products: [], provider: "polar" }));
      }
      return new Promise<Response>((resolve) => {
        statusRequests.push({
          search: url.search,
          answer: (body) => resolve(Response.json(body)),
        });
      });
    }),
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("loading with an Active organization", () => {
  it("asks once, for that organization, and mounts the gated page and the banner once", async () => {
    await load();
    // The order that used to flicker: an answer without the organization arrives first.
    for (const request of statusRequests) {
      request.answer(status(undefined));
    }
    await flush();
    const early = container.querySelector(BANNER);

    await answerOrganization(ORG_1);
    expect(early === null || early.isConnected, "banner still there").toBe(true);
    await answerStatus("?organizationId=org_1", status("org_1"));

    expect(searches()).toEqual(["?organizationId=org_1"]);
    expect(container.querySelector(BANNER)?.textContent).toContain("Acme");
    expect({ pageMounts, pageUnmounts }).toEqual({ pageMounts: 1, pageUnmounts: 0 });
  });

  it("is loading, not refused, until the organization is known", async () => {
    await load();

    expect(current.isAccessLoading).toBe(true);
    expect(current.isLoading).toBe(true);
    expect(container.querySelector("[aria-label=Loading]")).not.toBeNull();
  });
});

describe("switching organization", () => {
  it("never shows the new organization with the old one's page or tier", async () => {
    await load();
    await answerOrganization(ORG_1);
    await answerStatus("?organizationId=org_1", status("org_1"));
    expect(container.textContent).toContain("Gated page");

    await act(async () => {
      await switchOrganization("org_2");
    });
    await flush();
    await answerOrganization(ORG_2);

    // The new organization is on screen and its Membership status is still on its way.
    expect(searches().at(-1)).toBe("?organizationId=org_2");
    expect(container.textContent).not.toContain("Gated page");
    expect(container.querySelector(BANNER)).toBeNull();
    expect(current.isAccessLoading).toBe(true);

    await answerStatus(
      "?organizationId=org_2",
      status("org_2", { organizationRole: "member", tier: "free", adminTierOverride: undefined }),
    );

    const inOrg2 = seen.filter(({ organizationId }) => organizationId === "org_2");
    expect(inOrg2.at(-1)).toEqual({ organizationId: "org_2", tier: "free", role: "member" });
    expect(inOrg2.filter(({ tier, role }) => tier !== "free" || role === "owner")).toEqual([]);
    expect(seenByPage.filter(({ organizationId }) => organizationId !== "org_1")).toEqual([]);
    expect(container.textContent).not.toContain("Gated page");
    expect(current.isAccessLoading).toBe(false);
  });
});

describe("without an organization to wait for", () => {
  it("asks without an id once the API says there is none", async () => {
    await load();
    await answerOrganization(null);
    await answerStatus("", status(undefined));

    expect(searches()).toEqual([""]);
    expect(current.isAccessLoading).toBe(false);
    expect({ pageMounts, pageUnmounts }).toEqual({ pageMounts: 1, pageUnmounts: 0 });
  });

  it("still asks when the organization request fails, and keeps the page while it is retried", async () => {
    await load();
    organizationRequests.at(-1)?.reject(new Error("offline"));
    await flush();
    await answerStatus("", status(undefined));

    // The page reads the organization too, so mounting it sent the failed request again.
    expect(organizationRequests).toHaveLength(2);
    expect(current.isAccessLoading).toBe(false);
    organizationRequests.at(-1)?.reject(new Error("offline"));
    await flush();

    expect(searches()).toEqual([""]);
    expect({ pageMounts, pageUnmounts }).toEqual({ pageMounts: 1, pageUnmounts: 0 });
  });

  it("stops waiting at the first failed try, not after its retries", async () => {
    await load({ retry: 1, retryDelay: 60_000 });
    organizationRequests.at(-1)?.reject(new Error("offline"));
    await flush();
    await answerStatus("", status(undefined));

    expect(organizationRequests).toHaveLength(1);
    expect(current.isAccessLoading).toBe(false);
    expect(container.textContent).toContain("Gated page");
  });

  it("does not leave a signed-out visitor waiting", async () => {
    mocks.session = { data: null, isPending: false };
    await load();

    expect(current.isAccessLoading).toBe(false);
    expect(current.isLoading).toBe(false);
    expect(searches()).toEqual([]);
  });

  it("does not wait for it in user subscription mode", async () => {
    mocks.env.VITE_SUBSCRIPTION_MODE = "user";
    await load();
    await answerStatus("", status(undefined));
    await answerOrganization(ORG_1);

    expect(searches()).toEqual([""]);
    expect({ pageMounts, pageUnmounts }).toEqual({ pageMounts: 1, pageUnmounts: 0 });
  });
});
