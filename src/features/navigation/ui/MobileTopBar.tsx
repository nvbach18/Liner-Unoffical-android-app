import { memo } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { LeftLine } from "@mingcute/react";
import { ProfileModalTestButton } from "@/features/profile";
import { SidebarStatusBadge } from "@/features/connectivity";
import { useTranslation } from "@/languages";

function MobileTopBar() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { t } = useTranslation();

  const isRootRoute =
    pathname === "/" || pathname === "/home" || pathname === "/library";

  return (
    <header
      className="relative z-[45] shrink-0 select-none bg-bg-primary/85 backdrop-blur-2xl border-b border-border-alpha-14"
      style={{
        paddingTop: "var(--app-safe-top)",
        paddingLeft: "max(14px, var(--app-safe-left))",
        paddingRight: "max(14px, var(--app-safe-right))",
      }}
    >
      <div className="flex h-[52px] items-center justify-between gap-[10px]">
        <div className="flex min-w-0 items-center gap-[10px]">
          {isRootRoute ? (
            <Link
              to="/"
              aria-label="Liner"
              draggable={false}
              className="flex items-center gap-[9px] active:scale-95 transition-transform"
            >
              <svg
                width="30"
                height="23"
                viewBox="0 0 45 35"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
                className="h-[23px] w-auto select-none fill-accent-brand-text"
              >
                <path d="M4 0C1.79086 0 0 1.79086 0 4V27.2081C0 30.2751 3.30951 32.201 5.97608 30.6859L13.9629 26.1478C16.6295 24.6327 19.939 26.5587 19.939 29.6256V31C19.939 33.2091 21.7298 35 23.939 35H41C43.2091 35 45 33.2091 45 31V27.5586C45 25.3494 43.2091 23.5586 41 23.5586H35.2783C33.0691 23.5586 31.2783 21.7677 31.2783 19.5586V10.0519C31.2783 6.98497 27.9688 5.05899 25.3022 6.57411L17.3153 11.1121C14.6488 12.6273 11.3393 10.7013 11.3393 7.63433V4C11.3393 1.79086 9.54843 0 7.33929 0H4Z" />
              </svg>
              <span className="text-[17px] font-[650] tracking-[-0.02em] text-text-primary">
                {pathname === "/library"
                  ? t("common.sidebar.library") || "Library"
                  : "Liner"}
              </span>
            </Link>
          ) : (
            <button
              type="button"
              aria-label={t("login.btn_back") || "Back"}
              onClick={() => navigate(-1)}
              className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-full border-0 bg-fill text-text-primary active:scale-95 transition-transform cursor-pointer"
            >
              <LeftLine size={20} />
            </button>
          )}
        </div>

        <div className="flex items-center gap-[8px] shrink-0">
          <SidebarStatusBadge />
          <div className="scale-[0.88] origin-right">
            <ProfileModalTestButton />
          </div>
        </div>
      </div>
    </header>
  );
}

export default memo(MobileTopBar);
