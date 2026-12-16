import type { Metadata } from "next";
import { Big_Shoulders, Hanken_Grotesk } from "next/font/google";
import { CONTENT } from "./content";
import { LandingBody } from "./landing-body";
import { MarketProvider } from "./market-context";
import styles from "./two-markets.module.css";

const display = Big_Shoulders({
  subsets: ["latin"],
  axes: ["opsz"],
  variable: "--font-markets-display",
});

const body = Hanken_Grotesk({
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  variable: "--font-markets-body",
});

// The page opens on the Latin America market, so that is the language of the static metadata.
// The client swaps the tab title and the descriptions when someone picks the other market.
const { title, description } = CONTENT.latam.meta;

export const metadata: Metadata = {
  title,
  description,
  openGraph: { type: "website", title, description },
};

export default function TwoMarketsLanding() {
  return (
    <MarketProvider>
      <LandingBody className={`${styles.page} ${display.variable} ${body.variable}`} />
    </MarketProvider>
  );
}
