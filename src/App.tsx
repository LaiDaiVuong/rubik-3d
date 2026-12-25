import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CubeAudioEngine } from './audio/cubeAudio';
import { BottomDock } from './components/BottomDock';
import { FaceSolvedToast, SolvedBanner } from './components/SolvedBanner';
import { TopBarHud } from './components/TopBarHud';
import {
  applyMove,
  createSolvedCube,
  describeMove,
  generateScramble,
  getSolvedFaces,
  getStandardMovesForSize,
  invertMove,
  isSolved,
} from './cube/cubeModel';
import { computeSolution, normalizeHistory } from './cube/solver';
import {
  AppPhase,
  BACKGROUND_THEME_ORDER,
  BACKGROUND_THEMES,
  BackgroundThemeId,
  CubeFinish,
  CubeMove,
  CubeSize,
  CubeState,
  DEFAULT_BG_THEME,
  FaceKey,
  GraphicsQuality,
} from './cube/types';
import { RubikSceneController } from './three/RubikScene';

const STORAGE_BEST_PREFIX = 'rubik3d_best_ms_';
const LEGACY_BEST_KEY = 'rubik3d_best_ms';
const STORAGE_FINISH_KEY = 'rubik3d_finish';
const STORAGE_BG_THEME_KEY = 'rubik3d_bg_theme';
const STORAGE_QUALITY_KEY = 'rubik3d_quality';
const FINISH_ORDER: CubeFinish[] = ['uv-gloss', 'matte', 'carbon'];
const QUALITY_ORDER: GraphicsQuality[] = ['low', 'medium', 'high'];

function loadBestTime(size: CubeSize): number | null {
  try {
    const raw =
      window.localStorage.getItem(`${STORAGE_BEST_PREFIX}${size}`) ??
      (size === 3 ? window.localStorage.getItem(LEGACY_BEST_KEY) : null);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function saveBestTime(size: CubeSize, ms: number): void {
  try {
    window.localStorage.setItem(`${STORAGE_BEST_PREFIX}${size}`, String(ms));
  } catch {
    // ignore storage failure
  }
}

function loadSavedFinish(): CubeFinish {
  try {
    const raw = window.localStorage.getItem(STORAGE_FINISH_KEY) as CubeFinish | null;
    if (raw && FINISH_ORDER.includes(raw)) return raw;
  } catch {
    // ignore storage errors
  }
  return 'uv-gloss';
}

function loadSavedBgTheme(): BackgroundThemeId {
  try {
    const raw = window.localStorage.getItem(STORAGE_BG_THEME_KEY) as BackgroundThemeId | null;
    if (raw && BACKGROUND_THEME_ORDER.includes(raw)) return raw;
  } catch {
    // ignore storage errors
  }
  return DEFAULT_BG_THEME;
}

function loadSavedQuality(): GraphicsQuality {
  try {
    const raw = window.localStorage.getItem(STORAGE_QUALITY_KEY) as GraphicsQuality | null;
    if (raw && QUALITY_ORDER.includes(raw)) return raw;
  } catch {
    // ignore storage errors
  }
  return 'high';
}

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<RubikSceneController | null>(null);
  const audioRef = useRef<CubeAudioEngine | null>(null);

  const [cubeSize, setCubeSize] = useState<CubeSize>(3);
  const [cubeState, setCubeState] = useState<CubeState>(() => createSolvedCube(3));
  const [moveHistory, setMoveHistory] = useState<CubeMove[]>([]);
  const [undoStack, setUndoStack] = useState<CubeMove[]>([]);
  const [phase, setPhase] = useState<AppPhase>('ready');

  const [moveCount, setMoveCount] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [bestTimeMs, setBestTimeMs] = useState<number | null>(() => loadBestTime(3));
  const [isNewBest, setIsNewBest] = useState(false);
  const [showSolvedBanner, setShowSolvedBanner] = useState(false);
  const [faceToast, setFaceToast] = useState<{
    visible: boolean;
    faceColorHex: string;
    solvedCount: number;
  }>({ visible: false, faceColorHex: '#ffd54a', solvedCount: 0 });
  const [solvedFaceCount, setSolvedFaceCount] = useState(6);

  const [hintEnabled, setHintEnabled] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [muted, setMuted] = useState(false);
  const [finish, setFinish] = useState<CubeFinish>(() => loadSavedFinish());
  const [bgTheme, setBgTheme] = useState<BackgroundThemeId>(() => loadSavedBgTheme());
  const [graphicsQuality, setGraphicsQuality] = useState<GraphicsQuality>(() => loadSavedQuality());

  const currentTheme = BACKGROUND_THEMES[bgTheme];
  const isLight = currentTheme.isLight;

  // Refs for stable scene callbacks without tearing down WebGL
  const cubeSizeRef = useRef<CubeSize>(cubeSize);
  cubeSizeRef.current = cubeSize;
  const cubeStateRef = useRef(cubeState);
  cubeStateRef.current = cubeState;
  const moveHistoryRef = useRef(moveHistory);
  moveHistoryRef.current = moveHistory;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const bestTimeRef = useRef(bestTimeMs);
  bestTimeRef.current = bestTimeMs;
  const moveCountRef = useRef(moveCount);
  moveCountRef.current = moveCount;
  const timerStartRef = useRef<number | null>(null);
  const elapsedRef = useRef(0);
  const wasScrambledRef = useRef(false);
  const isUndoingRef = useRef(false);
  const solvedFacesRef = useRef<Set<FaceKey>>(new Set(['px', 'nx', 'py', 'ny', 'pz', 'nz']));
  const faceToastTimerRef = useRef<number | null>(null);

  const showFaceSolvedToast = useCallback((faceColorHex: string, solvedCount: number) => {
    if (faceToastTimerRef.current !== null) {
      window.clearTimeout(faceToastTimerRef.current);
    }
    setFaceToast({ visible: true, faceColorHex, solvedCount });
    faceToastTimerRef.current = window.setTimeout(() => {
      setFaceToast((prev) => ({ ...prev, visible: false }));
      faceToastTimerRef.current = null;
    }, 2200);
  }, []);

  // Compute deterministic solution path only when idle/playing (never stall WebGL frames during scramble/auto-solve)
  const solution = useMemo(() => {
    if (phase === 'scrambling' || phase === 'solving') return [];
    return computeSolution(cubeState, moveHistory, cubeSize);
  }, [cubeState, moveHistory, phase, cubeSize]);

  const nextHintDescriptor = useMemo(() => {
    if (solution.length === 0) return null;
    return describeMove(solution[0], cubeSize, cubeState);
  }, [solution, cubeState, cubeSize]);

  const hintDisabled =
    phase === 'scrambling' ||
    phase === 'solving' ||
    phase === 'solved' ||
    solution.length === 0;

  // Automatically turn off hint once the cube is solved
  useEffect(() => {
    if (phase === 'solved' || (phase === 'ready' && solution.length === 0)) {
      setHintEnabled(false);
    }
  }, [phase, solution.length]);

  // Mirror state to document.body dataset for clean testability
  useEffect(() => {
    document.body.dataset.state = phase;
    document.body.dataset.moves = String(moveCount);
    document.body.dataset.hint = hintEnabled ? 'on' : 'off';
    document.body.dataset.size = String(cubeSize);
    document.body.dataset.theme = bgTheme;
    document.body.dataset.quality = graphicsQuality;
    document.body.dataset.solvedFaces = String(solvedFaceCount);
  }, [phase, moveCount, hintEnabled, cubeSize, bgTheme, graphicsQuality, solvedFaceCount]);

  // Live timer tick only while actively playing (10Hz updates)
  useEffect(() => {
    if (phase !== 'playing') return;
    if (timerStartRef.current === null) {
      timerStartRef.current = performance.now() - elapsedRef.current;
    }
    const id = window.setInterval(() => {
      if (timerStartRef.current !== null) {
        const ms = Math.max(0, Math.floor(performance.now() - timerStartRef.current));
        elapsedRef.current = ms;
        setElapsedMs(ms);
      }
    }, 100);
    return () => window.clearInterval(id);
  }, [phase]);

  // Mount Three.js studio scene ONCE and auto-scramble immediately on open
  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    const audio = new CubeAudioEngine();
    audioRef.current = audio;

    const controller = new RubikSceneController(mountEl, audio, {
      onMoveCommitted: (move, meta) => {
        const size = cubeSizeRef.current;
        const nextState = applyMove(cubeStateRef.current, move, size);
        cubeStateRef.current = nextState;

        const solvedFaces = getSolvedFaces(nextState, size);
        const solvedNow = solvedFaces.length === 6;
        const nextHistory = solvedNow
          ? []
          : normalizeHistory([...moveHistoryRef.current, move], size);
        moveHistoryRef.current = nextHistory;

        // During scramble, keep updates strictly in refs so 60/120fps WebGL never drops a frame!
        if (meta.isScramble) {
          wasScrambledRef.current = true;
          return;
        }

        if (meta.isAutoSolve) {
          if (solvedNow) {
            wasScrambledRef.current = false;
            timerStartRef.current = null;
            solvedFacesRef.current = new Set(solvedFaces.map((f) => f.face));
            setSolvedFaceCount(6);
            setCubeState(nextState);
            setMoveHistory([]);
            setUndoStack([]);
            setHintEnabled(false);
            setPhase('solved');
            setIsNewBest(false);
            setFaceToast((prev) => ({ ...prev, visible: false }));
            setShowSolvedBanner(true);
            controller.triggerGrandVictoryEffect();
            audio.playGrandVictoryFanfare();
          }
          return;
        }

        // User manual turn (drag, keyboard, hint step, or undo)
        const wasUndo = isUndoingRef.current;
        if (!wasUndo) {
          setUndoStack((prev) => [...prev.slice(-49), move]);
          setMoveCount((c) => {
            moveCountRef.current = c + 1;
            return c + 1;
          });
        } else {
          isUndoingRef.current = false;
        }

        const prevFaceKeys = solvedFacesRef.current;
        const newlySolvedFaces = solvedFaces.filter((f) => !prevFaceKeys.has(f.face));
        solvedFacesRef.current = new Set(solvedFaces.map((f) => f.face));
        setSolvedFaceCount(solvedFaces.length);

        setCubeState(nextState);
        setMoveHistory(nextHistory);

        if (solvedNow) {
          // 6-Face Grand Victory Celebration!
          if (wasScrambledRef.current || (!wasUndo && moveCountRef.current >= 2)) {
            const finalMs =
              timerStartRef.current !== null
                ? Math.max(0, Math.floor(performance.now() - timerStartRef.current))
                : elapsedRef.current;
            elapsedRef.current = finalMs;
            setElapsedMs(finalMs);
            timerStartRef.current = null;

            const prevBest = bestTimeRef.current;
            const beatBest =
              wasScrambledRef.current &&
              (prevBest === null || (finalMs > 0 && finalMs < prevBest));
            if (beatBest && finalMs > 0) {
              setBestTimeMs(finalMs);
              bestTimeRef.current = finalMs;
              saveBestTime(size, finalMs);
            }
            setIsNewBest(beatBest && finalMs > 0);
            setFaceToast((prev) => ({ ...prev, visible: false }));
            setHintEnabled(false);
            setShowSolvedBanner(true);
            setPhase('solved');
            wasScrambledRef.current = false;
            controller.triggerGrandVictoryEffect();
            audio.playGrandVictoryFanfare();
          } else {
            setHintEnabled(false);
            setPhase('ready');
          }
        } else {
          // Single-Face Solved Celebration (whenever player newly completes 1..5 faces!)
          if (newlySolvedFaces.length > 0 && !wasUndo) {
            for (const f of newlySolvedFaces) {
              controller.triggerFaceSolvedEffect(f.face, f.colorHex);
            }
            audio.playFaceSolvedChime(solvedFaces.length);
            showFaceSolvedToast(newlySolvedFaces[0].colorHex, solvedFaces.length);
          }

          if (phaseRef.current === 'ready' || phaseRef.current === 'solved') {
            setShowSolvedBanner(false);
            setIsNewBest(false);
            if (timerStartRef.current === null && elapsedRef.current === 0) {
              timerStartRef.current = performance.now();
            }
            setPhase('playing');
          }
        }
      },
      onQueueIdle: () => {
        const size = cubeSizeRef.current;
        if (phaseRef.current === 'scrambling') {
          const currentSolved = getSolvedFaces(cubeStateRef.current, size);
          solvedFacesRef.current = new Set(currentSolved.map((f) => f.face));
          setSolvedFaceCount(currentSolved.length);
          setCubeState(cubeStateRef.current);
          setMoveHistory(moveHistoryRef.current);
          timerStartRef.current = performance.now();
          elapsedRef.current = 0;
          moveCountRef.current = 0;
          setElapsedMs(0);
          setMoveCount(0);
          setUndoStack([]);
          setPhase('playing');
        } else if (phaseRef.current === 'solving') {
          const currentSolved = getSolvedFaces(cubeStateRef.current, size);
          solvedFacesRef.current = new Set(currentSolved.map((f) => f.face));
          setSolvedFaceCount(currentSolved.length);
          setCubeState(cubeStateRef.current);
          setMoveHistory(moveHistoryRef.current);
          if (isSolved(cubeStateRef.current, size)) {
            setPhase('solved');
          } else {
            setPhase('playing');
          }
        }
      },
    });

    controller.setFinish(loadSavedFinish());
    controller.setBackgroundTheme(loadSavedBgTheme());
    controller.setGraphicsQuality(loadSavedQuality());
    sceneRef.current = controller;

    // Auto-scramble smoothly right when the app opens
    const autoScrambleTimer = window.setTimeout(() => {
      if (sceneRef.current !== controller) return;
      const size = cubeSizeRef.current;
      phaseRef.current = 'scrambling';
      setPhase('scrambling');
      const moves = generateScramble(size);
      const stepMs = size === 4 ? 130 : size === 2 ? 145 : 145;
      for (const move of moves) {
        controller.enqueueMove(move, { durationMs: stepMs, isScramble: true });
      }
    }, 260);

    return () => {
      window.clearTimeout(autoScrambleTimer);
      if (faceToastTimerRef.current !== null) {
        window.clearTimeout(faceToastTimerRef.current);
      }
      controller.dispose();
      audio.dispose();
      sceneRef.current = null;
      audioRef.current = null;
    };
  }, [showFaceSolvedToast]);

  // Sync 3D in-world curved hint arrow with toggle & live next move
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (hintEnabled && nextHintDescriptor && phase !== 'scrambling' && phase !== 'solving') {
      scene.setHintMove(nextHintDescriptor.move, nextHintDescriptor.faceColorHex);
    } else {
      scene.setHintMove(null);
    }
  }, [hintEnabled, nextHintDescriptor, phase]);

  // Sync audio mute state
  useEffect(() => {
    audioRef.current?.setMuted(muted);
  }, [muted]);

  // Sync material finish
  useEffect(() => {
    sceneRef.current?.setFinish(finish);
    try {
      window.localStorage.setItem(STORAGE_FINISH_KEY, finish);
    } catch {
      // ignore storage errors
    }
  }, [finish]);

  // Sync studio background theme
  useEffect(() => {
    const theme = BACKGROUND_THEMES[bgTheme];
    sceneRef.current?.setBackgroundTheme(bgTheme);
    document.body.style.backgroundColor = theme.bgHex;
    try {
      window.localStorage.setItem(STORAGE_BG_THEME_KEY, bgTheme);
    } catch {
      // ignore storage errors
    }
  }, [bgTheme]);

  // Sync graphics quality tier (low / medium / high)
  useEffect(() => {
    sceneRef.current?.setGraphicsQuality(graphicsQuality);
    try {
      window.localStorage.setItem(STORAGE_QUALITY_KEY, graphicsQuality);
    } catch {
      // ignore storage errors
    }
  }, [graphicsQuality]);

  const startScrambleForSize = useCallback((size: CubeSize) => {
    const scene = sceneRef.current;
    if (!scene) return;

    setShowSolvedBanner(false);
    setFaceToast((prev) => ({ ...prev, visible: false }));
    setIsNewBest(false);
    setUndoStack([]);
    moveCountRef.current = 0;
    setMoveCount(0);
    elapsedRef.current = 0;
    setElapsedMs(0);
    timerStartRef.current = null;
    phaseRef.current = 'scrambling';
    setPhase('scrambling');

    const moves = generateScramble(size);
    const stepMs = size === 4 ? 135 : size === 2 ? 150 : 150;
    for (const move of moves) {
      scene.enqueueMove(move, { durationMs: stepMs, isScramble: true });
    }
  }, []);

  const handleSelectCubeSize = useCallback(
    (nextSize: CubeSize) => {
      const scene = sceneRef.current;
      if (!scene) return;
      if (phaseRef.current === 'scrambling' || phaseRef.current === 'solving') return;
      if (nextSize === cubeSizeRef.current) return;

      audioRef.current?.unlock();
      cubeSizeRef.current = nextSize;
      const fresh = createSolvedCube(nextSize);
      cubeStateRef.current = fresh;
      moveHistoryRef.current = [];
      solvedFacesRef.current = new Set(['px', 'nx', 'py', 'ny', 'pz', 'nz']);
      wasScrambledRef.current = false;
      timerStartRef.current = null;
      elapsedRef.current = 0;

      scene.setCubeSize(nextSize);

      const savedBest = loadBestTime(nextSize);
      bestTimeRef.current = savedBest;

      setCubeSize(nextSize);
      setCubeState(fresh);
      setMoveHistory([]);
      setSolvedFaceCount(6);
      setBestTimeMs(savedBest);

      // Smoothly scramble the newly selected cube mode so player can play right away
      startScrambleForSize(nextSize);
    },
    [startScrambleForSize],
  );

  const handleScramble = useCallback(() => {
    const scene = sceneRef.current;
    if (!scene || scene.isBusy()) return;
    audioRef.current?.unlock();
    startScrambleForSize(cubeSizeRef.current);
  }, [startScrambleForSize]);

  const handleUndo = useCallback(() => {
    const scene = sceneRef.current;
    if (!scene || scene.isBusy() || undoStack.length === 0) return;
    audioRef.current?.unlock();

    const last = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    isUndoingRef.current = true;
    scene.enqueueMove(invertMove(last), { durationMs: 225 });
  }, [undoStack]);

  const handleToggleHint = useCallback(() => {
    if (hintDisabled) return;
    setHintEnabled((v) => !v);
  }, [hintDisabled]);

  const handleExecuteHintStep = useCallback(() => {
    const scene = sceneRef.current;
    if (!scene || scene.isBusy() || !nextHintDescriptor) return;
    audioRef.current?.unlock();
    scene.enqueueMove(nextHintDescriptor.move, { durationMs: 245 });
  }, [nextHintDescriptor]);

  const handleSecretAutoSolve = useCallback(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (phaseRef.current === 'solving' || phaseRef.current === 'scrambling') return;
    if (scene.isBusy() || solution.length === 0) return;

    audioRef.current?.unlock();
    const size = cubeSizeRef.current;

    setHintEnabled(false);
    setShowSolvedBanner(false);
    setFaceToast((prev) => ({ ...prev, visible: false }));
    phaseRef.current = 'solving';
    setPhase('solving');

    const stepMs = size === 4 ? 215 : 250;
    for (const move of solution) {
      scene.enqueueMove(move, { durationMs: stepMs, isAutoSolve: true });
    }
  }, [solution]);

  const handleResetCamera = useCallback(() => {
    sceneRef.current?.resetCameraView();
  }, []);

  // Keyboard controls: WCA face notation (R U F L D B + M E S on 3x3 + Shift), Arrows for orbit, Space for hint step, H for hint toggle, Z for undo
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      const scene = sceneRef.current;
      if (!scene) return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        scene.nudgeCameraOrbit(-0.45, 0);
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        scene.nudgeCameraOrbit(0.45, 0);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        scene.nudgeCameraOrbit(0, -0.35);
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        scene.nudgeCameraOrbit(0, 0.35);
        return;
      }

      const lower = e.key.toLowerCase();

      if (lower === 'h') {
        e.preventDefault();
        handleToggleHint();
        return;
      }

      if (lower === 'z') {
        e.preventDefault();
        handleUndo();
        return;
      }

      if (e.code === 'Space') {
        if (hintEnabled && nextHintDescriptor && !scene.isBusy()) {
          e.preventDefault();
          handleExecuteHintStep();
        }
        return;
      }

      if (e.key === 'Escape') {
        if (phaseRef.current === 'solving') {
          e.preventDefault();
          scene.clearQueue();
          setCubeState(cubeStateRef.current);
          setMoveHistory(moveHistoryRef.current);
          setPhase(isSolved(cubeStateRef.current, cubeSizeRef.current) ? 'ready' : 'playing');
          return;
        }
        setSettingsOpen(false);
        return;
      }

      // WCA standard move keys adapted to current cube size
      const upper = e.key.toUpperCase();
      if (['R', 'L', 'U', 'D', 'F', 'B', 'M', 'E', 'S'].includes(upper)) {
        if (phaseRef.current === 'scrambling' || phaseRef.current === 'solving') return;
        const sizeMoves = getStandardMovesForSize(cubeSizeRef.current);
        const key = e.shiftKey ? `${upper}'` : upper;
        const move = sizeMoves[key];
        if (move) {
          e.preventDefault();
          audioRef.current?.unlock();
          scene.enqueueMove(move, { durationMs: 235 });
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hintEnabled, nextHintDescriptor, handleExecuteHintStep, handleUndo, handleToggleHint]);

  return (
    <main
      className="relative h-full w-full overflow-hidden transition-colors duration-300"
      style={{ backgroundColor: currentTheme.bgHex }}
    >
      {/* Isolated Full-Viewport WebGL Canvas Container */}
      <div
        ref={canvasMountRef}
        className="h-full w-full cursor-grab active:cursor-grabbing"
        aria-label={`Khối Rubik 3D ${cubeSize}x${cubeSize} tương tác`}
      />

      {/* Minimal Top HUD + Centered Solved 3D Mode Icons + Corner Settings Gear */}
      <TopBarHud
        elapsedMs={elapsedMs}
        moveCount={moveCount}
        bestTimeMs={bestTimeMs}
        cubeSize={cubeSize}
        onSelectSize={handleSelectCubeSize}
        sizeDisabled={phase === 'scrambling' || phase === 'solving'}
        isLight={isLight}
        settingsOpen={settingsOpen}
        onToggleSettings={() => setSettingsOpen((v) => !v)}
        onCloseSettings={() => setSettingsOpen(false)}
        muted={muted}
        onToggleMute={() => setMuted((v) => !v)}
        graphicsQuality={graphicsQuality}
        onSelectQuality={setGraphicsQuality}
        finish={finish}
        onSelectFinish={setFinish}
        bgTheme={bgTheme}
        onSelectBgTheme={setBgTheme}
        onSecretAutoSolve={handleSecretAutoSolve}
      />

      {/* Brief Single-Face Completion Celebration Micro-Toast */}
      <FaceSolvedToast
        visible={faceToast.visible && !showSolvedBanner}
        faceColorHex={faceToast.faceColorHex}
        solvedCount={faceToast.solvedCount}
        isLight={isLight}
      />

      {/* Non-Blocking 6-Face Grand Victory Completion Banner */}
      <SolvedBanner
        visible={showSolvedBanner}
        elapsedMs={elapsedMs}
        moveCount={moveCount}
        isNewBest={isNewBest}
        isLight={isLight}
        onScramble={handleScramble}
        onDismiss={() => setShowSolvedBanner(false)}
      />

      {/* Streamlined Collapsible Bottom Dock */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-col items-center pb-4 sm:pb-5">
        <BottomDock
          collapsed={dockCollapsed}
          onToggleCollapse={() => setDockCollapsed((v) => !v)}
          isLight={isLight}
          hintEnabled={hintEnabled}
          hintDisabled={hintDisabled}
          remainingSteps={solution.length}
          onToggleHint={handleToggleHint}
          isScrambling={phase === 'scrambling'}
          isAutoSolving={phase === 'solving'}
          canUndo={undoStack.length > 0}
          onScramble={handleScramble}
          onUndo={handleUndo}
          onResetCamera={handleResetCamera}
        />
      </div>
    </main>
  );
}
