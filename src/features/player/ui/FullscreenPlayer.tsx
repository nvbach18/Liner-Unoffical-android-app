import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { usePlayerStore } from "../store/playerStore";
import { playerEngine } from "../engine/playerEngine";
import { cn } from "@/shared/lib";
import { useMobileLayout } from "@/shared/hooks";
import { Notch } from "@/shared/ui";
import { FullscreenTopNotch } from "./FullscreenTopNotch";
import { LyricsNotchStatus } from "./LyricsNotchStatus";
import { FullscreenFrameGlass } from "./FullscreenFrameGlass";
import { FullscreenCoverArt } from "./FullscreenCoverArt";
import { FullscreenTrackInfo } from "./FullscreenTrackInfo";
import { FullscreenTimeline } from "./FullscreenTimeline";
import { FullscreenTransportControls } from "./FullscreenTransportControls";
import { PlayerMorphIcon, ICON_PLAY, ICON_PAUSE } from "./morphPlayerIcons";
import { useLyricsStore, LyricsNotchControls } from "@/features/lyrics";
import { AnimatePresence, motion } from "framer-motion";
import { PlayerUiElements } from "./PlayerUiElements";
import {
  CloseLine,
  DownLine,
  Music2Fill,
  PlaylistFill,
  QuoteRightFill,
} from "@mingcute/react";
import { preloadCoverArt, useCoverSrc } from "@/features/covers";
import KawarpWrapper from "./KawarpWrapper";
import { CanvasLyricsView } from "./CanvasLyricsView";
import { useTranslation } from "@/languages";
import { useSettledLyricsLayout } from "../hooks/useSettledLyricsLayout";
import RightDrawer from "@/features/navigation/ui/RightDrawer";

const KAWARP_FADE_IN_MS = 600;

export interface FullscreenPlayerProps {
  effectsReady?: boolean;
  onClose: () => void;
}

export function FullscreenPlayer({
  effectsReady = true,
  onClose,
}: FullscreenPlayerProps) {
  const { t } = useTranslation();
  const isMobile = useMobileLayout();
  const [mobileView, setMobileView] = useState<"player" | "lyrics">("player");
  const [mobileQueueOpen, setMobileQueueOpen] = useState(false);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const status = usePlayerStore((s) => s.status);
  const nextCoverUrl = usePlayerStore(
    (s) => s.queue[s.currentIndex + 1]?.coverUrl,
  );
  const coverUrl = currentTrack?.coverUrl;
  const kawarpSrc = useCoverSrc(coverUrl);

  useEffect(() => {
    if (!currentTrack) {
      onClose();
    }
  }, [currentTrack, onClose]);

  const {
    braccatoLyrics,
    lyricsLoading,
    lyricsError,
    plainLyrics,
    instrumental,
    availableProviders,
    currentLyricsTrackId,
  } = useLyricsStore();

  const onError = useCallback((err: Error) => {
    console.error("kawarp load error:", err);
  }, []);

  const [kawarpShown, setKawarpShown] = useState(false);
  const onKawarpLoad = useCallback(() => {
    setTimeout(() => setKawarpShown(true), KAWARP_FADE_IN_MS);
  }, []);

  useEffect(() => {
    void preloadCoverArt(coverUrl);
    void preloadCoverArt(nextCoverUrl);
  }, [coverUrl, nextCoverUrl]);

  const currentTrackId = currentTrack?.id;
  const isMatchingTrack = Boolean(
    currentTrackId && currentLyricsTrackId === currentTrackId,
  );
  const hasLyrics = isMatchingTrack && braccatoLyrics.length > 0;
  const isInstrumental =
    isMatchingTrack &&
    !lyricsLoading &&
    !hasLyrics &&
    !lyricsError &&
    (instrumental || plainLyrics === "[INSTRUMENTAL]");
  const isLyricsLoading = !hasLyrics && lyricsLoading;
  const isLyricsMissing = isMatchingTrack && !hasLyrics && !lyricsLoading;
  const hasTrackQuery = Boolean(currentTrack?.title || currentTrack?.artists);
  const showLyricsControls =
    isMatchingTrack &&
    !isLyricsLoading &&
    (hasTrackQuery || availableProviders.length > (hasLyrics ? 0 : 1));
  const showTopNotch = showLyricsControls || isLyricsLoading || isLyricsMissing;
  const isCompactLayout = useSettledLyricsLayout({
    isMatchingTrack,
    lyricsLoading,
    hasLyrics,
  });

  if (isMobile) {
    const isPlaying = status === "playing";
    return (
      <div
        data-theme="dark"
        className="dark relative flex h-full w-full flex-col overflow-hidden bg-black text-white select-none"
      >
        <div className="absolute inset-0 overflow-hidden">
          <div
            aria-hidden="true"
            className="absolute inset-0"
            style={{ backgroundColor: "var(--color-bg-primary)" }}
          />
          {(kawarpSrc || coverUrl) && !kawarpShown && (
            <img
              src={kawarpSrc || coverUrl}
              alt=""
              aria-hidden="true"
              draggable={false}
              className="absolute inset-0 h-full w-full object-cover pointer-events-none"
              style={{
                filter: "blur(64px) saturate(1.3)",
                transform: "scale(1.3)",
              }}
            />
          )}
          {effectsReady ? (
            <KawarpWrapper
              src={kawarpSrc}
              onLoad={onKawarpLoad}
              onError={onError}
            />
          ) : null}
        </div>

        <div className="absolute inset-0 z-[1] bg-black/45" />

        <div
          className="relative z-10 flex h-full w-full flex-col"
          style={{
            paddingTop: "calc(10px + var(--app-safe-top))",
            paddingBottom: "calc(16px + var(--app-safe-bottom))",
            paddingLeft: "max(20px, var(--app-safe-left))",
            paddingRight: "max(20px, var(--app-safe-right))",
          }}
        >
          {/* Top Bar */}
          <div className="flex h-[44px] shrink-0 items-center justify-between gap-[10px]">
            <button
              type="button"
              aria-label={t("player.close_fullscreen")}
              onClick={onClose}
              className="inline-flex h-[40px] w-[40px] items-center justify-center rounded-full border-0 bg-white/10 text-white backdrop-blur-xl cursor-pointer active:scale-95"
            >
              <DownLine size={20} />
            </button>

            <div className="flex items-center gap-[4px] rounded-full bg-white/10 p-[3px] backdrop-blur-xl">
              <button
                type="button"
                onClick={() => setMobileView("player")}
                className={cn(
                  "inline-flex h-[32px] items-center gap-[6px] rounded-full border-0 px-[12px] text-[12.5px] font-[500] cursor-pointer transition-colors",
                  mobileView === "player"
                    ? "bg-white/20 text-white"
                    : "bg-transparent text-white/70",
                )}
              >
                <Music2Fill size={14} />
              </button>
              <button
                type="button"
                onClick={() => setMobileView("lyrics")}
                className={cn(
                  "inline-flex h-[32px] items-center gap-[6px] rounded-full border-0 px-[12px] text-[12.5px] font-[500] cursor-pointer transition-colors",
                  mobileView === "lyrics"
                    ? "bg-white/20 text-white"
                    : "bg-transparent text-white/70",
                )}
              >
                <QuoteRightFill size={14} />
              </button>
            </div>

            <button
              type="button"
              aria-label={t("common.queue") || "Queue"}
              onClick={() => setMobileQueueOpen(true)}
              className="inline-flex h-[40px] w-[40px] items-center justify-center rounded-full border-0 bg-white/10 text-white backdrop-blur-xl cursor-pointer active:scale-95"
            >
              <PlaylistFill size={18} />
            </button>
          </div>

          {mobileView === "player" ? (
            <div className="flex min-h-0 flex-1 flex-col justify-between pt-[16px]">
              <div className="flex flex-1 items-center justify-center py-[8px]">
                <div className="w-[min(84vw,350px)] shadow-[0_24px_64px_rgba(0,0,0,0.5)] rounded-[14px]">
                  <FullscreenCoverArt sizes="350px" />
                </div>
              </div>

              <div className="flex shrink-0 flex-col gap-[20px] pt-[12px]">
                <FullscreenTrackInfo onClose={onClose} />
                <FullscreenTimeline />
                <div className="py-[4px]">
                  <FullscreenTransportControls />
                </div>
              </div>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col pt-[12px]">
              {/* Compact track header while reading lyrics */}
              <div className="flex shrink-0 items-center gap-[10px] rounded-[14px] bg-white/10 p-[8px] backdrop-blur-xl">
                <div className="h-[42px] w-[42px] shrink-0 overflow-hidden rounded-[8px]">
                  <FullscreenCoverArt sizes="42px" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[14px] font-[600] text-white">
                    {currentTrack?.title}
                  </div>
                  <div className="truncate text-[12px] text-white/70">
                    {currentTrack?.artists}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={isPlaying ? "Pause" : "Play"}
                  onClick={() => void playerEngine.togglePlayPause()}
                  className="inline-flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-full border-0 bg-white/15 text-white cursor-pointer active:scale-95"
                >
                  <PlayerMorphIcon
                    icon={isPlaying ? ICON_PAUSE : ICON_PLAY}
                    size={16}
                  />
                </button>
              </div>

              {showTopNotch && (
                <div className="mt-[10px] flex shrink-0 justify-center">
                  <FullscreenTopNotch>
                    {showLyricsControls && (
                      <LyricsNotchControls hasLyrics={hasLyrics} />
                    )}
                    {isLyricsLoading && <LyricsNotchStatus kind="loading" />}
                    {isLyricsMissing && (
                      <LyricsNotchStatus
                        kind={isInstrumental ? "instrumental" : "missing"}
                      />
                    )}
                  </FullscreenTopNotch>
                </div>
              )}

              <div className="relative mt-[8px] min-h-0 flex-1 overflow-hidden">
                {hasLyrics ? (
                  <CanvasLyricsView lyrics={braccatoLyrics} />
                ) : (
                  <div className="flex h-full items-center justify-center text-center text-white/60 text-body px-6">
                    {isLyricsLoading
                      ? t("lyrics.loading") || "Loading lyrics..."
                      : isInstrumental
                        ? t("lyrics.instrumental") || "Instrumental"
                        : t("lyrics.not_found") || "No lyrics available"}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <AnimatePresence>
          {mobileQueueOpen && (
            <>
              <motion.div
                key="player-queue-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                onClick={() => setMobileQueueOpen(false)}
                className="absolute inset-0 z-[40] bg-black/55 backdrop-blur-[2px]"
              />
              <motion.aside
                key="player-queue-sheet"
                initial={{ y: "100%" }}
                animate={{ y: 0 }}
                exit={{ y: "100%" }}
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                className="absolute inset-x-0 bottom-0 z-[45] flex h-[78vh] flex-col overflow-hidden rounded-t-[20px] bg-bg-elevated shadow-[0_-16px_48px_rgba(0,0,0,0.55)]"
                style={{ paddingBottom: "var(--app-safe-bottom)" }}
              >
                <div className="flex shrink-0 items-center justify-between px-[16px] pt-[10px] pb-[4px]">
                  <span className="w-[32px]" />
                  <span className="h-[4px] w-[38px] rounded-full bg-white/25" />
                  <button
                    type="button"
                    aria-label={t("common.close") || "Close"}
                    onClick={() => setMobileQueueOpen(false)}
                    className="inline-flex h-[32px] w-[32px] items-center justify-center rounded-full border-0 bg-white/10 text-white/80 cursor-pointer active:scale-95"
                  >
                    <CloseLine size={16} />
                  </button>
                </div>
                <div className="min-h-0 flex-1 overflow-hidden">
                  <RightDrawer />
                </div>
              </motion.aside>
            </>
          )}
        </AnimatePresence>
      </div>
    );
  }

  return (
    <div
      data-theme="dark"
      className="dark relative h-full w-full overflow-hidden bg-black text-white"
    >
      <div className="absolute inset-0 overflow-hidden">
        <div
          aria-hidden="true"
          className="absolute inset-0"
          style={{ backgroundColor: "var(--color-bg-primary)" }}
        />
        {(kawarpSrc || coverUrl) && !kawarpShown && (
          <img
            src={kawarpSrc || coverUrl}
            alt=""
            aria-hidden="true"
            draggable={false}
            className="absolute inset-0 h-full w-full object-cover pointer-events-none"
            style={{
              filter: "blur(64px) saturate(1.3)",
              transform: "scale(1.3)",
            }}
          />
        )}
        {effectsReady ? (
          <KawarpWrapper
            src={kawarpSrc}
            onLoad={onKawarpLoad}
            onError={onError}
          />
        ) : null}
      </div>

      <div className="absolute inset-0 z-[1] bg-black/40" />

      <FullscreenFrameGlass />

      <div className="absolute inset-1.5 z-10 flex">
        <div className="flex-1 flex flex-col items-center justify-center gap-5">
          <PlayerUiElements
            onClose={onClose}
            layout={isCompactLayout ? "horizontal" : "vertical"}
          />
        </div>

        <div
          className={cn(
            "h-full min-h-0 flex flex-col relative overflow-hidden",
            isCompactLayout ? "grow-0 basis-0 px-0" : "grow basis-0 pl-2 pr-6",
          )}
        >
          <div
            className="flex-1 min-h-0 relative w-full h-full"
            style={{
              display: hasLyrics ? "flex" : "none",
            }}
          >
            <AnimatePresence initial={false}>
              {hasLyrics && (
                <motion.div
                  key={`lyrics-${currentTrackId}`}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0, pointerEvents: "none" }}
                  transition={{ duration: 0.22, ease: "easeInOut" }}
                  className="absolute inset-0 flex flex-col"
                >
                  <CanvasLyricsView lyrics={braccatoLyrics} />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>

      <div className="absolute top-1.5 left-1/2 z-30 flex -translate-x-1/2 justify-center pointer-events-none">
        <AnimatePresence>
          {showTopNotch && (
            <motion.div
              key="top-notch"
              initial={{ opacity: 0, y: -12 }}
              animate={{
                opacity: 1,
                y: 0,
                transition: { duration: 0.4, ease: [0.32, 0.72, 0, 1] },
              }}
              exit={{
                opacity: 0,
                y: -12,
                transition: { duration: 0.24, ease: [0.4, 0, 0.2, 1] },
              }}
            >
              <FullscreenTopNotch>
                {showLyricsControls && (
                  <LyricsNotchControls hasLyrics={hasLyrics} />
                )}
                {isLyricsLoading && <LyricsNotchStatus kind="loading" />}
                {isLyricsMissing && (
                  <LyricsNotchStatus
                    kind={isInstrumental ? "instrumental" : "missing"}
                  />
                )}
              </FullscreenTopNotch>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="absolute top-1.5 left-1.5 z-30">
        <Notch align="start" tone="glass" blur>
          <button
            type="button"
            aria-label={t("player.close_fullscreen")}
            onClick={onClose}
            data-no-window-drag
            className="inline-flex h-[26px] w-[26px] cursor-pointer items-center justify-center rounded-control border-none bg-transparent text-white/70 transition-colors select-none hover:bg-white/10 hover:text-white active:scale-95"
          >
            <DownLine size={16} />
          </button>
        </Notch>
      </div>
    </div>
  );
}

export default function PlayerPage() {
  const navigate = useNavigate();
  return <FullscreenPlayer onClose={() => navigate(-1)} />;
}
