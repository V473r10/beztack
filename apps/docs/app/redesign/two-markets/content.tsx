import Link from "next/link";
import { links } from "../_shared/links";
import styles from "./two-markets.module.css";

/**
 * Every visible string on the page, once per market. The hero switch picks the market, and each
 * component reads its words from here through `useContent()`, so a string can never be left in one
 * language by mistake. Library names, env vars, file paths and code are not translated.
 */

export type Market = "latam" | "world";

// Test files tracked in git. Count them with:
//   git ls-files | grep -cE '\.(test|spec)\.tsx?$'
// Counted on 2026-11-21: 131 on this branch and on origin/main (4bd7969). Recount before
// publishing; the numbers in the metadata follow this constant.
export const TEST_FILES = 131;

const latam = {
  lang: "es",
  meta: {
    title: "Beztack: starter open source en TypeScript para SaaS B2B con Mercado Pago y Polar",
    description: `Starter en TypeScript con licencia MIT para SaaS B2B. Cobra en moneda local con Mercado Pago o en todo el mundo con Polar, con cambios de plan, equipos, 2FA, inglés y español, y ${TEST_FILES} archivos de test.`,
  },
  nav: {
    label: "Principal",
    docs: "Docs",
    quickStart: "Inicio rápido",
    demo: "Demo",
    github: "GitHub",
  },
  hero: {
    toggle: "Vendo en Latinoamérica",
    switchLabel: "¿Dónde vendés?",
    title: "Un starter de SaaS que cobra en pesos.",
    lede: "Para SaaS B2B, en TypeScript. Mercado Pago cobra en moneda local. Subís de plan con vista previa del prorrateo y bajás al renovar. Tras cinco intentos fallidos, un admin reintenta el cambio.",
    plan: "Plan Pro",
    cadence: "por mes",
    provider: "Mercado Pago",
    priceNote: "Ejemplo. El formato sale de",
    copy: "Copiar",
    copied: "Copiado",
    secondary: "Probá la demo",
    license: "MIT. Gratis.",
    env: [
      { key: "PAYMENT_PROVIDER", value: "mercadopago" },
      { key: "DEFAULT_CURRENCY", value: "UYU" },
      { key: "DEFAULT_LOCALE", value: "es-UY" },
    ],
    price: { amount: 1290, currency: "UYU", locale: "es-UY" },
  },
  play: {
    intl: "es-UY",
    currency: "UYU",
    /** Example prices in minor units, the way the API stores them. */
    prices: { starter: 59000, pro: 129000, team: 299000 },
    provider: "Mercado Pago",
    title: "Probá el prorrateo",
    example: "Números de ejemplo",
    current: "Plan actual",
    next: "Plan nuevo",
    days: "Días que quedan del período",
    daysLeft: (days: number, period: number) => `Quedan ${days} de ${period} días`,
    receiptTitle: "Vista previa del cambio",
    to: " a ",
    rowDays: "Días restantes",
    rowCredit: "Crédito por esos días",
    rowNew: "Precio del plan nuevo",
    rowFirst: "Primer pago",
    formula:
      "Crédito = precio actual × días restantes ÷ días del período. Primer pago = precio nuevo − crédito, con mínimo 0.",
    providerNote:
      "En Mercado Pago, subir de plan es una suscripción nueva que se paga en un redirect. Pasar de mensual a anual todavía no se puede.",
    downgradeTitle: "No se cobra nada ahora",
    downgradeText: "Bajar de plan queda en el ledger y se activa al renovar. La fila no se borra.",
    samePlan: "Elegí un plan nuevo distinto del actual para ver la vista previa.",
  },
  band: {
    label: "Stack",
    scrollLabel: "Stack, se desliza hacia los costados en pantallas chicas",
    groups: {
      billing: "Cobros",
      auth: "Acceso",
      data: "Datos",
      app: "App",
      api: "API",
      quality: "Calidad",
      email: "Correo",
    },
  },
  plan: {
    title: "Un cambio de plan, de principio a fin.",
    lede: "El prorrateo, las bajas de plan y las renovaciones fallidas son donde el código de cobros suele romperse. Todo corre sobre una sola interfaz de adaptador, así que las reglas viven en la API y no en el código de cada proveedor.",
    diagram: "Mercado Pago y Polar se conectan a PaymentProviderAdapter, que llama tu app",
    app: "Tu app",
    rules: [
      {
        when: "Después del primer pago",
        title: "Subir de plan",
        text: "La membresía cambia recién cuando el proveedor confirma el pago.",
      },
      {
        when: "En la próxima renovación",
        title: "Bajar de plan",
        text: "Espera en un ledger. Las filas nunca se borran, así que podés ver quién lo pidió y cuándo.",
      },
      {
        when: "Tras cinco intentos fallidos",
        title: "Reintento",
        text: "El cambio se marca como fallido y le aparece a un admin, que puede devolverlo a la cola.",
      },
    ],
  },
  caps: {
    title: "La API lee flags, nunca el nombre del proveedor",
    capability: "Capacidad",
    rows: [
      {
        flag: "proratedUpgrade",
        mercadoPago: {
          supported: false,
          label: "No",
          text: "Subir de plan es una suscripción nueva, que se paga en un redirect.",
        },
        polar: {
          supported: true,
          label: "Sí",
          text: "Polar cobra la diferencia prorrateada sobre la suscripción existente.",
        },
      },
      {
        flag: "cadenceChange",
        mercadoPago: {
          supported: false,
          label: "Todavía no",
          text: "Hoy la API lo rechaza. Está en la hoja de ruta.",
        },
        polar: {
          supported: true,
          label: "Sí",
          text: "Pasa la suscripción a la otra cadencia, por ejemplo de mensual a anual.",
        },
      },
    ],
    codeCaption: "capabilities en cada adaptador",
    seeType: "Ver el tipo",
    viewOnGithub: "Ver en GitHub",
    note: "Cuando un proveedor no puede hacer algo, la API lo dice en vez de adivinar. ",
    noteLink: "Leé cómo funcionan los cambios de plan",
  },
  constants: {
    title: "Tres variables eligen tu mercado. Lo demás queda igual.",
    lede: "Agregá las claves del proveedor y configurá tres variables: el acceso, los equipos, los idiomas y el área de admin quedan exactamente como están.",
  },
  bento: {
    auth: {
      title: "2FA y control de contraseñas filtradas",
      text: "Email y contraseña, códigos de una app de autenticación, y contraseñas de filtraciones conocidas rechazadas al registrarse, al cambiarla y al restablecerla. Se consulta Have I Been Pwned.",
      field: "Contraseña nueva",
      warn: "Esta contraseña apareció en una filtración de datos.",
    },
    orgs: {
      head: "Organizaciones",
      title: "Equipos y roles, con cobro por organización o por usuario",
      text: "Invitaciones, roles y equipos. Cada usuario nuevo recibe una organización propia.",
      membersLabel: "Miembros de ejemplo",
      members: ["Propietario", "Admin", "Miembro"],
      invite: "Invitar",
    },
    i18n: {
      head: "i18next e Intl",
      title: "Inglés y español",
      /** A sample of the Spanish the app ships, so it stays Spanish in both markets. */
      sample: "Ingresá el código de 6 dígitos de tu app de autenticación.",
      note: "Hoy viene con vos. Tú y usted están en la hoja de ruta.",
    },
    admin: {
      head: "Área de admin",
      title: "Reintentá cambios de plan fallidos y otorgá niveles sin cobrar",
      text: "Usuarios, analíticas, los cambios de plan que fallaron tras cinco intentos y overrides de nivel que nunca tocan al proveedor de pagos. El catálogo de planes también se sincroniza desde acá.",
      sample: "Datos de ejemplo",
      tableLabel: "Cola de admin de ejemplo",
      columns: ["Organización", "Cambio", "Acción"],
      rows: [
        { org: "Acme", change: "Pro a Team", action: "Reintentar", retry: true },
        { org: "Norte SRL", change: "Team a Pro", action: "Reintentar", retry: true },
        { org: "Lumen", change: "Free a Pro", action: "Sin cargo", retry: false },
      ],
    },
    data: {
      head: "Drizzle, PostgreSQL y Resend",
      title: "Un esquema tipado, migraciones SQL y seis plantillas de email",
      text: "Los precios son enteros en la unidad menor de la moneda, junto a un código ISO 4217.",
      mail: "React Email, enviado con Resend.",
      templatesLabel: "Las seis plantillas",
      templates: [
        "Bienvenida",
        "Restablecer contraseña",
        "Invitación a una organización",
        "Confirmación de suscripción",
        "Magic link",
        "Ejemplo",
      ],
    },
    checked: {
      head: "Vitest, Playwright y agentes de código",
      title: "Hecho para verificarse",
      text: "archivos de test. Vitest cubre la API, la app y los paquetes. Playwright corre de punta a punta, un smoke test revisa el sitio publicado y /api/health revisa la base de datos.",
      treeLabel: "Archivos para agentes",
      tree: `AGENTS.md
CONTEXT.md        glosario
llms-full.txt     toda la doc`,
      adrLabel: "Algunos de los registros de decisión",
      // Spanish titles of the English documents in docs/adr.
      adrs: [
        { id: "0002", title: "Beztack es dueño del estado del cambio de plan pendiente" },
        {
          id: "0003",
          title: "Las integraciones de pago usan los límites nativos de cada proveedor",
        },
        {
          id: "0004",
          title: "Los overrides de nivel de admin quedan fuera de los proveedores de pago",
        },
        {
          id: "0007",
          title: "Los precios son enteros en unidades menores con un código de moneda ISO 4217",
        },
      ],
      llms: "Abrir llms-full.txt",
      adrLink: "Leé los ADR (en inglés)",
    },
  },
  notYet: {
    title: "Todavía no está.",
    lede: "Beztack no tiene esto hoy. Mejor saberlo antes de clonar.",
    groups: [
      {
        group: "Cobros",
        items: ["De mensual a anual en Mercado Pago", "Stripe y otros proveedores"],
      },
      { group: "Acceso", items: ["OAuth", "Pantalla de magic link", "Passkeys", "API keys"] },
      { group: "Idioma", items: ["Elegir entre vos, tú o usted"] },
      {
        group: "Operaciones",
        items: ["Sincronización de plantillas", "Dockerfile", "Config de Cloudflare"],
      },
    ],
    faqTitle: "Preguntas",
    faq: [
      {
        question: "¿Puedo agregar otro proveedor de pagos?",
        answer: (
          <>
            Sí. Implementá <code>PaymentProviderAdapter</code> para ese proveedor y declará lo que
            puede hacer en <code>capabilities</code>. La API lee esas flags, así que sabe qué
            rechazar. Empezá por{" "}
            <Link className={styles.faqLink} href={links.payments}>
              Payments Core
            </Link>
            .
          </>
        ),
      },
      {
        question: "¿Cobro a personas o a organizaciones?",
        answer: (
          <>
            A cualquiera de las dos. <code>SUBSCRIPTION_MODE</code> es <code>user</code> u{" "}
            <code>organization</code>, y <code>organization</code> es el valor por defecto.
          </>
        ),
      },
      {
        question: "¿Qué pasa si un cambio de plan falla al renovar?",
        answer: (
          <>
            Una baja de plan, o un cambio de cadencia en un proveedor que lo soporta, espera en un
            ledger y se aplica en la próxima renovación. Tras cinco intentos fallidos se marca como
            fallido y aparece en el área de admin, donde un admin puede devolverlo a la cola.
          </>
        ),
      },
      {
        question: "¿Está disponible en español?",
        answer: (
          <>
            Sí. La app viene en inglés y en español. El español usa vos hoy, y un test falla si se
            cuela un tú. Elegir entre vos, tú o un usted formal todavía no se puede y está en la
            hoja de ruta. Los montos y las fechas siguen el idioma con Intl.{" "}
            <a
              className={styles.faqLink}
              href={`${links.repo}/blob/main/apps/ui/src/lib/i18n/locales.test.ts`}
              rel="noopener noreferrer"
              target="_blank"
            >
              Leé el test
            </a>
          </>
        ),
      },
      {
        question: "¿Cuánto cuesta?",
        answer: (
          <>Nada. Beztack tiene licencia MIT. Mercado Pago y Polar cobran sus propias comisiones.</>
        ),
      },
    ],
  },
  start: {
    title: "Un comando.",
    titleSecond: "Elegí el mercado después.",
    create: "Creá el proyecto",
    createText:
      "El CLI te pide un nombre de proyecto, una moneda por defecto y un idioma por defecto. Necesitás Node.js 22, pnpm 11 y una base PostgreSQL.",
    steps: [
      {
        title: "Instalá y configurá",
        command: "pnpm install",
        text: "Copiá los tres archivos .env.example y completá DATABASE_URL, BETTER_AUTH_SECRET y las claves de tu proveedor.",
      },
      {
        title: "Creá las tablas",
        command: "pnpm db:migrate",
        text: "Aplica las migraciones SQL a tu base de datos.",
      },
      {
        title: "Corrélo",
        command: "pnpm dev",
        text: "La UI queda en 5173, la API en 3000 y la doc en 3002.",
      },
    ],
    quickStart: "Inicio rápido",
    demo: "Demo en vivo",
    github: "GitHub",
  },
  footer: {
    license: "Licencia MIT",
    label: "Pie de página",
    docs: "Docs",
    quickStart: "Inicio rápido",
    github: "GitHub",
  },
};

export type Content = typeof latam;

const world: Content = {
  lang: "en",
  meta: {
    title: "Beztack: open-source TypeScript starter for B2B SaaS with Mercado Pago and Polar",
    description: `MIT-licensed TypeScript starter for B2B SaaS. Charges in local currency with Mercado Pago or worldwide with Polar, with plan changes, teams, 2FA, English and Spanish, and ${TEST_FILES} test files.`,
  },
  nav: {
    label: "Main",
    docs: "Docs",
    quickStart: "Quick start",
    demo: "Demo",
    github: "GitHub",
  },
  hero: {
    toggle: "I sell worldwide",
    switchLabel: "Where do you sell?",
    title: "A SaaS starter that gets paid in dollars.",
    lede: "For B2B SaaS, in TypeScript. Polar is the merchant of record. The same plan-change rules and proration preview run on both providers; where one can't do something, the API says so.",
    plan: "Pro plan",
    cadence: "per month",
    provider: "Polar",
    priceNote: "Example. The format comes from",
    copy: "Copy",
    copied: "Copied",
    secondary: "Try the live demo",
    license: "MIT. Free.",
    env: [
      { key: "PAYMENT_PROVIDER", value: "polar" },
      { key: "DEFAULT_CURRENCY", value: "USD" },
      { key: "DEFAULT_LOCALE", value: "en-US" },
    ],
    price: { amount: 29, currency: "USD", locale: "en-US" },
  },
  play: {
    intl: "en-US",
    currency: "USD",
    prices: { starter: 1200, pro: 2900, team: 6900 },
    provider: "Polar",
    title: "Play with proration",
    example: "Example numbers",
    current: "Current plan",
    next: "New plan",
    days: "Days left in the period",
    daysLeft: (days: number, period: number) => `${days} of ${period} days left`,
    receiptTitle: "Plan change preview",
    to: " to ",
    rowDays: "Days left",
    rowCredit: "Credit for those days",
    rowNew: "New plan price",
    rowFirst: "First payment",
    formula:
      "Credit = current price × days left ÷ days in the period. First payment = new price − credit, minimum 0.",
    providerNote: "Polar charges the difference on the existing subscription.",
    downgradeTitle: "Nothing is charged now",
    downgradeText: "A downgrade waits in the ledger and is applied at renewal. The row is kept.",
    samePlan: "Pick a new plan that differs from the current one to see the preview.",
  },
  band: {
    label: "Stack",
    scrollLabel: "Stack, scrolls sideways on small screens",
    groups: {
      billing: "Billing",
      auth: "Auth",
      data: "Data",
      app: "App",
      api: "API",
      quality: "Quality",
      email: "Email",
    },
  },
  plan: {
    title: "A plan change, start to finish.",
    lede: "Proration, downgrades and failed renewals are where billing code usually breaks. All of it runs on one adapter interface, so the rules live in the API and not in the provider code.",
    diagram: "Mercado Pago and Polar both plug into PaymentProviderAdapter, which your app calls",
    app: "Your app",
    rules: [
      {
        when: "After the first payment",
        title: "Upgrade",
        text: "The membership moves only when the provider confirms the payment.",
      },
      {
        when: "At the next renewal",
        title: "Downgrade",
        text: "It waits in a ledger. Rows are never deleted, so you can see who asked and when.",
      },
      {
        when: "After five failed tries",
        title: "Retry",
        text: "The change is marked failed and shows up for an admin, who can send it back to the queue.",
      },
    ],
  },
  caps: {
    title: "The API reads flags, never the provider's name",
    capability: "Capability",
    rows: [
      {
        flag: "proratedUpgrade",
        mercadoPago: {
          supported: false,
          label: "No",
          text: "An upgrade is a new subscription, paid at a redirect.",
        },
        polar: {
          supported: true,
          label: "Yes",
          text: "Polar charges the prorated difference on the existing subscription.",
        },
      },
      {
        flag: "cadenceChange",
        mercadoPago: {
          supported: false,
          label: "Not yet",
          text: "The API refuses it today. It is on the roadmap.",
        },
        polar: {
          supported: true,
          label: "Yes",
          text: "Moves the subscription to the other cadence, for example monthly to yearly.",
        },
      },
    ],
    codeCaption: "capabilities in each adapter",
    seeType: "See the type",
    viewOnGithub: "View on GitHub",
    note: "When a provider can't do something, the API says so instead of guessing. ",
    noteLink: "Read how plan changes work",
  },
  constants: {
    title: "Three variables pick your market. The rest stays put.",
    lede: "Add the provider's keys, set three variables, and sign-in, teams, languages and the admin area stay exactly as they are.",
  },
  bento: {
    auth: {
      title: "2FA and breached-password checks",
      text: "Email and password, codes from an authenticator app, and passwords from known breaches refused at sign-up, on password change and on reset. Checked against Have I Been Pwned.",
      field: "New password",
      warn: "This password appeared in a data breach.",
    },
    orgs: {
      head: "Organizations",
      title: "Teams and roles, billed per org or per user",
      text: "Invitations, roles and teams. Each new user gets an organization of their own.",
      membersLabel: "Sample members",
      members: ["Owner", "Admin", "Member"],
      invite: "Invite",
    },
    i18n: {
      head: "i18next and Intl",
      title: "English and Spanish",
      sample: "Ingresá el código de 6 dígitos de tu app de autenticación.",
      note: "Spanish ships with vos today. Tú and a formal usted are on the roadmap.",
    },
    admin: {
      head: "Admin area",
      title: "Retry failed plan changes, grant tiers without a charge",
      text: "Users, analytics, the plan changes that failed after five tries, and tier overrides that never touch the payment provider. The plan catalog syncs from here too.",
      sample: "Sample data",
      tableLabel: "Sample admin queue",
      columns: ["Organization", "Change", "Action"],
      rows: [
        { org: "Acme", change: "Pro to Team", action: "Retry", retry: true },
        { org: "Norte SRL", change: "Team to Pro", action: "Retry", retry: true },
        { org: "Lumen", change: "Free to Pro", action: "No charge", retry: false },
      ],
    },
    data: {
      head: "Drizzle, PostgreSQL and Resend",
      title: "A typed schema, SQL migrations and six email templates",
      text: "Prices are integers in the currency's minor unit, next to an ISO 4217 code.",
      mail: "React Email, sent through Resend.",
      templatesLabel: "The six templates",
      templates: [
        "Welcome",
        "Password reset",
        "Organization invitation",
        "Subscription confirmation",
        "Magic link",
        "Sample",
      ],
    },
    checked: {
      head: "Vitest, Playwright and coding agents",
      title: "Built to be checked",
      text: "test files. Vitest covers the API, the app and the packages. Playwright runs end to end, a smoke test checks the published site, and /api/health checks the database.",
      treeLabel: "Files for agents",
      tree: `AGENTS.md
CONTEXT.md        glossary
llms-full.txt     all docs`,
      adrLabel: "Some of the decision records",
      adrs: [
        { id: "0002", title: "Beztack owns Pending Plan change state" },
        { id: "0003", title: "Payment integrations use native provider boundaries" },
        { id: "0004", title: "App admin tier overrides stay outside payment providers" },
        { id: "0007", title: "Prices are integer minor units with an ISO 4217 currency code" },
      ],
      llms: "Open llms-full.txt",
      adrLink: "Read the ADRs",
    },
  },
  notYet: {
    title: "Not here yet.",
    lede: "Beztack doesn't have these today. Better to know before you clone.",
    groups: [
      {
        group: "Billing",
        items: ["Monthly to yearly on Mercado Pago", "Stripe and other providers"],
      },
      { group: "Sign-in", items: ["OAuth", "Magic link screen", "Passkeys", "API keys"] },
      { group: "Language", items: ["Choosing vos, tú or usted"] },
      { group: "Operations", items: ["Template sync", "Dockerfile", "Cloudflare config"] },
    ],
    faqTitle: "Questions",
    faq: [
      {
        question: "Can I add another payment provider?",
        answer: (
          <>
            Yes. Implement <code>PaymentProviderAdapter</code> for it and declare what it can do in{" "}
            <code>capabilities</code>. The API reads those flags, so it knows what to refuse. Start
            from{" "}
            <Link className={styles.faqLink} href={links.payments}>
              Payments Core
            </Link>
            .
          </>
        ),
      },
      {
        question: "Do I bill people or organizations?",
        answer: (
          <>
            Either one. <code>SUBSCRIPTION_MODE</code> is <code>user</code> or{" "}
            <code>organization</code>, and <code>organization</code> is the default.
          </>
        ),
      },
      {
        question: "What happens when a plan change fails at renewal?",
        answer: (
          <>
            A downgrade, or a cadence change on a provider that supports it, waits in a ledger and
            is applied at the next renewal. After five failed tries it is marked failed and shows up
            in the admin area, where an admin can send it back to the queue.
          </>
        ),
      },
      {
        question: "Is it available in Spanish?",
        answer: (
          <>
            Yes. The app ships in English and Spanish. The Spanish uses vos today, and a test fails
            if a tú slips in. Choosing vos, tú or a formal usted is not possible yet and is on the
            roadmap. Amounts and dates follow the language through Intl.{" "}
            <a
              className={styles.faqLink}
              href={`${links.repo}/blob/main/apps/ui/src/lib/i18n/locales.test.ts`}
              rel="noopener noreferrer"
              target="_blank"
            >
              Read the test
            </a>
          </>
        ),
      },
      {
        question: "How much does it cost?",
        answer: (
          <>Nothing. Beztack is MIT licensed. Mercado Pago and Polar charge their own fees.</>
        ),
      },
    ],
  },
  start: {
    title: "One command.",
    titleSecond: "Pick the market later.",
    create: "Create the project",
    createText:
      "The CLI asks for a project name, a default currency and a default locale. You need Node.js 22, pnpm 11 and a PostgreSQL database.",
    steps: [
      {
        title: "Install and configure",
        command: "pnpm install",
        text: "Copy the three .env.example files, then set DATABASE_URL, BETTER_AUTH_SECRET and your provider's keys.",
      },
      {
        title: "Create the tables",
        command: "pnpm db:migrate",
        text: "Applies the SQL migrations to your database.",
      },
      {
        title: "Run it",
        command: "pnpm dev",
        text: "The UI is on 5173, the API on 3000 and the docs on 3002.",
      },
    ],
    quickStart: "Quick start",
    demo: "Live demo",
    github: "GitHub",
  },
  footer: {
    license: "MIT licensed",
    label: "Footer",
    docs: "Docs",
    quickStart: "Quick start",
    github: "GitHub",
  },
};

export const CONTENT: Record<Market, Content> = { latam, world };
