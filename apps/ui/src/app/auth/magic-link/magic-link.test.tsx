import i18next from "i18next";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/lib/i18n/locales/en.json";

const mocks = vi.hoisted(() => ({
  env: { VITE_APP_NAME: "Acme Billing" },
  location: { pathname: "/auth/magic-link", search: "", hash: "" },
}));

const i18n = i18next.createInstance();
i18n.init({
  lng: "en",
  initAsync: false,
  resources: { en: { translation: en } },
  interpolation: { escapeValue: false },
});

vi.mock("@/env", () => ({ env: mocks.env }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: i18n.t }) }));
vi.mock("react-router", () => ({
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
  useLocation: () => mocks.location,
}));
vi.mock("../auth-submissions", () => ({ submitMagicLink: vi.fn() }));

import { MagicLinkSent } from "./components/sent";
import MagicLink from "./magic-link";

/** The page's text with tags removed, entities decoded and whitespace collapsed. */
const textOf = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replaceAll("&#x27;", "'")
    .replaceAll("&quot;", '"')
    .replaceAll("&amp;", "&")
    .replace(/\s+/g, " ")
    .trim();

/** `href`s of the page's links. */
const hrefsOf = (html: string) => [...html.matchAll(/<a href="([^"]*)"/g)].map((m) => m[1]);

beforeEach(() => {
  mocks.location.search = "";
});

describe("magic link page", () => {
  it("asks for the email to send the link to", () => {
    const html = renderToStaticMarkup(<MagicLink />);

    expect(html).toContain("<title>Sign in with a link - Acme Billing</title>");
    expect(html).toMatch(/<h1[^>]*>Sign in with a link<\/h1>/);
    expect(html).toMatch(/<input[^>]*type="email"/);
    expect(textOf(html)).toContain("Email me a link");
  });

  it("offers the password sign-in instead, keeping where sign-in started", () => {
    mocks.location.search = "?next=%2Fbilling";

    const html = renderToStaticMarkup(<MagicLink />);

    expect(hrefsOf(html)).toContain("/auth/sign-in?next=%2Fbilling");
  });

  it.each([
    ["INVALID_TOKEN", "This link expired or was already used. Request a new one."],
    ["failed_to_create_user", "We couldn't create your account. Request a new link and try again."],
    ["A_CODE_NO_ONE_SENDS", "We couldn't sign you in with this link. Request a new one."],
  ])("explains %s and offers another link", (code, message) => {
    mocks.location.search = `?error=${code}&next=%2Fbilling`;

    const html = renderToStaticMarkup(<MagicLink />);

    expect(html).toContain("<title>This link didn&#x27;t work - Acme Billing</title>");
    expect(html).toMatch(/<h1[^>]*>This link didn&#x27;t work<\/h1>/);
    expect(textOf(html)).toContain(message);
    expect(html).toContain('<a href="/auth/magic-link?next=%2Fbilling">Request a new link</a>');
    expect(html).not.toContain("<input");
  });

  it("sends an account with two-factor to the password sign-in instead of another link", () => {
    mocks.location.search = "?error=TWO_FACTOR_REQUIRED&next=%2Fbilling";

    const html = renderToStaticMarkup(<MagicLink />);

    // The link was fine: the title says what the account needs instead.
    expect(html).toMatch(/<h1[^>]*>Your account needs your password<\/h1>/);
    expect(textOf(html)).toContain(
      "Your account has two-factor authentication. Sign in with your password to enter your code.",
    );
    expect(html).toContain('<a href="/auth/sign-in?next=%2Fbilling">Sign in with password</a>');
    expect(textOf(html)).not.toContain("Request a new link");
  });
});

describe("MagicLinkSent", () => {
  it("names the email, the expiry and the spam folder, and can send another link", () => {
    const html = renderToStaticMarkup(
      <MagicLinkSent email="ada@example.com" onChangeEmail={vi.fn()} />,
    );

    const text = textOf(html);
    expect(html).toContain("<title>Check your email - Acme Billing</title>");
    expect(text).toContain("Check your email");
    expect(text).toContain("We sent a link to ada@example.com. It expires in 15 minutes.");
    expect(text).toContain("Can't find it? Check your spam folder.");
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>[^<]*Send another link/);
    expect(text).toContain("Use another email");
  });
});
