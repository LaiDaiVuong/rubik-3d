import {
  Camera,
  ChevronDown,
  ChevronUp,
  Compass,
  Lightbulb,
  Shuffle,
  Undo2,
} from 'lucide-react';

interface BottomDockProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  isLight: boolean;
  hintEnabled: boolean;
  hintDisabled: boolean;
  remainingSteps: number;
  onToggleHint: () => void;
  isScrambling: boolean;
  isAutoSolving: boolean;
  canUndo: boolean;
  onScramble: () => void;
  onUndo: () => void;
  onResetCamera: () => void;
  onOpenScan: () => void;
}

export function BottomDock({
  collapsed,
  onToggleCollapse,
  isLight,
  hintEnabled,
  hintDisabled,
  remainingSteps,
  onToggleHint,
  isScrambling,
  isAutoSolving,
  canUndo,
  onScramble,
  onUndo,
  onResetCamera,
  onOpenScan,
}: BottomDockProps) {
  const iconBtnBase =
    'flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-xl transition-colors cursor-pointer shrink-0 disabled:opacity-35 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400';

  const neutralBtn = isLight
    ? 'text-slate-700 hover:bg-slate-900/8 hover:text-slate-950'
    : 'text-slate-200 hover:bg-white/10 hover:text-white';

  const subtleBtn = isLight
    ? 'text-slate-600 hover:bg-slate-900/8 hover:text-slate-950'
    : 'text-slate-300 hover:bg-white/10 hover:text-white';

  const surfaceCls = isLight
    ? 'border-slate-900/12 bg-white/95 shadow-xl shadow-slate-900/10'
    : 'border-white/10 bg-[#121c2c]/94 shadow-2xl';

  const showHintCount = hintEnabled && !hintDisabled && remainingSteps > 0;

  return (
    <div className="pointer-events-none flex flex-col items-center">
      {/* Collapse / Expand Handle (Zen Mode) */}
      <button
        type="button"
        onClick={(e) => {
          e.currentTarget.blur();
          onToggleCollapse();
        }}
        aria-label={collapsed ? 'Hiện thanh điều khiển' : 'Ẩn thanh điều khiển'}
        aria-expanded={!collapsed}
        title={collapsed ? 'Hiện điều khiển' : 'Thu gọn'}
        className={`pointer-events-auto mb-1.5 flex h-6 w-12 items-center justify-center rounded-full border transition-colors cursor-pointer ${
          isLight
            ? 'border-slate-900/12 bg-white/92 text-slate-500 hover:bg-slate-100 hover:text-slate-900'
            : 'border-white/10 bg-[#121c2c]/92 text-slate-400 hover:bg-[#19273d] hover:text-slate-100'
        }`}
      >
        {collapsed ? (
          <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
        )}
      </button>

      {/* Streamlined Play Controls Dock */}
      {!collapsed && (
        <nav
          aria-label="Điều khiển Rubik"
          data-testid="bottom-dock"
          className={`pointer-events-auto flex items-center gap-1 sm:gap-1.5 rounded-2xl border px-2 py-1.5 max-w-[94vw] ${surfaceCls}`}
        >
          {/* Scan 6 Faces from Photos / Camera */}
          <button
            type="button"
            disabled={isScrambling || isAutoSolving}
            data-testid="scan-btn"
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenScan();
            }}
            aria-label="Quét ảnh 6 mặt"
            title="Quét ảnh 6 mặt"
            className={`${iconBtnBase} ${neutralBtn}`}
          >
            <Camera className="h-[19px] w-[19px]" aria-hidden="true" />
          </button>

          {/* Scramble */}
          <button
            type="button"
            disabled={isScrambling || isAutoSolving}
            onClick={(e) => {
              e.currentTarget.blur();
              onScramble();
            }}
            aria-label="Xáo trộn"
            title="Xáo trộn"
            className={`${iconBtnBase} ${neutralBtn}`}
          >
            <Shuffle className="h-[19px] w-[19px]" aria-hidden="true" />
          </button>

          {/* Undo */}
          <button
            type="button"
            disabled={!canUndo || isScrambling || isAutoSolving}
            onClick={(e) => {
              e.currentTarget.blur();
              onUndo();
            }}
            aria-label="Hoàn tác"
            title="Hoàn tác (Z)"
            className={`${iconBtnBase} ${neutralBtn}`}
          >
            <Undo2 className="h-[19px] w-[19px]" aria-hidden="true" />
          </button>

          {/* Toggle Hint / Guide Assistant (shows remaining steps directly on button when active) */}
          <button
            type="button"
            disabled={hintDisabled}
            aria-pressed={showHintCount}
            data-testid="hint-btn"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleHint();
            }}
            aria-label={
              showHintCount
                ? `Tắt gợi ý, còn ${remainingSteps} bước`
                : 'Bật gợi ý'
            }
            title={
              hintDisabled
                ? 'Đã giải xong'
                : showHintCount
                  ? `Tắt gợi ý (${remainingSteps} bước)`
                  : 'Bật gợi ý (H)'
            }
            className={`flex h-10 sm:h-11 items-center justify-center rounded-xl transition-colors cursor-pointer shrink-0 disabled:opacity-35 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 ${
              showHintCount
                ? 'px-2.5 sm:px-3 gap-1.5 bg-amber-400 text-slate-950 hover:bg-amber-300'
                : `w-10 sm:w-11 ${neutralBtn}`
            }`}
          >
            <Lightbulb className="h-[19px] w-[19px] shrink-0" aria-hidden="true" />
            {showHintCount && (
              <span
                data-testid="hint-remaining-count"
                className="text-xs sm:text-sm font-bold font-mono-tabular leading-none"
              >
                {remainingSteps}
              </span>
            )}
          </button>

          <span
            aria-hidden="true"
            className={`mx-0.5 h-5 w-px shrink-0 ${
              isLight ? 'bg-slate-900/12' : 'bg-white/10'
            }`}
          />

          {/* Reset Camera Angle */}
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onResetCamera();
            }}
            aria-label="Đặt lại góc nhìn"
            title="Góc nhìn chuẩn"
            className={`${iconBtnBase} ${subtleBtn}`}
          >
            <Compass className="h-[19px] w-[19px]" aria-hidden="true" />
          </button>
        </nav>
      )}
    </div>
  );
}
