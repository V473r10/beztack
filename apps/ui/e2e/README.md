# Mobile layout audit

Playwright drives the built UI at 360 and 393 px, in English and Spanish, and fails when a key page has a layout problem (BZ-117, spec BZ-105 V6). The API is mocked inside the browser (`mock-api.ts`, data in `fixtures.ts`), so the run needs no database, payment provider or API server.

Audited pages: sign-in (also with the demo panel open), two-factor (authenticator and backup code tabs), sign-up, magic link (request, sent to a long email, and both link errors), home, pricing (also as a visitor, yearly, with plans that did not load, and each Plan change dialog), billing (the Subscriptions and Orders tabs, a Pending Plan change, a canceled Subscription with time left, an overdue payment the Free plan and the plan picker), organizations (the Overview, Members, Invitations with and without invitations, and Settings tabs, and the create and invite dialogs), accept-invitation (pending, expired and signed out), settings (no invitations, one, a failed request, two-factor off, being set up and on, and the password, new backup codes and theme dialogs), checkout-confirm (with and without a plan), checkout-success (also before the plan shows), subscription-welcome (active, as a visitor, pending, no id, not found), admin, admin/users, admin/analytics, admin/plans, admin/plan-changes. The auth pages are audited as a visitor; the rest as a signed-in App admin.

Each page fails the run when it has:

- **horizontal-scroll**: the page itself scrolls sideways.
- **past-viewport**: a visible interactive element sticks out of the viewport and no scrollable container of its own can bring it into view.
- **wrapped-button**: a button label breaks onto a second line (accordion triggers are exempt).
- **raw-i18n-key**: visible text or a label attribute shows an untranslated key such as `billing.page.title`.
- **under-demo-banner**: with the page scrolled to its end, the demo banner still covers an interactive element.
- **WCAG AA (axe)**: `@axe-core/playwright` finds a WCAG 2.2 A or AA violation (contrast, names of buttons and progress bars, valid ARIA). Axe runs twice per page, in the light and the dark theme, with CSS transitions turned off so it reads final colors (BZ-181).

Each page must also have exactly one `<h1>`.

`app-frame.e2e.ts` covers what surrounds the pages (BZ-183): the sidebar marks one current page and names its groups, axe passes on the open sidebar, user menu, command palette and Admin tier override banner, the banner never covers the header or the sidebar (phone and desktop widths), and no container clips the focus ring.

`auth.e2e.ts` covers what the audit cannot see on the auth pages (BZ-184): a wrong two-factor code marks its input and explains it right below, the active code slot shows focus, Tab reaches the show/hide password button, and axe passes at 1280px, where the brand column shows.

`post-sign-in.e2e.ts` covers where a person lands once the session starts (BZ-195): password sign-in, sign-up and both two-factor codes go straight to `?next=`, or home, also with a slow or failing session request. Its mocked session is empty until the sign-in request succeeds.

`plan-change.e2e.ts` covers a subscriber changing plan from `/billing` and `/checkout-confirm` (BZ-196, BZ-197): nothing is accepted before they confirm the server's preview, and an Upgrade with a payment page goes there.

`billing-payments.e2e.ts` checks what `/billing` sends (BZ-185): "Keep current plan" sends one `DELETE`, "Manage Billing" asks for the billing portal, and opening the tabs sends no write. It does the same for `/pricing`: a checkout for a member with no Subscription, sign-up for a visitor, and for a subscriber a preview first and an acceptance only once they confirm. On the checkout pages, "Continue to checkout" sends one checkout, and opening the success or welcome page sends no write.

`pricing.e2e.ts` covers the pinned bar of `/pricing`, also below the Admin tier override banner, and the retry when the plans do not load (BZ-185).

`organization-members.e2e.ts` opens the Members tab with a member whose name is empty, as magic-link sign-ups have (BZ-199). Below 768px it expects a list, and from 768px a table. On a phone, the role, the menu, and an invitation's status and cancel button are fully on screen. It also cancels an invitation, changes a role and removes a member, and checks that a refused removal shows a translated error (BZ-204). The mock takes a member id there, as better-auth does: a user id is an error.

`two-factor-settings.e2e.ts` turns two-factor on and off in Settings (BZ-200): Enter waits for the backup codes checkbox, a wrong password or code keeps the dialog open, and the switch is right after leaving the page and returning.

`settings.e2e.ts` covers the rest of Settings (BZ-187): what fits in the first screen, the theme row and its dialog (what they download, keyboard use, reload), the way out of the new backup codes on a small phone, and the elements the tour points at.

`tour.e2e.ts` runs the Settings tour on a phone and at 1280px: the tooltip never covers what it points at.

`organization-switch.e2e.ts` presses the gear of an organization that is not the active one: it opens that one's settings.

The run also fails when the page makes an `/api/*` request that has no fixture, when a guard redirects away from the audited route, or when a dialog covers the page and the route does not say `dialog: true`. Add the missing endpoint to `buildRoutes` in `mock-api.ts`. `layout-audit.e2e.ts` checks that the audit itself can fail.

## Run it

```sh
cd apps/ui
pnpm exec playwright install chromium        # once, or use a system Chromium (below)
pnpm test:e2e                                # both viewports
pnpm test:e2e --project=mobile-393 -g "(es) pricing"
```

To reuse a Chromium already on the machine, set `E2E_CHROMIUM_PATH=/usr/bin/chromium`. The port defaults to 5184 (`E2E_PORT`). The config builds the UI into `dist-e2e` and serves it with `vite preview`, because `vite dev` reloads the page mid-test when it re-optimizes dependencies.

On failure, a viewport screenshot per failing test lands in `test-results/` (uploaded as a CI artifact). Screenshots are never full-page.

# Live smoke test

A separate check that loads the deployed sites in a real browser (BZ-134, spec BZ-131). Unlike the layout audit, nothing is mocked and nothing is built: it points at URLs you give it. It is not part of `pnpm test:e2e` and CI does not run it. It only loads pages: it never signs in and never submits a form.

A 200 is not enough evidence: the UI is a single-page app that answers 200 on every path. So each check waits for content that only appears when the site works:

- **Marketing home** (`LIVE_WEB_URL`): the page's `<h1>` mentions "SaaS" (the headline is in Spanish or English, depending on the market switch). If the headline copy changes, update the check in `live-smoke.live.ts`.
- **App login page** (`LIVE_APP_URL`, path `/auth/sign-in`): a form with an email field, a password field and a submit button is visible. The check finds the fields by type, so it does not depend on the language.

The run exits non-zero when either check fails, or when a variable is unset or not a URL. The failure message names the URL and what did not render. Both URLs are required, with no defaults, so the run never targets production by accident.

```sh
cd apps/ui
LIVE_WEB_URL=https://www.beztack.com LIVE_APP_URL=https://app.beztack.com pnpm test:live
```

The smoke test does not check the API. For that, call `GET /api/health` on the API host, the one in `VITE_API_URL` (`https://api.beztack.com/api/health` in production), not on the app or www host: the app host answers 200 `text/html` on that path. A caller must assert a `content-type` of `application/json` and a body with `status` equal to `"ok"`, not just a 200. Details are in `docs/demo.md`.

Use `E2E_CHROMIUM_PATH=/usr/bin/chromium` to reuse a system Chromium, as for the layout audit. Against production the run takes about 5 seconds. A failing check waits up to 15 seconds for its content and is retried once, so the worst case is still under a minute. On failure, a viewport screenshot lands in `test-results/live/`.
