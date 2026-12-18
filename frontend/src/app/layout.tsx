import type { Metadata } from "next";
import { AuthProvider } from "@/contexts/AuthContext";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { Toaster } from "@/components/ui/sonner";
import { serverFetch } from "@/lib/server-api";
import { normalizeAssetUrl } from "@/lib/asset-url";
import { resolveBrandFavicon, resolveBrandLogo } from "@/lib/brand-assets";
import { buildSeoMetadata } from "@/lib/seo";
import { BRAND_FALLBACK } from "@/lib/brand-colors";
import { AppearanceProvider } from "@/contexts/AppearanceContext";
import { appearanceFontClass } from "@/lib/appearance-fonts";
import {
  APPEARANCE_USER_FONT_SCALE_DEFAULT,
  buildAppearanceCssVariables,
  renderAppearanceCss,
  type AppearanceSettings,
} from "@/lib/appearance";
import "./globals.css";
import { ConfirmHost } from "@/components/ui/confirm-dialog";

//
async function getBrandingData() {
  try {
    const response = await serverFetch("/settings/branding/public", {
      cache: "no-store",
    });
    const data = await response.json();
    const branding = data.data || {};
    return {
      ...branding,
      logoUrl: normalizeAssetUrl(branding.logoUrl),
      faviconUrl: normalizeAssetUrl(branding.faviconUrl),
    };
  } catch {
    return {};
  }
}

/**
 * The clinic's typography and calendar colours, for the document head.
 *
 * Read here rather than in a client effect so the very first paint is already
 * in the tenant's type system: applying it after hydration would show every
 * visitor the default size and font and then resettle, on every navigation
 * that reloads. Failing open returns null, and the stylesheet's own defaults —
 * which are what the application rendered before this setting existed — stand.
 */
async function getAppearanceData(): Promise<AppearanceSettings | null> {
  try {
    const response = await serverFetch("/settings/appearance/public", {
      cache: "no-store",
    });
    const data = await response.json();
    return (data.data as AppearanceSettings) || null;
  } catch {
    return null;
  }
}

/**
 * The signed-in user's own zoom, folded into the same head block.
 *
 * Unauthenticated visitors and any failure both yield the clinic default: this
 * is a display preference, and no page should fail to render because it could
 * not be read.
 */
async function getUserFontScale(): Promise<number> {
  try {
    const response = await serverFetch("/settings/appearance/me", {
      cache: "no-store",
    });
    if (!response.ok) {
      return APPEARANCE_USER_FONT_SCALE_DEFAULT;
    }
    const data = await response.json();
    return (
      Number(data?.data?.fontScale) || APPEARANCE_USER_FONT_SCALE_DEFAULT
    );
  } catch {
    return APPEARANCE_USER_FONT_SCALE_DEFAULT;
  }
}

const DEFAULT_BRANDING = {
  appName: "Klinivate EMR",
  metaTitle: "Klinivate EMR",
  metaDescription: "Advanced EMR Solution",
  // Fallbacks only \u2014 every screen reads these from Settings \u203A Branding, so a
  // tenant that picks its own palette overrides all three.
  primaryColor: BRAND_FALLBACK.primary,
  secondaryColor: BRAND_FALLBACK.secondary,
  accentColor: BRAND_FALLBACK.accent,
  currencySymbol: "\u20B9",
};

export async function generateMetadata(): Promise<Metadata> {
  const branding = await getBrandingData();
  const appName = branding.appName || DEFAULT_BRANDING.appName;
  const metadata = buildSeoMetadata({
    title: branding.metaTitle || appName || DEFAULT_BRANDING.metaTitle,
    description: branding.metaDescription || DEFAULT_BRANDING.metaDescription,
    siteName: appName,
  });

  return {
    ...metadata,
    // Pages give a bare title ("Login"); the saved app name is appended here,
    // so a rename in Settings › Branding reaches every tab title.
    title: {
      default: (metadata.title as string | undefined) || appName,
      template: `%s | ${appName}`,
    },
    icons: {
      icon: resolveBrandFavicon(branding.faviconUrl),
      apple: resolveBrandFavicon(branding.faviconUrl),
    },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [branding, appearance, userFontScale] = await Promise.all([
    getBrandingData(),
    getAppearanceData(),
    getUserFontScale(),
  ]);
  const appearanceCss = renderAppearanceCss(
    buildAppearanceCssVariables(appearance, userFontScale),
  );

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Saved colour mode for the render-style public/auth pages, set before
            first paint. Lives here (not in a nested layout) because React warns
            about <script> rendered inside components. Only affects `.render-theme`. */}
        <script
          suppressHydrationWarning
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var m=localStorage.getItem("rt-theme");var d=m==="dark"||(m!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("rt-dark",d)}catch(e){}})()`,
          }}
        />
        <style
          id="branding-styles"
          dangerouslySetInnerHTML={{
            __html: `
          :root {
            --brand-primary: ${branding.primaryColor || DEFAULT_BRANDING.primaryColor};
            --brand-secondary: ${branding.secondaryColor || DEFAULT_BRANDING.secondaryColor};
            --brand-accent: ${branding.accentColor || DEFAULT_BRANDING.accentColor};
          }
          ${appearanceCss}
        `,
          }}
        />
      </head>
      <body className={appearanceFontClass}>
        <AuthProvider>
          <ThemeProvider
            initialPrimaryColor={
              branding.primaryColor || DEFAULT_BRANDING.primaryColor
            }
            initialSecondaryColor={
              branding.secondaryColor || DEFAULT_BRANDING.secondaryColor
            }
            initialAccentColor={
              branding.accentColor || DEFAULT_BRANDING.accentColor
            }
            initialAppName={branding.appName || DEFAULT_BRANDING.appName}
            initialLogoUrl={resolveBrandLogo(branding.logoUrl)}
            initialFaviconUrl={resolveBrandFavicon(branding.faviconUrl)}
            initialCurrencySymbol={
              branding.currencySymbol || DEFAULT_BRANDING.currencySymbol
            }
          >
            <AppearanceProvider
              initialSettings={appearance}
              initialUserFontScale={userFontScale}
            >
              {children}
              <Toaster position="bottom-right" richColors />
              <ConfirmHost />
            </AppearanceProvider>
          </ThemeProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
