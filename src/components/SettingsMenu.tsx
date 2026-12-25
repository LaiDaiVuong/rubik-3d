import { useEffect, useRef } from 'react';
import { Gauge, Layers, Palette, Settings, Volume2, VolumeX } from 'lucide-react';
import {
  BACKGROUND_THEME_ORDER,
  BACKGROUND_THEMES,
  BackgroundThemeId,
  CubeFinish,
  GraphicsQuality,
} from '../cube/types';

interface SettingsMenuProps {
  open: boolean;
  onToggleOpen: () => void;
  onClose: () => void;
  isLight: boolean;
  muted: boolean;
  onToggleMute: () => void;
  graphicsQuality: GraphicsQuality;
  onSelectQuality: (q: GraphicsQuality) => void;
  finish: CubeFinish;
  onSelectFinish: (f: CubeFinish) => void;
  bgTheme: BackgroundThemeId;
  onSelectBgTheme: (t: BackgroundThemeId) => void;
}

const QUALITY_OPTIONS: { id: GraphicsQuality; label: string }[] = [
  { id: 'low', label: 'Thấp' },
  { id: 'medium', label: 'Vừa' },
  { id: 'high', label: 'Cao' },
];

const FINISH_OPTIONS: { id: CubeFinish; label: string }[] = [
  { id: 'uv-gloss', label: 'UV' },
  { id: 'matte', label: 'Nhám' },
  { id: 'carbon', label: 'Carbon' },
];

export function SettingsMenu({
  open,
  onToggleOpen,
  onClose,
  isLight,
  muted,
  onToggleMute,
  graphicsQuality,
  onSelectQuality,
  finish,
  onSelectFinish,
  bgTheme,
  onSelectBgTheme,
}: SettingsMenuProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);

  // Close popover cleanly on outside pointerdown
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [open, onClose]);

  const panelCls = isLight
    ? 'border-slate-900/12 bg-white/97 text-slate-800 shadow-2xl shadow-slate-900/15'
    : 'border-white/12 bg-[#121c2c]/96 text-slate-100 shadow-2xl shadow-black/50';

  const labelCls = isLight ? 'text-slate-500' : 'text-slate-400';

  const segGroupCls = isLight
    ? 'bg-slate-900/6 border border-slate-900/8'
    : 'bg-white/6 border border-white/8';

  const segActiveCls = isLight
    ? 'bg-slate-900 text-white shadow-sm'
    : 'bg-amber-400 text-slate-950 font-semibold';

  const segIdleCls = isLight
    ? 'text-slate-600 hover:text-slate-950'
    : 'text-slate-300 hover:text-white';

  return (
    <div ref={rootRef} className="pointer-events-auto relative">
      {/* Corner Settings Gear Button */}
      <button
        type="button"
        aria-label="Cài đặt"
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Cài đặt"
        data-testid="settings-btn"
        onClick={(e) => {
          e.currentTarget.blur();
          onToggleOpen();
        }}
        className={`flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl border transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 ${
          open
            ? isLight
              ? 'border-slate-900/20 bg-slate-900 text-white shadow-md'
              : 'border-amber-400/50 bg-amber-400 text-slate-950 shadow-md'
            : isLight
              ? 'border-slate-900/12 bg-white/92 text-slate-700 hover:bg-white hover:text-slate-950 shadow-sm'
              : 'border-white/12 bg-[#121c2c]/90 text-slate-200 hover:bg-[#19273d] hover:text-white shadow-lg'
        }`}
      >
        <Settings
          className={`h-[18px] w-[18px] transition-transform duration-300 ${open ? 'rotate-45' : ''}`}
          aria-hidden="true"
        />
      </button>

      {/* Compact Floating Settings Popover */}
      {open && (
        <div
          role="dialog"
          aria-label="Cài đặt đồ họa và âm thanh"
          data-testid="settings-panel"
          className={`absolute right-0 top-12 sm:top-[3.1rem] z-40 w-[256px] rounded-2xl border p-3.5 flex flex-col gap-3.5 ${panelCls}`}
        >
          {/* 1. Sound Toggle */}
          <div className="flex items-center justify-between gap-2">
            <span className={`flex items-center gap-2 text-xs font-medium ${labelCls}`}>
              {muted ? (
                <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Âm thanh
            </span>
            <button
              type="button"
              aria-pressed={!muted}
              aria-label={muted ? 'Bật âm thanh' : 'Tắt âm thanh'}
              data-testid="settings-mute-btn"
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMute();
              }}
              className={`flex h-7 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors cursor-pointer ${
                muted
                  ? isLight
                    ? 'bg-slate-900/8 text-slate-500 hover:text-slate-900'
                    : 'bg-white/8 text-slate-400 hover:text-white'
                  : isLight
                    ? 'bg-slate-900 text-white'
                    : 'bg-amber-400 text-slate-950 font-semibold'
              }`}
            >
              {muted ? 'Tắt' : 'Bật'}
            </button>
          </div>

          <span
            aria-hidden="true"
            className={`h-px w-full ${isLight ? 'bg-slate-900/8' : 'bg-white/8'}`}
          />

          {/* 2. Graphics Quality Preset (Low / Medium / High for weak devices) */}
          <div className="flex flex-col gap-1.5">
            <span className={`flex items-center gap-2 text-xs font-medium ${labelCls}`}>
              <Gauge className="h-3.5 w-3.5" aria-hidden="true" />
              Đồ họa
            </span>
            <div
              role="group"
              aria-label="Chất lượng đồ họa"
              className={`grid grid-cols-3 gap-1 rounded-xl p-0.5 ${segGroupCls}`}
            >
              {QUALITY_OPTIONS.map((opt) => {
                const active = opt.id === graphicsQuality;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    data-testid={`quality-${opt.id}`}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onSelectQuality(opt.id);
                    }}
                    className={`h-7 rounded-lg text-xs transition-colors cursor-pointer ${
                      active ? segActiveCls : segIdleCls
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Surface Material Finish */}
          <div className="flex flex-col gap-1.5">
            <span className={`flex items-center gap-2 text-xs font-medium ${labelCls}`}>
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              Bề mặt
            </span>
            <div
              role="group"
              aria-label="Chất liệu bề mặt"
              className={`grid grid-cols-3 gap-1 rounded-xl p-0.5 ${segGroupCls}`}
            >
              {FINISH_OPTIONS.map((opt) => {
                const active = opt.id === finish;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    data-testid={`finish-${opt.id}`}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onSelectFinish(opt.id);
                    }}
                    className={`h-7 rounded-lg text-xs transition-colors cursor-pointer ${
                      active ? segActiveCls : segIdleCls
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. Studio Background Swatches */}
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className={`flex items-center gap-2 text-xs font-medium ${labelCls}`}>
              <Palette className="h-3.5 w-3.5" aria-hidden="true" />
              Màu nền
            </span>
            <div className="flex items-center gap-2" role="group" aria-label="Màu nền">
              {BACKGROUND_THEME_ORDER.map((id) => {
                const theme = BACKGROUND_THEMES[id];
                const active = id === bgTheme;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={active}
                    aria-label={theme.labelVi}
                    title={theme.labelVi}
                    data-testid={`bg-theme-${id}`}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onSelectBgTheme(id);
                    }}
                    style={{ backgroundColor: theme.swatchHex }}
                    className={`h-6 w-6 rounded-full border transition-transform cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 ${
                      theme.isLight ? 'border-slate-400/70' : 'border-white/30'
                    } ${
                      active
                        ? isLight
                          ? 'scale-110 ring-2 ring-amber-500 ring-offset-2 ring-offset-white'
                          : 'scale-110 ring-2 ring-amber-400 ring-offset-2 ring-offset-[#121c2c]'
                        : 'hover:scale-105'
                    }`}
                  />
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
