"use client";

import Link from "next/link";
import { CopyCommand } from "../_shared/copy-command";
import { links } from "../_shared/links";
import { Amount } from "./amount";
import { CONTENT } from "./content";
import { type Market, useMarket } from "./market-context";
import styles from "./two-markets.module.css";

const MARKETS: Market[] = ["latam", "world"];

/** The hero: one switch flips the language, the price format and the payment provider. */
export function MarketHero() {
  const { market, setMarket, switched, content } = useMarket();
  const copy = content.hero;

  return (
    <header className={styles.hero} data-market={market}>
      <nav aria-label={content.nav.label} className={styles.nav}>
        <Link className={styles.wordmark} href="/redesign/two-markets">
          Beztack
        </Link>
        <div className={styles.navLinks}>
          <Link href={links.docs}>{content.nav.docs}</Link>
          <Link href={links.quickStart}>{content.nav.quickStart}</Link>
          <a href={links.demo} rel="noopener noreferrer" target="_blank">
            {content.nav.demo}
          </a>
          <a href={links.repo} rel="noopener noreferrer" target="_blank">
            {content.nav.github}
          </a>
        </div>
      </nav>

      <div className={styles.heroBody}>
        <div className={styles.switch} role="radiogroup" aria-label={copy.switchLabel}>
          {MARKETS.map((option) => (
            <button
              aria-checked={market === option}
              className={styles.switchOption}
              key={option}
              lang={CONTENT[option].lang}
              onClick={() => setMarket(option)}
              role="radio"
              type="button"
            >
              {CONTENT[option].hero.toggle}
            </button>
          ))}
        </div>

        <div className={styles.heroGrid}>
          <div className={`${styles.heroCopy} ${switched ? styles.heroSwap : ""}`} key={market}>
            <h1 className={styles.title}>{copy.title}</h1>
            <p className={styles.lede}>{copy.lede}</p>
            <div className={styles.actions}>
              <CopyCommand
                className={styles.btnCopy}
                copiedLabel={copy.copied}
                label={copy.copy}
                labelClassName={styles.btnCopyLabel}
                prefix={<span className={styles.btnCopyPrompt}>$ </span>}
              />
              <a
                className={styles.btnLine}
                href={links.demo}
                rel="noopener noreferrer"
                target="_blank"
              >
                {copy.secondary}
              </a>
            </div>
            <p className={styles.license}>{copy.license}</p>
          </div>

          <div className={styles.priceSide}>
            <div className={styles.priceCard}>
              <div className={styles.priceTop}>
                <span>{copy.plan}</span>
                <span className={styles.providerChip}>{copy.provider}</span>
              </div>
              <div className={styles.price}>
                <Amount
                  currency={copy.price.currency}
                  fractionDigits={0}
                  locale={copy.price.locale}
                  value={copy.price.amount}
                />
              </div>
              <p className={styles.cadence}>{copy.cadence}</p>
              <p className={styles.priceNote}>
                {copy.priceNote} <code>DEFAULT_LOCALE</code>.
              </p>
            </div>
            <pre aria-label="apps/api/.env" className={styles.env}>
              <span className={styles.envFile}>apps/api/.env</span>
              {copy.env.map(({ key, value }) => (
                <span className={styles.envLine} key={key}>
                  <span className={styles.envKey}>{key}</span>=
                  <span className={styles.envValue}>"{value}"</span>
                </span>
              ))}
            </pre>
          </div>
        </div>
      </div>
    </header>
  );
}
