import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Orbitron } from "next/font/google";
import { RegistraSW } from "@/components/RegistraSW";
import { Apertura } from "@/components/Apertura";

const orbitron = Orbitron({ subsets: ["latin"], weight: ["500", "800"], variable: "--font-orbitron", display: "swap" });

// Se l'animazione di apertura è già stata vista in questa scheda, la nasconde prima che compaia.
const saltaApertura = `try{if(sessionStorage.getItem("agridiag-apertura"))document.documentElement.classList.add("senza-apertura")}catch(e){}`;

export const metadata: Metadata = {
  title: "AgriDiag",
  description: "Assistenza tecnica per trattori e guide satellitari",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "AgriDiag", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="it" className={orbitron.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: saltaApertura }} />
      </head>
      <body className="antialiased">
        <Apertura />
        {children}
        <RegistraSW />
      </body>
    </html>
  );
}
