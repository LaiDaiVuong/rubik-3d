import { Shuffle, Sparkles, Trophy, X } from 'lucide-react';
import { formatTime } from './TopBarHud';

interface SolvedBannerProps {
  visible: boolean;
  elapsedMs: number;
  moveCount: number;
  isNewBest: boolean;
  isLight: boolean;
  onScramble: () => void;
  onDismiss: () => void;
}

export function SolvedBanner({
  visible,
  elapsedMs,
  moveCount,
  isNewBest,
  isLight,
  onScramble,
  onDismiss,
}: SolvedBannerProps) {
  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="solved-banner"
      className={`pointer-events-auto fixed left-1/2 top-[4.6rem] sm:top-[5.1rem] z-30 -translate-x-1/2 flex items-center gap-3 rounded-2xl border px-4 py-2.5 max-w-[94vw] ${
        isLight
          ? 'border-amber-500/45 bg-white/96 shadow-xl shadow-amber-900/12'
          : 'border-amber-400/40 bg-[#131d2e]/96 shadow-2xl shadow-amber-950/35'
      }`}
    >
      <span
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
          isLight
            ? 'bg-amber-400/25 text-amber-700'
            : 'bg-amber-400/20 text-amber-300'
        }`}
      >
        <Trophy className="h-4 w-4" aria-hidden="true" />
      </span>

      <div className="flex items-center gap-2 text-sm whitespace-nowrap">
        <span className={`font-bold ${isLight ? 'text-slate-900' : 'text-amber-200'}`}>
          6/6
        </span>
        <span aria-hidden="true" className={isLight ? 'text-slate-400' : 'text-slate-500'}>
          ·
        </span>
        <span
          className={`font-mono-tabular font-medium ${
            isLight ? 'text-slate-800' : 'text-slate-100'
          }`}
        >
          {formatTime(elapsedMs)}
        </span>
        {moveCount > 0 && (
          <>
            <span aria-hidden="true" className={isLight ? 'text-slate-400' : 'text-slate-500'}>
              ·
            </span>
            <span
              className={`font-mono-tabular ${isLight ? 'text-slate-600' : 'text-slate-300'}`}
            >
              {moveCount}
            </span>
          </>
        )}
        {isNewBest && (
          <span
            className={`text-xs font-semibold ${
              isLight ? 'text-amber-700' : 'text-amber-300'
            }`}
          >
            ★ Kỷ lục
          </span>
        )}
      </div>

      <button
        type="button"
        onClick={(e) => {
          e.currentTarget.blur();
          onScramble();
        }}
        aria-label="Xáo trộn mới"
        className="flex h-8 items-center gap-1.5 rounded-lg bg-amber-400 px-3 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-300 cursor-pointer whitespace-nowrap shrink-0"
      >
        <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Chơi tiếp</span>
      </button>

      <button
        type="button"
        onClick={(e) => {
          e.currentTarget.blur();
          onDismiss();
        }}
        aria-label="Đóng thông báo"
        className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors cursor-pointer shrink-0 ${
          isLight
            ? 'text-slate-500 hover:bg-slate-900/8 hover:text-slate-900'
            : 'text-slate-400 hover:bg-white/10 hover:text-white'
        }`}
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

interface FaceSolvedToastProps {
  visible: boolean;
  faceColorHex: string;
  solvedCount: number;
  isLight: boolean;
}

/**
 * Brief, minimal non-blocking micro-celebration badge when the player completes a single face (1..5/6).
 */
export function FaceSolvedToast({
  visible,
  faceColorHex,
  solvedCount,
  isLight,
}: FaceSolvedToastProps) {
  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="face-solved-toast"
      className={`pointer-events-none fixed left-1/2 top-[4.7rem] sm:top-[5.2rem] z-30 -translate-x-1/2 flex items-center gap-2 rounded-2xl border px-3.5 py-2 shadow-xl ${
        isLight
          ? 'border-slate-900/12 bg-white/95 text-slate-900 shadow-slate-900/10'
          : 'border-amber-300/30 bg-[#131d2e]/94 text-white shadow-black/40'
      }`}
    >
      <span
        className={`h-3.5 w-3.5 shrink-0 rounded-[4px] border ${
          isLight ? 'border-slate-900/20' : 'border-white/30'
        }`}
        style={{ backgroundColor: faceColorHex }}
        aria-hidden="true"
      />
      <Sparkles
        className={`h-3.5 w-3.5 shrink-0 ${isLight ? 'text-amber-600' : 'text-amber-300'}`}
        aria-hidden="true"
      />
      <span className="font-mono-tabular text-xs font-semibold whitespace-nowrap">
        {solvedCount}/6
      </span>
    </div>
  );
}
