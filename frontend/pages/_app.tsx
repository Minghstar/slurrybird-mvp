import type { AppProps } from "next/app";
import { Outfit } from "next/font/google";
import { Layout } from "../components/Layout";
import "leaflet/dist/leaflet.css";
import "../styles/globals.css";

const outfit = Outfit({ subsets: ["latin"], variable: "--font-sb" });

export default function SlurryBirdApp({ Component, pageProps }: AppProps) {
  return (
    <div className={`${outfit.variable} font-sans`}>
      <Layout>
        <Component {...pageProps} />
      </Layout>
    </div>
  );
}
