import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import satoshiFont from "../assets/fonts/Satoshi-Variable.woff2?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import {
  createSeo,
  jsonLdScript,
  organizationSchema,
  schemaGraph,
  SITE_DESCRIPTION,
  websiteSchema,
} from "../lib/seo";
import { SITE_MAINTENANCE, isAlwaysOnPath } from "../lib/site-mode";
import { ComingSoon } from "../components/site/ComingSoon";
import { AdConsentBanner } from "../components/site/AdConsentBanner";

const DEFAULT_TITLE = "Palmer House Productions — Video Systems That Solve Business Problems";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => {
    const seo = createSeo({
      title: DEFAULT_TITLE,
      description: SITE_DESCRIPTION,
      pathname: "/",
    });

    return {
      meta: [
        { charSet: "utf-8" },
        { name: "viewport", content: "width=device-width, initial-scale=1" },
        {
          name: "google-site-verification",
          content: "a8FRoCjXxmlQaB-NgVcbtC38bOEmyPFRBy9JuPF-2-E",
        },
        { name: "theme-color", content: "#ffffff" },
        ...seo.meta,
      ],
      links: [
        {
          rel: "preload",
          as: "font",
          href: satoshiFont,
          type: "font/woff2",
          crossOrigin: "anonymous",
        },
        {
          rel: "stylesheet",
          href: appCss,
        },
        { rel: "icon", href: "/favicon.png", type: "image/png" },
        { rel: "apple-touch-icon", href: "/favicon.png" },
      ],
      scripts: [
        {
          // OpenAI Ads pixel (public ID). Visitors in Europe/UK time zones load it only after consent (AdConsentBanner).
          children: `window.__phpLoadAds=function(){!function(w,d,s,u){if(w.oaiq)return;var q=function(){q.q.push(arguments)};q.q=[];w.oaiq=q;var j=d.createElement(s);j.async=1;j.src=u;var f=d.getElementsByTagName(s)[0];f.parentNode.insertBefore(j,f)}(window,document,"script","https://bzrcdn.openai.com/sdk/oaiq.min.js");oaiq("init",{pixelId:"Nw2z7d44jrvrEMCiiYbJG5",debug:true});};(function(){var c=null;try{c=localStorage.getItem("php-ad-consent")}catch(e){}var tz="";try{tz=Intl.DateTimeFormat().resolvedOptions().timeZone||""}catch(e){}var eu=/^(Europe|Atlantic\\/(Reykjavik|Canary|Madeira|Azores|Faroe))/.test(tz);if(c==="granted"||(!eu&&c!=="denied"))window.__phpLoadAds();})();`,
        },
        jsonLdScript(schemaGraph(organizationSchema(), websiteSchema())),
      ],
    };
  },
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const holding = SITE_MAINTENANCE && !isAlwaysOnPath(pathname);

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      {holding ? <ComingSoon /> : <Outlet />}
      <AdConsentBanner />
    </QueryClientProvider>
  );
}
