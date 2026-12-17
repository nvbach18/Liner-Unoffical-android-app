import { memo } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { sidebarNavItems } from "@/features/navigation/data/navigation";
import { useModalStore } from "@/features/library";
import { useTranslation } from "@/languages";
import { cn } from "@/shared/lib";

export interface MobileBottomNavProps {
  searchOpen: boolean;
  onSearchToggle: () => void;
  onCloseSearch: () => void;
}

function MobileBottomNav({
  searchOpen,
  onSearchToggle,
  onCloseSearch,
}: MobileBottomNavProps) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const settingsOpen = useModalStore((state) => state.settingsOpen);
  const toggleSettings = useModalStore((state) => state.toggleSettings);

  const isRouteActive = (href?: string) => {
    if (!href) return false;
    if (href === "/") return pathname === "/" || pathname === "/home";
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  return (
    <nav
      data-mobile-nav
      aria-label="Primary navigation"
      className="relative z-[56] shrink-0 select-none border-t border-border-alpha-14 bg-bg-surface/92 dark:bg-bg-elevated/92 backdrop-blur-2xl"
      style={{
        paddingBottom: "var(--app-safe-bottom)",
        paddingLeft: "max(8px, var(--app-safe-left))",
        paddingRight: "max(8px, var(--app-safe-right))",
      }}
    >
      <div className="grid h-[58px] grid-cols-4 items-center">
        {sidebarNavItems.map((item) => {
          const Icon = item.Icon;
          const label = t(`common.sidebar.${item.id}`) || item.label;
          const isActive =
            item.id === "search"
              ? searchOpen
              : item.id === "settings"
                ? settingsOpen
                : !searchOpen && !settingsOpen && isRouteActive(item.href);

          const handleClick = () => {
            if (item.id === "search") {
              onSearchToggle();
              return;
            }
            if (item.id === "settings") {
              onCloseSearch();
              toggleSettings();
              return;
            }
            onCloseSearch();
            if (item.href) navigate(item.href);
          };

          return (
            <button
              key={item.id}
              type="button"
              aria-current={isActive ? "page" : undefined}
              onClick={handleClick}
              className={cn(
                "flex h-full flex-col items-center justify-center gap-[3px] border-0 bg-transparent px-1 py-1 cursor-pointer active:scale-[0.94] transition-all duration-150",
                isActive ? "text-text-primary" : "text-text-tertiary",
              )}
            >
              <span
                className={cn(
                  "flex h-[30px] w-[48px] items-center justify-center rounded-full transition-colors duration-150",
                  isActive ? "bg-fill-strong" : "bg-transparent",
                )}
              >
                <Icon
                  size={22}
                  className={cn(
                    "transition-opacity duration-150",
                    isActive ? "opacity-100" : "opacity-75",
                  )}
                />
              </span>
              <span
                className={cn(
                  "max-w-full truncate text-[10.5px] leading-none",
                  isActive ? "font-[600]" : "font-[500]",
                )}
              >
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

export default memo(MobileBottomNav);
