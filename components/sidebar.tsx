// components/sidebar.tsx
"use client";

import {
  CalendarDays,
  Home,
  Search,
  ShoppingBasket,
  Sparkles,
  UtensilsCrossed,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { View } from "@/lib/types";

const items: Array<{ view: View; label: string; Icon: any }> = [
  { view: "home", label: "Home", Icon: Home },
  { view: "browse", label: "Explore", Icon: Search },
  { view: "planner", label: "Planner", Icon: CalendarDays },
  { view: "shopping", label: "Shopping", Icon: ShoppingBasket },
  { view: "meals", label: "Meals", Icon: UtensilsCrossed },
  { view: "surprise", label: "Surprise", Icon: Sparkles },
];

export function Sidebar({
  active,
  onNavigate,
  onClose,
}: {
  active: View;
  onNavigate: (view: View) => void;
  mobileOpen?: boolean;
  onClose?: () => void;
  userEmail?: string;
  userName?: string;
  dark?: boolean;
  onToggleTheme?: () => void;
}) {
  const go = (v: View) => {
    onNavigate(v);
    onClose?.();
  };

  const tab = (isActive: boolean) =>
    `relative ml-2 flex w-[calc(100%-0.5rem)] flex-col items-center gap-0.5 rounded-l-2xl py-2.5 text-[10px] font-semibold transition-colors ${
      isActive
        ? "rail-tab-active bg-background text-primary"
        : "text-muted-foreground hover:bg-background/50 hover:text-foreground"
    }`;

  return (
    <>
      {/* DESKTOP RAIL */}
      <aside className="fixed inset-y-0 left-0 z-50 hidden w-[88px] flex-col bg-rail md:flex">
        {/* LOGO: to change it, replace public/logos/icon-192.png with your own file (same name) */}
        <button
          onClick={() => go("home")}
          aria-label="PikaPlan home"
          className="mx-auto mt-4 flex size-12 shrink-0 items-center justify-center rounded-2xl shadow-md transition hover:scale-105"
        >
          <img src="/logos/icon-192.png" alt="PikaPlan" className="size-full object-contain" />
        </button>

        <nav
          aria-label="Main navigation"
          className="mt-3 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overflow-x-hidden py-5 [scrollbar-width:none]"
        >
          {items.map(({ view, label, Icon }) => (
            <button
              key={view}
              onClick={() => go(view)}
              className={tab(active === view)}
              aria-current={active === view ? "page" : undefined}
            >
              <Icon className="size-5" />
              {label}
            </button>
          ))}
        </nav>
      </aside>

      {/* MOBILE BOTTOM BAR - iPhone Style Full Width */}
      <nav aria-label="Main navigation" className="fixed inset-x-0 bottom-0 z-50 md:hidden">
        <div className="flex w-full items-end justify-around border-t border-border bg-card px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 shadow-[0_-8px_24px_-12px_rgba(0,0,0,0.35)]">
          {items.slice(0, 5).map(({ view, label, Icon }) => {
            const isActive = active === view;
            return (
              <button
                key={view}
                onClick={() => go(view)}
                aria-current={isActive ? "page" : undefined}
                className="flex w-full flex-1 flex-col items-center gap-1"
              >
                <span
                  className={`flex items-center justify-center rounded-full transition-all duration-300 ${
                    isActive
                      ? "-mt-6 size-12 bg-primary text-primary-foreground shadow-lg ring-[6px] ring-background"
                      : "size-8 text-muted-foreground"
                  }`}
                >
                  <Icon className="size-5" />
                </span>
                <span className={`text-[10px] font-semibold ${isActive ? "text-foreground" : "text-muted-foreground"}`}>
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}