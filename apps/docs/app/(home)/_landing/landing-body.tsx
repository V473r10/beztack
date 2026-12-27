"use client";

import Link from "next/link";
import { useEffect } from "react";
import { CopyCommand } from "./copy-command";
import { links } from "./links";
import { TEST_FILES } from "./content";
import { useMarket } from "./market-context";
import { MarketHero } from "./market-hero";
import { ProrationPlayground } from "./proration-playground";
import styles from "./two-markets.module.css";

const SVGL = "https://svgl.app/library";

/** A library logo. Decorative: the name is always written next to it. */
function Logo({ src, size = 28 }: { src: string; size?: number }) {
  return (
    <img
      alt=""
      className={styles.logo}
      height={size}
      loading="lazy"
      src={src}
      style={{ height: size, width: "auto", maxWidth: size * 1.6 }}
      width={size}
    />
  );
}

const STACK_GROUPS = [
  {
    id: "billing",
    tools: [
      { name: "Mercado Pago", logo: `${SVGL}/mercado-pago.svg` },
      { name: "Polar", logo: `${SVGL}/polar-sh_light.svg` },
    ],
  },
  {
    id: "auth",
    tools: [{ name: "Better Auth", logo: `${SVGL}/better-auth_light.svg` }],
  },
  {
    id: "data",
    tools: [
      { name: "Drizzle", logo: `${SVGL}/drizzle-orm_light.svg` },
      { name: "PostgreSQL", logo: `${SVGL}/postgresql.svg` },
    ],
  },
  {
    id: "app",
    tools: [
      { name: "React", logo: `${SVGL}/react_light.svg` },
      { name: "Vite", logo: `${SVGL}/vite.svg` },
      { name: "Tailwind CSS", logo: `${SVGL}/tailwindcss.svg` },
      { name: "shadcn/ui", logo: `${SVGL}/shadcn-ui.svg` },
    ],
  },
  {
    id: "api",
    tools: [{ name: "Nitro", logo: "https://nitro.build/icon.svg" }],
  },
  {
    id: "quality",
    tools: [
      { name: "Vitest", logo: `${SVGL}/vitest.svg` },
      { name: "Playwright", logo: `${SVGL}/playwright.svg` },
    ],
  },
  {
    id: "email",
    tools: [{ name: "Resend", logo: `${SVGL}/resend-icon-black.svg` }],
  },
] as const;

function StackBand() {
  const { content } = useMarket();
  return (
    <section aria-label={content.band.label} className={styles.band}>
      {/* On a phone the groups scroll sideways, so the region must be reachable by keyboard. */}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region */}
      <div
        aria-label={content.band.scrollLabel}
        className={styles.bandInner}
        role="group"
        tabIndex={0}
      >
        {STACK_GROUPS.map((group) => (
          <div
            className={`${styles.bandGroup} ${group.id === "app" ? styles.bandWide : ""}`}
            key={group.id}
          >
            <p className={styles.bandLabel}>{content.band.groups[group.id]}</p>
            <ul className={styles.bandTools}>
              {group.tools.map((tool) => (
                <li key={tool.name}>
                  <Logo size={30} src={tool.logo} />
                  <span>{tool.name}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

function AdapterDiagram() {
  const { content } = useMarket();
  return (
    <div className={styles.diagram} role="img" aria-label={content.plan.diagram}>
      <div className={styles.diagramProviders}>
        <span className={`${styles.provider} ${styles.providerMp}`}>
          <Logo size={26} src={`${SVGL}/mercado-pago.svg`} />
          Mercado Pago
        </span>
        <span className={`${styles.provider} ${styles.providerPolar}`}>
          <Logo size={22} src={`${SVGL}/polar-sh_light.svg`} />
          Polar
        </span>
      </div>
      <svg
        aria-hidden="true"
        className={styles.diagramJoin}
        preserveAspectRatio="none"
        viewBox="0 0 40 100"
      >
        <path d="M0 25 C 24 25, 16 50, 40 50" />
        <path d="M0 75 C 24 75, 16 50, 40 50" />
      </svg>
      <span className={styles.adapter}>PaymentProviderAdapter</span>
      <span aria-hidden="true" className={styles.diagramLine} />
      <span className={styles.diagramApp}>{content.plan.app}</span>
    </div>
  );
}

const ADAPTER_FILE = "packages/payments/core/src/types.ts";

// Copied from the files above. Doc comments and the other adapter methods are left out.
const ADAPTER_SNIPPET = `export type PaymentProviderCapabilities = {
  readonly planUpgrade: boolean;
  readonly proratedUpgrade: boolean;
  readonly cadenceChange: boolean;
};

export type PaymentProviderAdapter = {
  readonly provider: PaymentProviderName;
  readonly capabilities: PaymentProviderCapabilities;
  // …
  updateSubscription(
    subscriptionId: string,
    options: UpdateSubscriptionOptions,
  ): Promise<Subscription>;
  // …
};`;

const PROVIDER_SNIPPET = `// Mercado Pago
capabilities: { cadenceChange: false, planUpgrade: false, proratedUpgrade: false },

// Polar
capabilities: { cadenceChange: true, planUpgrade: true, proratedUpgrade: true },`;

// Copied from packages/db/src/schema.ts. Columns after `interval` are left out.
const SCHEMA_SNIPPET = `export const plan = pgTable("plan", {
  id: text("id").primaryKey(),
  price: integer("price").notNull(),
  currency: text("currency").notNull(),
  interval: text("interval"),
  // …
});`;

const TOKEN =
  /(\/\/.*)|\b(export|const|type|readonly)\b|\b(true|false)\b|\b(boolean|string|integer|text|Promise)\b|\b([A-Z][A-Za-z]+)\b|\b([a-z][A-Za-z]*)(?=\??:|\()/g;

const TOKEN_CLASSES = [
  styles.tokComment,
  styles.tokKeyword,
  styles.tokBool,
  styles.tokBuiltin,
  styles.tokType,
  styles.tokProp,
] as const;

/** Highlights one line of TypeScript by hand, so the page needs no syntax library. */
function highlight(line: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const match of line.matchAll(TOKEN)) {
    const index = match.index ?? 0;
    if (index > last) {
      parts.push(line.slice(last, index));
    }
    const group = match.slice(1).findIndex((value) => value !== undefined);
    parts.push(
      <span className={TOKEN_CLASSES[group]} key={index}>
        {match[0]}
      </span>,
    );
    last = index + match[0].length;
  }
  if (last < line.length) {
    parts.push(line.slice(last));
  }
  return parts;
}

function Code({ source }: { source: string }) {
  return (
    <pre className={styles.codeBlock}>
      <code>
        {source.split("\n").map((line, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: static lines never reorder
          <span className={styles.codeLine} key={index}>
            {highlight(line)}
            {"\n"}
          </span>
        ))}
      </code>
    </pre>
  );
}

const MEMBER_INITIALS = ["FV", "AM", "LC"] as const;

const SAMPLE_DATE = new Date(Date.UTC(2026, 10, 12));

const INTL_ROWS = [
  { locale: "es-UY", currency: "UYU", amount: 1290 },
  { locale: "en-US", currency: "USD", amount: 29 },
] as const;

function formatSample(locale: string, currency: string, amount: number) {
  const money = new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(amount);
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(
    SAMPLE_DATE,
  );
  return { money, date };
}

function Bento() {
  const { content } = useMarket();
  const b = content.bento;
  return (
    <div className={styles.bento}>
      <article className={`${styles.tile} ${styles.tileAuth} ${styles.span4}`}>
        <div className={styles.authCopy}>
          <div className={styles.tileHead}>
            <Logo src={`${SVGL}/better-auth_light.svg`} />
            <span>Better Auth</span>
          </div>
          <h3 className={styles.tileTitle}>{b.auth.title}</h3>
          <p className={styles.tileText}>{b.auth.text}</p>
        </div>
        <div aria-hidden="true" className={styles.authDemo}>
          <div className={styles.field}>
            <span className={styles.fieldLabel}>{b.auth.field}</span>
            <span className={styles.fieldInput}>••••••••••</span>
            <span className={styles.fieldWarn}>{b.auth.warn}</span>
          </div>
          <div className={styles.otp}>
            {["4", "8", "2", "9", "1", "3"].map((digit, index) => (
              <span key={`${digit}-${index}`}>{digit}</span>
            ))}
          </div>
        </div>
      </article>

      <article className={`${styles.tile} ${styles.tileWhite} ${styles.span2}`}>
        <div className={styles.tileHead}>
          <span>{b.orgs.head}</span>
        </div>
        <h3 className={styles.tileTitle}>{b.orgs.title}</h3>
        <p className={styles.tileText}>{b.orgs.text}</p>
        <code className={styles.envChip}>SUBSCRIPTION_MODE=organization</code>
        <ul aria-label={b.orgs.membersLabel} className={styles.members}>
          {MEMBER_INITIALS.map((initials, index) => (
            <li key={initials}>
              <span className={styles.avatar}>{initials}</span>
              <span className={styles.role}>{b.orgs.members[index]}</span>
            </li>
          ))}
          <li>
            <span className={`${styles.avatar} ${styles.avatarInvite}`}>+</span>
            <span className={styles.role}>{b.orgs.invite}</span>
          </li>
        </ul>
      </article>

      <article className={`${styles.tile} ${styles.tileCeleste} ${styles.span2}`}>
        <div className={styles.tileHead}>
          <span>{b.i18n.head}</span>
        </div>
        <h3 className={styles.tileTitle}>{b.i18n.title}</h3>
        <div className={styles.speech}>
          {/* A sample of the Spanish the app ships: it stays Spanish in both markets. */}
          <p lang="es">{b.i18n.sample}</p>
        </div>
        <div className={styles.intl}>
          {INTL_ROWS.map((row) => {
            const sample = formatSample(row.locale, row.currency, row.amount);
            return (
              <div key={row.locale}>
                <code>{row.locale}</code>
                <strong>{sample.money}</strong>
                <span>{sample.date}</span>
              </div>
            );
          })}
        </div>
        <p className={styles.tileNote}>{b.i18n.note}</p>
      </article>

      <article className={`${styles.tile} ${styles.tileSun} ${styles.span4}`}>
        <div className={styles.adminLayout}>
          <div>
            <div className={styles.tileHead}>
              <span>{b.admin.head}</span>
            </div>
            <h3 className={styles.tileTitle}>{b.admin.title}</h3>
            <p className={styles.tileText}>{b.admin.text}</p>
          </div>
          <div className={styles.adminTable}>
            <span className={styles.sample}>{b.admin.sample}</span>
            <table aria-label={b.admin.tableLabel}>
              <thead>
                <tr>
                  {b.admin.columns.map((column) => (
                    <th key={column} scope="col">
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {b.admin.rows.map((row) => (
                  <tr key={row.org}>
                    <th scope="row">{row.org}</th>
                    <td>{row.change}</td>
                    <td>
                      <span className={row.retry ? styles.retry : styles.noCharge}>
                        {row.action}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </article>

      <article className={`${styles.tile} ${styles.tileWhite} ${styles.span3}`}>
        <div className={styles.tileHead}>
          <Logo src={`${SVGL}/drizzle-orm_light.svg`} />
          <Logo src={`${SVGL}/postgresql.svg`} />
          <Logo src={`${SVGL}/resend-icon-black.svg`} />
          <span>{b.data.head}</span>
        </div>
        <h3 className={styles.tileTitle}>{b.data.title}</h3>
        <div className={styles.dataEmail}>
          <div className={styles.dataSide}>
            <p className={styles.tileText}>{b.data.text}</p>
            <figure className={styles.tileCode}>
              <Code source={SCHEMA_SNIPPET} />
              <figcaption>
                <span>packages/db/src/schema.ts</span>
                <span>0009_prices_minor_units.sql</span>
              </figcaption>
            </figure>
          </div>
          <div className={styles.mailSide}>
            <p className={styles.tileText}>{b.data.mail}</p>
            <ul aria-label={b.data.templatesLabel} className={styles.templates}>
              {b.data.templates.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          </div>
        </div>
      </article>

      <article className={`${styles.tile} ${styles.tileNavy} ${styles.span3}`}>
        <div className={styles.tileHead}>
          <Logo src={`${SVGL}/vitest.svg`} />
          <Logo src={`${SVGL}/playwright.svg`} />
          <span>{b.checked.head}</span>
        </div>
        <h3 className={styles.tileTitle}>{b.checked.title}</h3>
        <div className={styles.checkedTests}>
          <p aria-hidden="true" className={styles.bigNumber}>
            {TEST_FILES}
          </p>
          <p className={styles.tileText}>{b.checked.text}</p>
        </div>
        <div className={styles.checkedAgents}>
          <pre aria-label={b.checked.treeLabel} className={styles.tree}>
            {b.checked.tree}
          </pre>
          <ul aria-label={b.checked.adrLabel} className={styles.adrList}>
            {b.checked.adrs.map((adr) => (
              <li key={adr.id}>
                <code>{adr.id}</code>
                <span>{adr.title}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className={styles.tileLinks}>
          <Link className={styles.tileLink} href={links.llms}>
            {b.checked.llms}
          </Link>
          <a
            className={styles.tileLink}
            href={`${links.repo}/tree/main/docs/adr`}
            rel="noopener noreferrer"
            target="_blank"
          >
            {b.checked.adrLink}
          </a>
        </div>
      </article>
    </div>
  );
}

function NotYet() {
  const { content } = useMarket();
  const n = content.notYet;
  return (
    <section aria-labelledby="not-yet-title" className={styles.section}>
      <div className={styles.faqGrid}>
        <div>
          <h2 className={styles.h2} id="not-yet-title">
            {n.title}
          </h2>
          <p className={styles.notYetLede}>{n.lede}</p>
          <div className={styles.notYet}>
            {n.groups.map((entry) => (
              <section className={styles.notYetGroup} key={entry.group}>
                <h3>{entry.group}</h3>
                <ul>
                  {entry.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
        <div className={styles.faq}>
          <h2 className={styles.faqTitle}>{n.faqTitle}</h2>
          {n.faq.map((item) => (
            <details className={styles.faqItem} key={item.question}>
              <summary>{item.question}</summary>
              <p>{item.answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

/** Keeps the tab title and the description in the language of the market the visitor picked. */
function useDocumentMeta() {
  const { content } = useMarket();
  useEffect(() => {
    document.title = content.meta.title;
    for (const selector of ['meta[name="description"]', 'meta[property="og:description"]']) {
      document.querySelector(selector)?.setAttribute("content", content.meta.description);
    }
    document
      .querySelector('meta[property="og:title"]')
      ?.setAttribute("content", content.meta.title);
  }, [content]);
}

export function LandingBody({ className }: { className: string }) {
  const { content } = useMarket();
  useDocumentMeta();
  const caps = content.caps;
  return (
    <div className={className} lang={content.lang}>
      <MarketHero />

      <main>
        <StackBand />

        <section aria-labelledby="timeline-title" className={styles.timelineSection}>
          <div className={styles.section}>
            <div className={styles.planIntro}>
              <h2 className={styles.h2} id="timeline-title">
                {content.plan.title}
              </h2>
              <p className={styles.sectionLede}>{content.plan.lede}</p>
            </div>

            <AdapterDiagram />

            <ProrationPlayground />

            <ul className={styles.rules}>
              {content.plan.rules.map((rule) => (
                <li className={styles.rule} key={rule.title}>
                  <span className={styles.ruleWhen}>{rule.when}</span>
                  <h3 className={styles.ruleTitle}>{rule.title}</h3>
                  <p className={styles.ruleText}>{rule.text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section
          aria-labelledby="capabilities-title"
          className={`${styles.section} ${styles.capSection}`}
        >
          <div className={styles.capGrid}>
            <div>
              <h2 className={styles.capTitle} id="capabilities-title">
                {caps.title}
              </h2>
              <table className={styles.capTable}>
                <thead>
                  <tr>
                    <th scope="col">
                      <span className={styles.srOnly}>{caps.capability}</span>
                    </th>
                    <th scope="col">Mercado Pago</th>
                    <th scope="col">Polar</th>
                  </tr>
                </thead>
                <tbody>
                  {caps.rows.map((row) => (
                    <tr key={row.flag}>
                      <th scope="row">
                        <code>{row.flag}</code>
                      </th>
                      {([row.mercadoPago, row.polar] as const).map((cell, index) => (
                        <td
                          data-provider={index === 0 ? "Mercado Pago" : "Polar"}
                          data-supported={cell.supported}
                          key={index === 0 ? "mp" : "polar"}
                        >
                          <strong>{cell.label}</strong>
                          <span>{cell.text}</span>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className={styles.capCode}>
              <figure className={styles.code}>
                <figcaption className={styles.codeHead}>
                  <span>{caps.codeCaption}</span>
                  <span className={styles.codeLinks}>
                    <a
                      href={`${links.repo}/blob/main/packages/payments/mercado-pago/src/adapter.ts#L477`}
                      rel="noopener noreferrer"
                      target="_blank"
                    >
                      Mercado Pago
                    </a>
                    <a
                      href={`${links.repo}/blob/main/packages/payments/polar/src/adapter.ts#L229`}
                      rel="noopener noreferrer"
                      target="_blank"
                    >
                      Polar
                    </a>
                  </span>
                </figcaption>
                <Code source={PROVIDER_SNIPPET} />
                <details className={styles.codeDetails}>
                  <summary>{caps.seeType}</summary>
                  <Code source={ADAPTER_SNIPPET} />
                  <p className={styles.codeFile}>
                    <span>{ADAPTER_FILE}</span>
                    <a
                      href={`${links.repo}/blob/main/${ADAPTER_FILE}#L235`}
                      rel="noopener noreferrer"
                      target="_blank"
                    >
                      {caps.viewOnGithub}
                    </a>
                  </p>
                </details>
              </figure>
              <p className={styles.capNote}>
                {caps.note}
                <Link className={styles.textLink} href={links.planChanges}>
                  {caps.noteLink}
                </Link>
              </p>
            </div>
          </div>
        </section>

        <section aria-labelledby="constants-title" className={styles.section}>
          <div className={styles.split}>
            <h2 className={`${styles.h2} ${styles.h2Sm}`} id="constants-title">
              {content.constants.title}
            </h2>
            <p className={styles.sectionLede}>{content.constants.lede}</p>
          </div>
          <Bento />
        </section>

        <NotYet />

        <section aria-labelledby="start-title" className={styles.start}>
          <div className={styles.startInner}>
            <h2 className={styles.startTitle} id="start-title">
              <span className={styles.startLine}>{content.start.title}</span>{" "}
              <span className={styles.startLine}>{content.start.titleSecond}</span>
            </h2>
            <ol className={styles.steps}>
              <li className={styles.stepFirst}>
                <h3>
                  <span aria-hidden="true" className={styles.stepNumber}>
                    1
                  </span>
                  {content.start.create}
                </h3>
                <div className={styles.stepFirstBody}>
                  <CopyCommand
                    className={styles.startCommand}
                    copiedLabel={content.hero.copied}
                    label={content.hero.copy}
                    labelClassName={styles.startCopy}
                    prefix={<span className={styles.startPrompt}>$ </span>}
                  />
                  <p>{content.start.createText}</p>
                </div>
              </li>
              {content.start.steps.map((step, index) => (
                <li key={step.command}>
                  <h3>
                    <span aria-hidden="true" className={styles.stepNumber}>
                      {index + 2}
                    </span>
                    {step.title}
                  </h3>
                  <code>{step.command}</code>
                  <p>{step.text}</p>
                </li>
              ))}
            </ol>
            <div className={styles.startLinks}>
              <Link href={links.quickStart}>{content.start.quickStart}</Link>
              <a href={links.demo} rel="noopener noreferrer" target="_blank">
                {content.start.demo}
              </a>
              <a href={links.repo} rel="noopener noreferrer" target="_blank">
                {content.start.github}
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer className={styles.footer}>
        <span>{content.footer.license}</span>
        <nav aria-label={content.footer.label} className={styles.footerLinks}>
          <Link href={links.docs}>{content.footer.docs}</Link>
          <Link href={links.quickStart}>{content.footer.quickStart}</Link>
          <a href={links.repo} rel="noopener noreferrer" target="_blank">
            {content.footer.github}
          </a>
        </nav>
      </footer>
    </div>
  );
}
