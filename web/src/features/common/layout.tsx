/**
 * Every signed-in page's frame: the logo (the way home) and the app's few pages. The balance sheet is the app, so
 * there's no menu to open; a page added around it goes in PAGES. A phone has them as tabs under the page's name.
 */
import { Link, useRouterState } from "@tanstack/react-router";
import { useSyncExternalStore, type ReactNode } from "react";
import { Logo, Mark } from "~/features/common/brand";
import { Banner } from "~/features/common/ds";
import { Chip, I, type Glyph } from "~/features/common/icons";

const PAGES: readonly {
  to: "/" | "/goals" | "/offset" | "/what-if" | "/early-retirement" | "/settings";
  label: string;
  short?: string;
  g: Glyph;
  also?: string;
}[] = [
  { to: "/", label: "Balance sheet", short: "Sheet", g: I.networth, also: "/update" },
  { to: "/goals", label: "Goals", g: I.goal },
  { to: "/offset", label: "Mortgage offset", short: "Offset", g: I.loan },
  { to: "/what-if", label: "What if", g: I.rules },
  { to: "/early-retirement", label: "Early retirement", short: "Retire", g: I.retire },
  { to: "/settings", label: "Settings", g: I.settings },
];

/** Whether this device has a network connection, kept up to date. */
function useOnline(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener("online", onChange);
      window.addEventListener("offline", onChange);
      return () => {
        window.removeEventListener("online", onChange);
        window.removeEventListener("offline", onChange);
      };
    },
    () => navigator.onLine,
    () => true,
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const online = useOnline();
  const page = PAGES.find((p) => path === p.to || path === p.also);
  const title = path === "/update" ? "Update balances" : (page?.label ?? "");
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 hidden px-7 pt-4 sm:block">
        <div className="mx-auto flex min-h-16 max-w-[1360px] items-center justify-between gap-6 rounded-[20px] border border-line bg-tile py-2 pr-3 pl-5 shadow-[var(--shadow-card)]">
          <Link to="/" className="flex text-ink no-underline" aria-label="WheresMyMoney, balance sheet">
            <Logo />
          </Link>
          <nav aria-label="Pages" className="flex gap-1">
            {PAGES.map((p) => (
              <Link
                key={p.to}
                to={p.to}
                activeProps={{}}
                aria-current={p === page ? "page" : undefined}
                className="press inline-flex min-h-11 items-center rounded-xl px-3.5 text-[14px] font-medium text-ink-2 no-underline hover:bg-raised hover:text-ink aria-[current=page]:bg-teal/15 aria-[current=page]:font-semibold aria-[current=page]:text-teal"
              >
                {p.label}
              </Link>
            ))}
          </nav>
        </div>
      </header>

      {/* Phone: the mark is the way home, then the page's name, and Settings. */}
      <header className="flex items-center gap-3 px-4 pt-[max(env(safe-area-inset-top),14px)] pb-1 sm:hidden">
        <Link to="/" aria-label="Balance sheet" className="press flex size-11 flex-none items-center justify-center">
          <Mark size={32} />
        </Link>
        <h1 className="m-0 min-w-0 flex-1 text-[22px] leading-7 font-semibold tracking-[-0.02em]">{title}</h1>
        <Link
          to="/settings"
          activeProps={{}}
          aria-label="Settings"
          aria-current={path === "/settings" ? "page" : undefined}
          className="press flex size-11 flex-none items-center justify-center"
        >
          <Chip g={I.settings} tone={path === "/settings" ? "grad" : "neutral"} size="md" />
        </Link>
      </header>
      {path !== "/settings" && path !== "/update" && (
        <nav
          aria-label="Pages"
          className="mx-4 mt-2 flex gap-0.5 rounded-[16px] border border-line bg-tile p-1 sm:hidden"
        >
          {PAGES.filter((p) => p.to !== "/settings").map((p) => (
            <Link
              key={p.to}
              to={p.to}
              activeProps={{}}
              aria-current={p === page ? "page" : undefined}
              className="press flex min-h-11 flex-1 items-center justify-center rounded-xl text-[14px] font-semibold text-ink-3 no-underline aria-[current=page]:bg-teal/15 aria-[current=page]:text-teal"
            >
              {p.short ?? p.label}
            </Link>
          ))}
        </nav>
      )}

      <main key={path} className="screen mx-auto flex max-w-[1360px] flex-col gap-4 px-4 pt-3 pb-14 sm:px-7 sm:pt-6">
        {!online && (
          <Banner g={I.shield} tone="bad" title="You're offline">
            Showing what you saw last. Nothing can be saved until you're back online.
          </Banner>
        )}
        {children}
      </main>
    </div>
  );
}
