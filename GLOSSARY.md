# Beztack

Beztack is a TypeScript monorepo starter for subscription billing. It is the **Template source** that **Derived projects** are created from and kept in sync with.

## Language

### Template Sync

**Template source**:
The Beztack project that defines reusable platform behavior for **Derived projects**.
_Avoid_: upstream repo, parent repo, canonical branch

**Template version**:
A published version of the **Template source** that a **Derived project** may accept through template sync. Its version number describes the expected impact of the sync.
_Avoid_: apply count, sync run number, local version

**Template update**:
A proposed move of a **Derived project** from its accepted **Template revision** to a newer one.
_Avoid_: sync patch, upstream pull, template bump

**Sync engine**:
The tool that plans, validates and applies template sync actions for a **Derived project**.
_Avoid_: template, CLI version, sync policy

**Sync engine version**:
The version of the **Sync engine** that planned or applied a template sync, recorded apart from the **Template version**.
_Avoid_: template version, Beztack version, platform version

**Template revision**:
A verifiable state of the **Template source** that template sync uses as its baseline.
_Avoid_: hash list, generated snapshot, local cache

**Template parameter**:
A value kept by a **Derived project** and used to render **Template source** content, both at scaffolding and at every later template sync.
_Avoid_: diff normalization, string substitution, local branding patch

**Template migration**:
A step declared in a **Template version** that changes **Derived project** state beyond its file content.
_Avoid_: release note, postinstall script, manual fix

**Derived project**:
A product project created from the **Template source** that receives **Template updates** while keeping ownership of its **Product domain**.
_Avoid_: downstream, fork, child repo

**Product domain**:
The business behavior a **Derived project** owns, outside the reusable **Template source**.
_Avoid_: custom code, downstream logic, app-specific stuff

**Derived project ID**:
A stable, opaque identifier given to a **Derived project** when it is created, used to trace its syncs.
_Avoid_: repository name, package name, remote URL

**Trusted Derived project**:
A **Derived project** controlled by the Beztack maintainers. Trusted automation may prepare its **Promotions**, but they still need review.
_Avoid_: internal downstream, official fork

**Trusted Derived project registry**:
The Beztack-owned allowlist of the **Derived project IDs** that belong to **Trusted Derived projects**.
_Avoid_: downstream config, project self-declaration, GitHub org membership

**Community Derived project**:
A **Derived project** outside the maintainers' trust boundary, whose **Promotions** are treated as untrusted external contributions.
_Avoid_: user fork, third-party downstream

**Sync policy**:
The declared ownership rules that decide which project may change each part of a **Derived project** during template sync.
_Avoid_: manifest, config, sync settings

**Ownership strategy**:
The **Sync policy** classification of a path or file region: **Template-owned**, **Custom-owned** or **Mixed ownership**.
_Avoid_: merge mode, sync behavior, file status

**Template-owned**:
An **Ownership strategy** where the **Template source** owns updates to the path or region.
_Avoid_: upstream-owned, generated, shared

**Custom-owned**:
An **Ownership strategy** where the **Derived project** owns updates to the path or region, usually because it belongs to its **Product domain**.
_Avoid_: downstream-owned, ignored, local-only by accident

**Mixed ownership**:
An **Ownership strategy** where both the **Template source** and the **Derived project** legitimately own parts of a path or region, kept apart by a **Sync seam** or explicit conflict handling.
_Avoid_: partially custom, manual merge file, zone file

**Ownership note**:
A human-readable explanation in the **Sync policy** of why a path is owned or excluded. It does not change sync behavior.
_Avoid_: custom zone, zone policy, merge rule

**Sync seam**:
An explicit extension point where a **Derived project** adds product-specific behavior without editing **Template-owned** code.
_Avoid_: zone marker, local patch, override block

**Environment contract**:
The **Template-owned** set of required environment variables, with their meanings and platform defaults, that every **Derived project** must satisfy.
_Avoid_: `.env.example`, local env file, deployment secret list

**Sync conflict**:
A template sync state where **Template source** changes and **Derived project** changes cannot be combined safely without an explicit ownership or design decision.
_Avoid_: merge error, failed apply, broken sync

**Sync state**:
The current machine-readable template sync status of a **Derived project**.
_Avoid_: manifest, origin file, report

**Sync event log**:
The append-only record of the template sync actions and **Promotions** of a **Derived project**.
_Avoid_: sync state, changelog, report

**Origin baseline**:
The **Template revision** a **Derived project** last accepted, which template sync compares against.
_Avoid_: source of truth, lockfile, sync database

**Baseline reset**:
An explicit acceptance of a reviewed **Template revision** as the new **Origin baseline**.
_Avoid_: origin rebuild, hash fix, cleanup

**Promotion**:
An opt-in proposal to move a validated change from a **Derived project** back into the **Template source**.
_Avoid_: reverse sync, upstream sync, backport

**Promotion candidate**:
A **Derived project** change that may be proposed as a **Promotion** because it touches only **Template-owned** paths or unprotected parts of **Mixed ownership**.
_Avoid_: useful downstream change, upstreamable change

**Platform extraction**:
Reusable **Template source** behavior designed from a **Product domain** change, without copying the product-owned behavior.
_Avoid_: promotion, upstream copy, generalization by copy-paste

**Promotion label**:
The pull request label that opts a **Derived project** change into **Promotion** consideration.
_Avoid_: branch name, commit prefix, issue label

### Access

**App role**:
A user's role across the whole application, independent of any organization. The default App roles are `sudo` and `user`, and a **Derived project** may add its own.
_Avoid_: global role, user type

**App admin**:
A platform operator: a user who holds the `sudo` **App role** and whose email is on the operator allowlist. Either condition alone grants nothing. Outside billing, an App admin acts on an organization only as a member of it.
_Avoid_: sudo (that is the App role, not the person), superuser, system admin

**Organization role**:
A member's role within one organization, ranked `member < admin < owner`, where a higher role meets any lower requirement. A **Derived project** may add its own.
_Avoid_: team role, permission level

**Organization admin**:
A member whose **Organization role** is `admin` or higher in that organization.
_Avoid_: App admin, org owner (owner is one Organization role, not the only admin)

**Active organization**:
The organization a signed-in user is acting in during a session. It counts only while the user is a member of it.
_Avoid_: current org, selected tenant

**Personal organization**:
The organization a user owns from sign-up, so they can subscribe and invite members without creating one first.
_Avoid_: default organization, workspace, private organization

**Invitation**:
An offer, addressed by email, to join an organization with a given **Organization role**. It stays pending until it is accepted, rejected, canceled or expires.
_Avoid_: invite link, join request

### Files

**File**:
Binary content, such as an image or a document, that Beztack stores and serves for a **Derived project**.
_Avoid_: asset, upload, blob

**Public File**:
A **File** anyone with its link may read, for content that anonymous visitors see. Its **File kind** declares it public, and a File never changes between public and private.
_Avoid_: shared file, open file

**Private File**:
A **File** that only users allowed by the records it is attached to may read, through links that expire. A **File kind** is private unless it is declared public.
_Avoid_: protected file, internal file

**File owner**:
The organization or user a **File** belongs to, fixed when it is uploaded. Only the File owner's side can upload, attach or trash its Files. Who may read them is decided by their **Attachments**.
_Avoid_: uploader, author

**Uploader**:
The user who uploaded a **File**. Being the Uploader grants no ownership.
_Avoid_: owner, creator

**File kind**:
A declared purpose for uploads, such as a product photo, that fixes which **Files** it accepts, their **File owner**, whether they are **Public Files**, and their **Image variants**. Every File has exactly one File kind.
_Avoid_: upload route, bucket, file type

**Attachment**:
A named link from a record of a **Derived project** to a **File**, such as a product's photo. A File may have several Attachments.
_Avoid_: file reference, file field, link

**File registry**:
Beztack's record of every **File**, with its **File owner**, **Uploader**, **File kind**, **Storage location** and lifecycle state.
_Avoid_: uploads list, file index

**Storage location**:
The storage backend that holds a **File**'s bytes. The Files of one **Derived project** may live in several Storage locations.
_Avoid_: provider, bucket

**Storage quota**:
The most bytes of **Files** a **File owner** may keep: the sum of what each of its entitlements contributes, as the **Pricing catalog** declares (its tier, and later seats and storage add-ons). A **Trashed File** counts until it is purged, and **Image variants** never count.
_Avoid_: storage limit, disk space

**Storage allowance**:
The most bytes one member may upload into an organization's **Files**, set by their seat's tier. Going past it only stops that member's uploads. It never starts a **Storage overage**.
_Avoid_: personal quota, seat quota

**Storage overage**:
The state of a **File owner** that stores more than its **Storage quota** allows, which happens only when the quota drops, such as after a **Downgrade**, a cancellation or a removed seat. It starts with a grace period, after which the File owner's **Files** become read-only and **Public Files** stop being served.
_Avoid_: over limit, quota breach

**Image variant**:
A resized version of an image **File**, declared by its **File kind** and made the first time it is requested.
_Avoid_: thumbnail (one kind of variant), resize

**Staged upload**:
Bytes a browser has sent to storage that Beztack has not yet checked. Only a checked Staged upload becomes a **File**, under a key no browser was ever given.
_Avoid_: temporary file, upload

**Pending File**:
A **File** that has been uploaded but has no **Attachment**.
_Avoid_: draft file, temporary upload

**Orphaned File**:
A **Pending File** that stayed without an **Attachment** past the grace period, so Beztack removes it.
_Avoid_: unused file, dangling upload

**Trashed File**:
A **File** taken out of use that can still be restored until its retention period ends.
_Avoid_: deleted file, archived file

**Purge**:
The permanent removal of a **File**, both its bytes and its place in the **File registry**.
_Avoid_: delete, hard delete

### Subscription Billing

**Plan change**:
A move of an active **Subscription** to a different tier, a different **Billing cadence**, or both. A request for the same tier and cadence is not a Plan change.
_Avoid_: upgrade flow, downgrade flow, subscription workflow

**Plan change preview**:
An authoritative dry run of a **Plan change** under the same rules as acceptance, giving its direction, effective timing and first **Payment** amount without changing any state.
_Avoid_: estimate, UI helper

**Billing cadence**:
How often a **Subscription** renews, expressed as every N time units (weekly, monthly, yearly and so on).
_Avoid_: billing period, recurring interval

**Cadence change**:
A **Plan change** that keeps the tier and changes only the **Billing cadence**. It is neither an **Upgrade** nor a **Downgrade**, even when the amount changes, and it starts at the next renewal.
_Avoid_: period change, same-plan upgrade, same-plan downgrade

**Pricing catalog**:
The Beztack-owned catalog of **Subscription** plans: tier identity and rank, **Billing cadence** choices, prices, features, limits and permissions. The Pricing catalog, not the provider's price, decides how a **Plan change** is classified.
_Avoid_: provider products, product list

**Payment integration**:
A provider-native application or credential boundary that isolates **Subscriptions**. A **Merchant** may have many, and each **Subscription** belongs to exactly one.
_Avoid_: integration, Beztack namespace, Mercado Pago integrator ID

**Mercado Pago Application**:
The **Payment integration** boundary at Mercado Pago. It is not the Mercado Pago integrator ID.
_Avoid_: Mercado Pago integrator ID, merchant account, provider app

**Payment provider**:
An external payment platform Beztack uses, such as Polar, Mercado Pago or Creem. One Payment provider can serve many **Payment integrations**.
_Avoid_: provider, merchant, integration

**Merchant**:
The seller account at a **Payment provider** that receives payments. Its **Payment integrations** must not expose each other's **Subscriptions**.
_Avoid_: integration, customer, subscription owner

**Upgrade**:
A **Plan change** to a higher-ranked tier in the **Pricing catalog**. It takes effect once **Payment** is confirmed, and its first Payment is the new price minus the unused value of the current paid period.
_Avoid_: upgrade flow

**Downgrade**:
A **Plan change** to a lower-ranked tier in the **Pricing catalog**. The current tier and **Billing cadence** stay until the paid period ends.
_Avoid_: downgrade flow

**Pending Plan change**:
A **Plan change** Beztack has accepted that takes effect at renewal. **Downgrades** and **Cadence changes** wait as Pending Plan changes. A **Subscription** has at most one, a newer one replaces it, and the customer may cancel it before renewal.
_Avoid_: provider trial, pending subscription

**Provider-confirmed Plan change**:
A **Plan change** whose target terms the **Payment provider** has accepted. Beztack has not accepted it until its **Pending Plan change** is stored.
_Avoid_: accepted plan change, completed plan change

**Reconciling Plan change**:
A **Provider-confirmed Plan change** that Beztack has not yet accepted or applied. Users are told their **Payment** is confirmed and the change is still in progress.
_Avoid_: processing, unknown state

**Subscription**:
A recurring customer entitlement held with a **Payment provider**, which decides **Membership**. It belongs to exactly one **Payment integration** and to either a user or an organization.
_Avoid_: preapproval, recurring checkout

**Current Subscription**:
The **Subscription** Beztack treats as effective for **Membership**. A provider Subscription created for a **Pending Plan change** is not the Current Subscription before renewal.
_Avoid_: first active provider subscription, selected subscription id

**Subscription owner**:
The user who owns the **Current Subscription** when it belongs to a user. A provider's payer email alone does not make someone the owner.
_Avoid_: customer email match, provider payer

**Subscription projection**:
The Beztack process that turns provider **Subscription** and **Payment** evidence into **Membership**, and applies **Pending Plan changes** at renewal.
_Avoid_: webhook handler, subscription sync

**Membership**:
The effective access a **Subscription** grants: tier, active status, benefits, limits and organization scope.
_Avoid_: access level, entitlement state

**Admin tier override**:
A **Membership** an **App admin** sets to use a tier without a customer **Subscription** or **Payment**. While present it takes precedence over Subscription-derived Membership, and it leaves real Subscriptions untouched.
_Avoid_: test subscription, comped subscription, free checkout

**Billing manager**:
An organization member whose **Organization role** allows them to manage the organization's **Subscription**. A payer email alone does not tie a Subscription to an organization.
_Avoid_: owner-only billing user, any member

**Payment**:
A provider-confirmed charge, or attempted charge, for a **Subscription**.
_Avoid_: payment intent, checkout attempt
