# Coding standards

Review-time rules: judgement calls that lint, types and tests cannot check.
Mechanical rules live in the linter (`vite.config.ts`) and the test suite instead.

## Claims about dependencies

A review finding about what a dependency does at runtime cites the installed
code or a test: `node_modules/.pnpm/<package>@<version>*/node_modules/<package>/dist/…:<line>`,
or a test that shows the behaviour. Library docs and memory describe other
versions; the pinned version is the one that ships.

A suggested fix carries the same evidence that it closes the gap it names.

## Auth changes

A change to sign-in, sign-up or sessions (`apps/api/server/utils/auth-config.ts`)
is reviewed along each of these paths:

- an account that already exists, verified and unverified, with and without two-factor;
- an email with no account yet;
- a signed-in user changing their own credentials (password, two-factor), which reissues the session.

A new way to sign in also gets an entry in `SESSION_ENDPOINTS` in
`auth-config.test.ts` that says how it treats two-factor users.

## Docs follow features

A PR that adds or removes something a user or developer can see updates the
docs in the same PR:

- the "Not built yet" list and the feature summary in `apps/docs/content/docs/index.mdx`;
- the docs page for that area (for auth, `apps/docs/content/docs/authentication/better-auth.mdx`);
- landing copy that names or counts the thing (for example the number of email templates),
  and the `notYet` groups in `apps/docs/app/(home)/_landing/content.tsx`, in both its
  `es` and `en` copies.

## UI changes

A new screen gets an entry in `ROUTES` in `apps/ui/e2e/mobile-layout.e2e.ts`. A
screen reached by an action rather than a URL (a confirmation after a form is
sent) gets one too, with a `reach` step that performs the action.

Copy that names a value the API decides (a link lifetime, a request limit) takes
it from a constant kept equal to the API's, through `@beztack/auth` or a test
that fails when they differ. When the API's window slides, the copy names no
number ("wait a few minutes").
