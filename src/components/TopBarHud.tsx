import { useEffect, useRef } from 'react';
import { BackgroundThemeId, CubeFinish, CubeSize, GraphicsQuality } from '../cube/types';
import { SettingsMenu } from './SettingsMenu';

interface TopBarHudProps {
  elapsedMs: number;
  moveCount: number;
  bestTimeMs: number | null;
  cubeSize: CubeSize;
  onSelectSize: (size: CubeSize) => void;
  sizeDisabled: boolean;
  isLight: boolean;
  settingsOpen: boolean;
  onToggleSettings: () => void;
  onCloseSettings: () => void;
  muted: boolean;
  onToggleMute: () => void;
  graphicsQuality: GraphicsQuality;
  onSelectQuality: (q: GraphicsQuality) => void;
  finish: CubeFinish;
  onSelectFinish: (f: CubeFinish) => void;
  bgTheme: BackgroundThemeId;
  onSelectBgTheme: (t: BackgroundThemeId) => void;
  onSecretAutoSolve: () => void;
}

const CUBE_SIZES: CubeSize[] = [2, 3, 4];

export function formatTime(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

// Uniform solved 3D Rubik face colors (bright yellow top, vivid blue left, rich red right)
const SOLVED_FACE_COLORS = {
  top: '#ffda36',
  left: '#2b7fff',
  right: '#ef3340',
} as const;

function makeIsoPoint(
  cx: number,
  cy: number,
  ux: number,
  uy: number,
  vx: number,
  vy: number,
  u: number,
  v: number,
): string {
  const x = cx + ux * u + vx * v;
  const y = cy + uy * u + vy * v;
  return `${x.toFixed(2)},${y.toFixed(2)}`;
}

/**
 * Glossy, full-color solved 3D isometric Rubik's Cube icon with uniform N×N tiles per face,
 * crisp dark ABS body grooves, 3D specular highlight, and directional volume shading.
 */
function IsometricCubeIcon({
  size,
  pixelSize = 36,
  idPrefix,
}: {
  size: CubeSize;
  pixelSize?: number;
  idPrefix: string;
}) {
  const cx = 20;
  const cy = 20.2;
  const L = 16.6;
  const cos30 = 0.8660254;
  const sin30 = 0.5;

  const lx = -L * cos30;
  const ly = -L * sin30;
  const rx = L * cos30;
  const ry = -L * sin30;
  const dx = 0;
  const dy = L;

  const B = L + 1.35;
  const shellPoints = [
    `${cx.toFixed(2)},${(cy - B).toFixed(2)}`,
    `${(cx + B * cos30).toFixed(2)},${(cy - B * sin30).toFixed(2)}`,
    `${(cx + B * cos30).toFixed(2)},${(cy + B * sin30).toFixed(2)}`,
    `${cx.toFixed(2)},${(cy + B).toFixed(2)}`,
    `${(cx - B * cos30).toFixed(2)},${(cy + B * sin30).toFixed(2)}`,
    `${(cx - B * cos30).toFixed(2)},${(cy - B * sin30).toFixed(2)}`,
  ].join(' ');

  const cellInset = size === 4 ? 0.115 : size === 3 ? 0.095 : 0.08;
  const step = 1 / size;

  const renderFaceTiles = (
    ux: number,
    uy: number,
    vx: number,
    vy: number,
    color: string,
    faceKey: string,
  ) => {
    const tiles = [];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const u0 = (c + cellInset) * step;
        const u1 = (c + 1 - cellInset) * step;
        const v0 = (r + cellInset) * step;
        const v1 = (r + 1 - cellInset) * step;

        const pts = [
          makeIsoPoint(cx, cy, ux, uy, vx, vy, u0, v0),
          makeIsoPoint(cx, cy, ux, uy, vx, vy, u1, v0),
          makeIsoPoint(cx, cy, ux, uy, vx, vy, u1, v1),
          makeIsoPoint(cx, cy, ux, uy, vx, vy, u0, v1),
        ].join(' ');

        tiles.push(
          <polygon
            key={`${faceKey}-${r}-${c}`}
            points={pts}
            fill={color}
            stroke={color}
            strokeWidth={size === 4 ? '0.4' : '0.68'}
            strokeLinejoin="round"
          />,
        );
      }
    }
    return tiles;
  };

  const topGlossPts = [
    makeIsoPoint(cx, cy, lx, ly, rx, ry, 0.03, 0.03),
    makeIsoPoint(cx, cy, lx, ly, rx, ry, 0.97, 0.03),
    makeIsoPoint(cx, cy, lx, ly, rx, ry, 0.97, 0.97),
    makeIsoPoint(cx, cy, lx, ly, rx, ry, 0.03, 0.97),
  ].join(' ');

  const rightShadePts = [
    makeIsoPoint(cx, cy, rx, ry, dx, dy, 0.02, 0.02),
    makeIsoPoint(cx, cy, rx, ry, dx, dy, 0.98, 0.02),
    makeIsoPoint(cx, cy, rx, ry, dx, dy, 0.98, 0.98),
    makeIsoPoint(cx, cy, rx, ry, dx, dy, 0.02, 0.98),
  ].join(' ');

  const glossId = `${idPrefix}-gloss-${size}`;
  const shadeId = `${idPrefix}-shade-${size}`;

  return (
    <svg
      width={pixelSize}
      height={pixelSize}
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      className="shrink-0 drop-shadow-[0_3px_5px_rgba(0,0,0,0.45)]"
    >
      <defs>
        <linearGradient id={glossId} x1="8" y1="4" x2="30" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.4" />
          <stop offset="52%" stopColor="#ffffff" stopOpacity="0.08" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={shadeId} x1="20" y1="20" x2="36" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#000000" stopOpacity="0.04" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.22" />
        </linearGradient>
      </defs>

      {/* Beveled dark ABS 3D outer shell */}
      <polygon
        points={shellPoints}
        fill="#10151f"
        stroke="#334155"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />

      {/* Solved uniform 3D faces with crisp N×N cubies */}
      {renderFaceTiles(lx, ly, rx, ry, SOLVED_FACE_COLORS.top, 't')}
      {renderFaceTiles(lx, ly, dx, dy, SOLVED_FACE_COLORS.left, 'l')}
      {renderFaceTiles(rx, ry, dx, dy, SOLVED_FACE_COLORS.right, 'r')}

      {/* Glossy top sheen & subtle right-side 3D shading */}
      <polygon points={topGlossPts} fill={`url(#${glossId})`} />
      <polygon points={rightShadePts} fill={`url(#${shadeId})`} />

      {/* Crisp bright 3D Y-edge catchlight along top seams */}
      <path
        d={`M${cx.toFixed(1)},${cy.toFixed(1)} L${(cx + lx).toFixed(1)},${(cy + ly).toFixed(1)} M${cx.toFixed(1)},${cy.toFixed(1)} L${(cx + rx).toFixed(1)},${(cy + ry).toFixed(1)} M${cx.toFixed(1)},${cy.toFixed(1)} L${cx.toFixed(1)},${(cy + dy).toFixed(1)}`}
        stroke="#ffffff"
        strokeOpacity="0.24"
        strokeWidth="0.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function TopBarHud({
  elapsedMs,
  moveCount,
  bestTimeMs,
  cubeSize,
  onSelectSize,
  sizeDisabled,
  isLight,
  settingsOpen,
  onToggleSettings,
  onCloseSettings,
  muted,
  onToggleMute,
  graphicsQuality,
  onSelectQuality,
  finish,
  onSelectFinish,
  bgTheme,
  onSelectBgTheme,
  onSecretAutoSolve,
}: TopBarHudProps) {
  const logoTapCountRef = useRef(0);
  const logoTapResetRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (logoTapResetRef.current !== null) {
        window.clearTimeout(logoTapResetRef.current);
      }
    };
  }, []);

  const handleLogoTap = () => {
    if (logoTapResetRef.current !== null) {
      window.clearTimeout(logoTapResetRef.current);
      logoTapResetRef.current = null;
    }

    logoTapCountRef.current += 1;
    if (logoTapCountRef.current >= 3) {
      logoTapCountRef.current = 0;
      onSecretAutoSolve();
      return;
    }

    logoTapResetRef.current = window.setTimeout(() => {
      logoTapCountRef.current = 0;
      logoTapResetRef.current = null;
    }, 1400);
  };

  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-20 grid grid-cols-3 items-center px-3.5 py-3 sm:px-7 sm:py-4">
      {/* Left: Minimal Colorful Solved 3D Brand Emblem (hidden 3-tap auto-solve trigger) */}
      <button
        type="button"
        data-testid="brand-logo"
        aria-label="Rubik 3D"
        onClick={(e) => {
          e.currentTarget.blur();
          handleLogoTap();
        }}
        className="pointer-events-auto flex items-center gap-2 justify-self-start select-none bg-transparent border-0 p-0 cursor-default focus:outline-none"
      >
        <IsometricCubeIcon size={3} pixelSize={28} idPrefix="brand" />
        <span
          className={`hidden sm:inline text-sm font-semibold tracking-tight whitespace-nowrap ${
            isLight ? 'text-slate-900' : 'text-slate-100'
          }`}
        >
          Rubik 3D
        </span>
      </button>

      {/* Top-Center: Vibrant Solved 3D Isometric Cube Mode Switcher (2×2 / 3×3 / 4×4) */}
      <div
        role="group"
        aria-label="Chế độ Rubik"
        data-testid="size-switcher"
        className={`pointer-events-auto justify-self-center flex items-center gap-1.5 rounded-2xl border p-1 shadow-xl ${
          isLight
            ? 'border-slate-900/12 bg-white/94 shadow-slate-900/10'
            : 'border-white/14 bg-[#121c2c]/94 shadow-black/40'
        }`}
      >
        {CUBE_SIZES.map((size) => {
          const active = size === cubeSize;
          return (
            <button
              key={size}
              type="button"
              disabled={sizeDisabled}
              aria-pressed={active}
              aria-label={`Chế độ ${size}x${size}`}
              title={`${size}×${size}`}
              data-testid={`size-btn-${size}`}
              onClick={(e) => {
                e.currentTarget.blur();
                onSelectSize(size);
              }}
              className={`flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-xl transition-transform transition-colors cursor-pointer disabled:cursor-wait focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 ${
                active
                  ? isLight
                    ? 'bg-slate-900/10 ring-2 ring-amber-500 scale-105'
                    : 'bg-white/14 ring-2 ring-amber-400 scale-105'
                  : isLight
                    ? 'opacity-85 hover:opacity-100 hover:bg-slate-900/6 hover:scale-105'
                    : 'opacity-85 hover:opacity-100 hover:bg-white/8 hover:scale-105'
              }`}
            >
              <IsometricCubeIcon size={size} pixelSize={36} idPrefix="mode" />
            </button>
          );
        })}
      </div>

      {/* Right: Quiet Unboxed Tabular Readouts + Corner Settings Gear */}
      <div className="flex items-center gap-2.5 sm:gap-4 justify-self-end">
        <div
          className={`flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm font-mono-tabular whitespace-nowrap ${
            isLight ? 'text-slate-700' : 'text-slate-300'
          }`}
          aria-label="Thông số giải"
        >
          <span data-testid="timer-display" aria-label="Thời gian">
            {formatTime(elapsedMs)}
          </span>
          <span aria-hidden="true" className={isLight ? 'text-slate-400' : 'text-slate-500'}>
            ·
          </span>
          <span data-testid="moves-display" aria-label="Số bước xoay">
            {moveCount}
          </span>
          {bestTimeMs !== null && (
            <>
              <span
                aria-hidden="true"
                className={`hidden md:inline ${isLight ? 'text-slate-400' : 'text-slate-500'}`}
              >
                ·
              </span>
              <span
                className={`hidden md:inline text-xs font-medium ${
                  isLight ? 'text-amber-700' : 'text-amber-300/95'
                }`}
                aria-label="Kỷ lục nhanh nhất"
              >
                ★ {formatTime(bestTimeMs)}
              </span>
            </>
          )}
        </div>

        <SettingsMenu
          open={settingsOpen}
          onToggleOpen={onToggleSettings}
          onClose={onCloseSettings}
          isLight={isLight}
          muted={muted}
          onToggleMute={onToggleMute}
          graphicsQuality={graphicsQuality}
          onSelectQuality={onSelectQuality}
          finish={finish}
          onSelectFinish={onSelectFinish}
          bgTheme={bgTheme}
          onSelectBgTheme={onSelectBgTheme}
        />
      </div>
    </div>
  );
}
