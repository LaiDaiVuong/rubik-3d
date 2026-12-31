import { ChangeEvent, DragEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Loader2,
  RotateCcw,
  RotateCw,
  Upload,
  X,
} from 'lucide-react';
import { ScanCubePreview3D } from './ScanCubePreview3D';
import { applyMoves, isSolved } from '../cube/cubeModel';
import {
  ALL_FACE_COLORS,
  build2x2SolveDescriptor,
  COLOR_LABELS_VI,
  createEmptyScannedFaces,
  FACE_META,
  FACE_ORDER,
  parseAlgorithmToMoves,
  rotateFaceGridCW,
  scannedFacesToCubeState,
  scannedFacesToKociembaString,
  ScannedFacesMap,
  validatePhysicalCubeState,
  validateScannedFaces,
} from '../cube/cubeScan';
import { CubeMove, CubeSize, CubeState, FACE_COLORS, FaceColor, FaceKey } from '../cube/types';
import { compressImageToBase64 } from '../utils/imageResize';

export interface ScannedApplyPayload {
  targetState: CubeState;
  solutionMoves: CubeMove[];
  supportsAutoSolve: boolean;
}

interface ScanCubeModalProps {
  open: boolean;
  cubeSize: CubeSize;
  isLight: boolean;
  onClose: () => void;
  onApply: (payload: ScannedApplyPayload) => void;
}

export function ScanCubeModal({
  open,
  cubeSize,
  isLight,
  onClose,
  onApply,
}: ScanCubeModalProps) {
  const [activeFace, setActiveFace] = useState<FaceKey>('py');
  const [faces, setFaces] = useState<ScannedFacesMap>(() => createEmptyScannedFaces(cubeSize));
  const [previews, setPreviews] = useState<Partial<Record<FaceKey, string>>>({});
  const [scanningFaces, setScanningFaces] = useState<Partial<Record<FaceKey, boolean>>>({});
  const [uncertainMap, setUncertainMap] = useState<Partial<Record<FaceKey, number[]>>>({});
  const [selectedBrush, setSelectedBrush] = useState<FaceColor>('white');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [isApplying, setIsApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [previewResetToken, setPreviewResetToken] = useState(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const facesRef = useRef<ScannedFacesMap>(faces);
  facesRef.current = faces;

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  // Reset grids whenever cubeSize changes
  useEffect(() => {
    setFaces(createEmptyScannedFaces(cubeSize));
    setPreviews({});
    setScanningFaces({});
    setUncertainMap({});
    setScanError(null);
    setApplyError(null);
    setActiveFace('py');
  }, [cubeSize]);

  // Stop camera when modal closes or unmounts
  useEffect(() => {
    if (!open) {
      stopCamera();
      setCameraError(null);
      setApplyError(null);
      setScanError(null);
    }
    return () => {
      stopCamera();
    };
  }, [open, stopCamera]);

  // Attach active camera stream once <video> mounts
  useEffect(() => {
    if (cameraActive && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(() => {});
    }
  }, [cameraActive]);

  const validation = useMemo(() => validateScannedFaces(faces, cubeSize), [faces, cubeSize]);
  const physicalValidation = useMemo(
    () => validatePhysicalCubeState(faces, cubeSize),
    [faces, cubeSize],
  );

  const completedFaceCount = useMemo(() => {
    let done = 0;
    for (const fk of FACE_ORDER) {
      if (faces[fk].every((c) => c !== null)) done += 1;
    }
    return done;
  }, [faces]);

  const analyzeFaceImage = useCallback(
    async (faceKey: FaceKey, source: File | Blob | HTMLCanvasElement) => {
      setScanError(null);
      setApplyError(null);
      setScanningFaces((prev) => ({ ...prev, [faceKey]: true }));

      try {
        const { dataUrl, base64, mimeType } = await compressImageToBase64(source, 960, 0.9);
        setPreviews((prev) => ({ ...prev, [faceKey]: dataUrl }));

        const expectedCenterColor =
          cubeSize === 3 ? FACE_META[faceKey].expectedDefaultColor : undefined;

        const resp = await fetch('/api/scan-face', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: base64,
            mimeType,
            size: cubeSize,
            faceKey,
            expectedCenterColor,
          }),
        });

        const payload = (await resp.json().catch(() => ({}))) as {
          grid?: FaceColor[];
          uncertainIndices?: number[];
          centerMatchesExpected?: boolean;
          error?: string;
        };

        if (!resp.ok || !Array.isArray(payload.grid)) {
          setScanError(payload.error || 'Không thể đọc màu từ ảnh này. Hãy thử chụp rõ hơn.');
          return;
        }

        const nextGrid = payload.grid;
        const expected = FACE_META[faceKey].expectedDefaultColor;
        const centerMismatch =
          cubeSize === 3 &&
          (payload.centerMatchesExpected === false || nextGrid[4] !== expected);

        if (centerMismatch) {
          setUncertainMap((prev) => ({
            ...prev,
            [faceKey]: [],
          }));
          setScanError(
            `Không hợp lệ. Vui lòng chụp ${FACE_META[faceKey].labelVi.toLowerCase()}, ô chính giữa màu ${COLOR_LABELS_VI[expected].toLowerCase()}.`,
          );
          return;
        }

        const updated = { ...facesRef.current, [faceKey]: [...nextGrid] };
        facesRef.current = updated;
        setFaces(updated);
        const uncertain = Array.isArray(payload.uncertainIndices)
          ? payload.uncertainIndices
          : [];
        setUncertainMap((prev) => ({
          ...prev,
          [faceKey]: uncertain,
        }));

        // Only auto-advance when every tile is confident and the center matches cleanly
        if (uncertain.length === 0) {
          const curIdx = FACE_ORDER.indexOf(faceKey);
          for (let offset = 1; offset <= FACE_ORDER.length; offset++) {
            const candidate = FACE_ORDER[(curIdx + offset) % FACE_ORDER.length];
            if (updated[candidate].some((c) => c === null)) {
              setActiveFace(candidate);
              break;
            }
          }
        }
      } catch {
        setScanError('Lỗi kết nối khi phân tích ảnh. Vui lòng thử lại.');
      } finally {
        setScanningFaces((prev) => ({ ...prev, [faceKey]: false }));
      }
    },
    [cubeSize],
  );

  const handleStartCamera = async () => {
    setCameraError(null);
    setScanError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Trình duyệt không hỗ trợ mở camera trực tiếp. Hãy dùng nút Tải ảnh.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1080 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
    } catch {
      setCameraError('Chưa được cấp quyền camera. Hãy cho phép camera hoặc dùng nút Tải ảnh.');
    }
  };

  const handleCapturePhoto = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    // Crop centered square from viewfinder matching the N×N alignment overlay
    const side = Math.min(video.videoWidth, video.videoHeight);
    const sx = (video.videoWidth - side) / 2;
    const sy = (video.videoHeight - side) / 2;

    const canvas = document.createElement('canvas');
    canvas.width = 960;
    canvas.height = 960;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, sx, sy, side, side, 0, 0, 960, 960);

    stopCamera();
    await analyzeFaceImage(activeFace, canvas);
  };

  const handleRescanWithAI = async () => {
    const dataUrl = previews[activeFace];
    if (!dataUrl || scanningFaces[activeFace]) return;
    try {
      const blob = await (await fetch(dataUrl)).blob();
      await analyzeFaceImage(activeFace, blob);
    } catch {
      setScanError('Không thể đọc lại ảnh lúc này. Hãy thử tải ảnh khác.');
    }
  };

  const handleFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setScanError('Hãy chọn ảnh định dạng JPG, PNG hoặc WebP.');
      return;
    }
    stopCamera();
    await analyzeFaceImage(activeFace, file);
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setScanError('Hãy thả ảnh định dạng JPG, PNG hoặc WebP.');
      return;
    }
    stopCamera();
    await analyzeFaceImage(activeFace, file);
  };

  const handlePaintCell = useCallback(
    (faceKey: FaceKey, index: number) => {
      setApplyError(null);
      setFaces((prev) => {
        const nextGrid = [...prev[faceKey]];
        nextGrid[index] = selectedBrush;
        return { ...prev, [faceKey]: nextGrid };
      });
      setUncertainMap((prev) => {
        const list = prev[faceKey];
        if (!list || !list.includes(index)) return prev;
        return { ...prev, [faceKey]: list.filter((i) => i !== index) };
      });
    },
    [selectedBrush],
  );

  const handleRotateActiveFace = () => {
    setApplyError(null);
    setFaces((prev) => ({
      ...prev,
      [activeFace]: rotateFaceGridCW(prev[activeFace], cubeSize),
    }));
    setUncertainMap((prev) => ({ ...prev, [activeFace]: [] }));
  };

  const handleApplyAndSolve = async () => {
    if (!physicalValidation.valid) {
      setApplyError(
        physicalValidation.errorVi ||
          validation.errorVi ||
          'Khối Rubik chưa hợp lệ. Hãy kiểm tra đủ 6 mặt và đúng thứ tự màu.',
      );
      return;
    }

    const targetState = scannedFacesToCubeState(faces, cubeSize);
    if (!targetState) {
      setApplyError('Dữ liệu 6 mặt chưa đầy đủ.');
      return;
    }

    // 4×4: apply verified photo colors directly (Kociemba auto-solve supports 2×2 & 3×3)
    if (cubeSize === 4) {
      onApply({ targetState, solutionMoves: [], supportsAutoSolve: false });
      onClose();
      return;
    }

    setIsApplying(true);
    setApplyError(null);

    try {
      let kociembaString: string | null = null;
      let prefixNotation: string[] = [];

      if (cubeSize === 3) {
        kociembaString = scannedFacesToKociembaString(faces);
        if (!kociembaString) {
          setApplyError('6 ô tâm ở giữa mỗi mặt phải có 6 màu khác nhau.');
          return;
        }
      } else {
        const desc = build2x2SolveDescriptor(faces);
        if ('errorVi' in desc) {
          setApplyError(desc.errorVi);
          return;
        }
        kociembaString = desc.kociembaString;
        prefixNotation = desc.prefixNotation;
      }

      const resp = await fetch('/api/solve-cube', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kociembaString, prefixNotation }),
      });

      const payload = (await resp.json().catch(() => ({}))) as {
        solution?: string;
        alreadySolved?: boolean;
        error?: string;
      };

      if (!resp.ok) {
        setApplyError(payload.error || 'Khối Rubik chưa hợp lệ. Hãy kiểm tra lại các ô màu.');
        return;
      }

      const solutionMoves = payload.solution
        ? parseAlgorithmToMoves(payload.solution, cubeSize)
        : [];

      // Final strict round-trip verification BEFORE touching the 3D cube!
      const verifyResult = applyMoves(targetState, solutionMoves, cubeSize);
      if (!isSolved(verifyResult, cubeSize)) {
        setApplyError(
          'Xác minh lời giải thất bại — thứ tự các mặt hoặc một ô màu chưa khớp thực tế. Hãy rà soát lại 6 mặt.',
        );
        return;
      }

      onApply({
        targetState,
        solutionMoves,
        supportsAutoSolve: true,
      });
      onClose();
    } catch {
      setApplyError('Không thể kết nối bộ giải. Vui lòng thử lại.');
    } finally {
      setIsApplying(false);
    }
  };

  if (!open) return null;

  const meta = FACE_META[activeFace];
  const activePreview = previews[activeFace];
  const isScanningActive = Boolean(scanningFaces[activeFace]);
  const expectedPerColor = cubeSize * cubeSize;

  const surfaceCls = isLight
    ? 'bg-white border-slate-900/12 text-slate-900 shadow-2xl shadow-slate-900/20'
    : 'bg-[#111a28] border-white/12 text-slate-100 shadow-2xl shadow-black/60';

  const subtlePanelCls = isLight
    ? 'bg-slate-50 border-slate-900/10'
    : 'bg-[#0b1320] border-white/10';

  const mutedTextCls = isLight ? 'text-slate-600' : 'text-slate-400';

  const secondaryBtnCls = isLight
    ? 'border-slate-900/12 bg-white text-slate-800 hover:bg-slate-100'
    : 'border-white/12 bg-white/6 text-slate-100 hover:bg-white/12';

  const canSubmit = physicalValidation.valid && !isApplying;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Quét ảnh 6 mặt Rubik"
      data-testid="scan-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border ${surfaceCls}`}
      >
        {/* Header */}
        <div
          className={`flex items-center justify-between border-b px-5 py-3.5 ${
            isLight ? 'border-slate-900/10' : 'border-white/10'
          }`}
        >
          <div className="flex items-baseline gap-2.5 min-w-0">
            <h2 className="text-base sm:text-lg font-semibold tracking-tight whitespace-nowrap">
              Quét 6 mặt Rubik
            </h2>
            <span className={`text-xs sm:text-sm font-mono-tabular whitespace-nowrap ${mutedTextCls}`}>
              {cubeSize}×{cubeSize} · {completedFaceCount}/6
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className={`flex h-9 w-9 items-center justify-center rounded-xl transition-colors cursor-pointer ${
              isLight ? 'hover:bg-slate-900/8 text-slate-600' : 'hover:bg-white/10 text-slate-300'
            }`}
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5 sm:py-5 space-y-4">
          {/* 6 Face Selector Tabs with Live Mini Grids */}
          <div
            role="tablist"
            aria-label="Chọn mặt cần quét"
            className="grid grid-cols-3 sm:grid-cols-6 gap-2"
          >
            {FACE_ORDER.map((fk) => {
              const item = FACE_META[fk];
              const grid = faces[fk];
              const isComplete = grid.every((c) => c !== null);
              const isBusyFace = Boolean(scanningFaces[fk]);
              const selected = activeFace === fk;

              return (
                <button
                  key={fk}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-label={`${item.labelVi}, đặt mặt ${COLOR_LABELS_VI[item.bottomColor]} xuống dưới`}
                  data-testid={`scan-face-tab-${fk}`}
                  onClick={() => {
                    stopCamera();
                    setActiveFace(fk);
                    setPreviewResetToken((t) => t + 1);
                    setScanError(null);
                  }}
                  className={`flex flex-col items-center gap-1.5 rounded-xl border px-2 py-2 transition-colors cursor-pointer ${
                    selected
                      ? isLight
                        ? 'border-amber-500 bg-amber-50/70'
                        : 'border-amber-400 bg-amber-400/12'
                      : isLight
                        ? 'border-slate-900/10 hover:bg-slate-50'
                        : 'border-white/10 hover:bg-white/5'
                  }`}
                >
                  {/* Orientation Icon: front face N×N grid + tilted bottom face bar showing required down-facing color */}
                  <div className="flex flex-col items-center gap-0.5" aria-hidden="true">
                    <div
                      className="grid gap-0.5 rounded-[3px] bg-slate-900/85 p-0.5"
                      style={{
                        gridTemplateColumns: `repeat(${cubeSize}, 1fr)`,
                        width: 34,
                        height: 34,
                      }}
                    >
                      {grid.map((c, idx) => (
                        <span
                          key={idx}
                          className="block rounded-[1px]"
                          style={{
                            backgroundColor: c ? FACE_COLORS[c] : 'rgba(148,163,184,0.22)',
                          }}
                        />
                      ))}
                    </div>
                    <span
                      data-testid={`scan-tab-bottom-${fk}`}
                      className="block h-[7px] w-[36px] rounded-[2px] border border-black/35"
                      style={{
                        backgroundColor: FACE_COLORS[item.bottomColor],
                        clipPath: 'polygon(10% 0%, 90% 0%, 100% 100%, 0% 100%)',
                      }}
                    />
                  </div>
                  <div className="flex items-center gap-1 text-xs font-medium whitespace-nowrap">
                    <span>{item.shortVi}</span>
                    {isBusyFace ? (
                      <Loader2 className="h-3 w-3 animate-spin text-amber-400" aria-hidden="true" />
                    ) : isComplete ? (
                      <Check className="h-3 w-3 text-emerald-500" aria-hidden="true" />
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Active Face Workspace: Capture / Upload + Editable Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
            {/* Left: Camera Viewfinder / Photo Preview */}
            <div className={`flex flex-col gap-3 rounded-2xl border p-3.5 ${subtlePanelCls}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-sm font-semibold whitespace-nowrap">{meta.labelVi}</span>
                  <span
                    data-testid="scan-bottom-badge"
                    className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap ${
                      isLight
                        ? 'border-slate-900/10 bg-slate-100 text-slate-700'
                        : 'border-white/10 bg-white/5 text-slate-300'
                    }`}
                  >
                    <span aria-hidden="true">↓</span>
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-[2px] border border-black/30 shrink-0"
                      style={{ backgroundColor: FACE_COLORS[meta.bottomColor] }}
                      aria-hidden="true"
                    />
                    <span>{COLOR_LABELS_VI[meta.bottomColor]}</span>
                  </span>
                </div>
                {activePreview && !cameraActive && (
                  <button
                    type="button"
                    disabled={isScanningActive}
                    onClick={handleRescanWithAI}
                    className={`flex h-7 items-center rounded-lg border px-2 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap ${secondaryBtnCls}`}
                  >
                    Quét lại
                  </button>
                )}
              </div>

              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={handleDrop}
                className={`relative aspect-square w-full overflow-hidden rounded-xl border ${
                  isLight ? 'border-slate-900/12 bg-slate-200/60' : 'border-white/10 bg-slate-950/70'
                }`}
              >
                {cameraActive ? (
                  <>
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      autoPlay
                      className="h-full w-full object-cover"
                    />
                    {/* Crisp N×N Alignment Overlay */}
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-[14%]">
                      <div
                        className="grid h-full w-full border-2 border-amber-400/90 rounded-lg"
                        style={{
                          gridTemplateColumns: `repeat(${cubeSize}, 1fr)`,
                          gridTemplateRows: `repeat(${cubeSize}, 1fr)`,
                        }}
                      >
                        {Array.from({ length: expectedPerColor }).map((_, i) => (
                          <div
                            key={i}
                            className="flex items-center justify-center border border-white/45"
                          >
                            {cubeSize === 3 && i === 4 && (
                              <span
                                className="h-3.5 w-3.5 rounded-sm border border-black/40 opacity-85"
                                style={{
                                  backgroundColor: FACE_COLORS[meta.expectedDefaultColor],
                                }}
                              />
                            )}
                          </div>
                        ))}
                      </div>
                      <div
                        data-testid="scan-camera-bottom-guide"
                        className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-black/75 px-2.5 py-0.5 text-[11px] font-medium text-white border border-white/15"
                      >
                        <span aria-hidden="true">↓</span>
                        <span
                          className="inline-block h-2.5 w-2.5 rounded-[2px] border border-white/40"
                          style={{ backgroundColor: FACE_COLORS[meta.bottomColor] }}
                          aria-hidden="true"
                        />
                        <span>{COLOR_LABELS_VI[meta.bottomColor]}</span>
                      </div>
                    </div>
                  </>
                ) : activePreview ? (
                  <img
                    src={activePreview}
                    alt={`Ảnh ${meta.labelVi}`}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-center">
                    <Camera className={`h-8 w-8 ${mutedTextCls}`} aria-hidden="true" />
                    <p className={`text-xs sm:text-sm ${mutedTextCls}`}>
                      Chụp thẳng hoặc tải ảnh {meta.labelVi.toLowerCase()}
                    </p>
                  </div>
                )}

                {isScanningActive && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/60 text-white">
                    <Loader2 className="h-7 w-7 animate-spin text-amber-400" aria-hidden="true" />
                    <span className="text-xs font-medium">Đang nhận diện màu...</span>
                  </div>
                )}
              </div>

              {/* Camera / Upload Controls */}
              <div className="flex items-center gap-2">
                {cameraActive ? (
                  <>
                    <button
                      type="button"
                      onClick={handleCapturePhoto}
                      className="flex flex-1 h-10 items-center justify-center gap-1.5 rounded-xl bg-amber-400 px-3 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-300 cursor-pointer whitespace-nowrap"
                    >
                      <Camera className="h-4 w-4" aria-hidden="true" />
                      Chụp
                    </button>
                    <button
                      type="button"
                      onClick={stopCamera}
                      className={`flex h-10 items-center justify-center rounded-xl border px-3.5 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${secondaryBtnCls}`}
                    >
                      Hủy
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={isScanningActive}
                      onClick={handleStartCamera}
                      className={`flex flex-1 h-10 items-center justify-center gap-1.5 rounded-xl border px-3 text-sm font-medium transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap ${secondaryBtnCls}`}
                    >
                      <Camera className="h-4 w-4" aria-hidden="true" />
                      Chụp ảnh
                    </button>
                    <button
                      type="button"
                      disabled={isScanningActive}
                      onClick={() => fileInputRef.current?.click()}
                      data-testid="scan-upload-btn"
                      className={`flex flex-1 h-10 items-center justify-center gap-1.5 rounded-xl border px-3 text-sm font-medium transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap ${secondaryBtnCls}`}
                    >
                      <Upload className="h-4 w-4" aria-hidden="true" />
                      Tải ảnh
                    </button>
                  </>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={handleFileSelected}
                />
              </div>

              {(cameraError || scanError) && (
                <p className="text-xs text-rose-400 leading-relaxed" role="alert">
                  {cameraError || scanError}
                </p>
              )}
            </div>

            {/* Right: Interactive Rotatable 3D Cube Preview + Color Palette */}
            <div className={`flex flex-col gap-3 rounded-2xl border p-3.5 ${subtlePanelCls}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold whitespace-nowrap">Xem trước 3D</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPreviewResetToken((t) => t + 1)}
                    aria-label="Đặt lại góc nhìn chuẩn"
                    data-testid="scan-reset-view-btn"
                    className={`flex h-8 items-center gap-1 rounded-lg border px-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${secondaryBtnCls}`}
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Góc chuẩn
                  </button>
                  <button
                    type="button"
                    onClick={handleRotateActiveFace}
                    aria-label="Xoay lưới màu 90 độ"
                    className={`flex h-8 items-center gap-1 rounded-lg border px-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${secondaryBtnCls}`}
                  >
                    <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Xoay 90°
                  </button>
                </div>
              </div>

              <ScanCubePreview3D
                cubeSize={cubeSize}
                faces={faces}
                activeFace={activeFace}
                uncertainMap={uncertainMap}
                isLight={isLight}
                resetToken={previewResetToken}
                onPaintCell={handlePaintCell}
              />

              {/* 6-Color Brush Picker */}
              <div className="space-y-1.5">
                <span className={`block text-xs ${mutedTextCls}`}>
                  Chọn màu rồi chạm ô trên khối 3D để sửa:
                </span>
                <div className="grid grid-cols-6 gap-2">
                  {ALL_FACE_COLORS.map((color) => {
                    const active = selectedBrush === color;
                    return (
                      <button
                        key={color}
                        type="button"
                        aria-label={`Cọ màu ${COLOR_LABELS_VI[color]}`}
                        aria-pressed={active}
                        title={COLOR_LABELS_VI[color]}
                        onClick={() => setSelectedBrush(color)}
                        className={`h-9 rounded-lg border transition-transform cursor-pointer ${
                          active
                            ? 'ring-2 ring-amber-400 scale-105 border-white/80'
                            : 'border-black/25 hover:scale-105'
                        }`}
                        style={{ backgroundColor: FACE_COLORS[color] }}
                      />
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Unboxed Color Balance & Live Physical Verification Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs font-mono-tabular">
              {ALL_FACE_COLORS.map((c) => {
                const count = validation.counts[c];
                const ok = count === expectedPerColor;
                return (
                  <div
                    key={c}
                    className={`flex items-center gap-1.5 ${
                      ok ? mutedTextCls : 'text-amber-400 font-semibold'
                    }`}
                  >
                    <span
                      className="inline-block h-3 w-3 rounded-[3px] border border-black/25 shrink-0"
                      style={{ backgroundColor: FACE_COLORS[c] }}
                      aria-hidden="true"
                    />
                    <span>
                      {count}/{expectedPerColor}
                    </span>
                  </div>
                );
              })}
            </div>

            <div
              data-testid="scan-verify-strip"
              className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs"
            >
              {(
                [
                  { label: 'Đủ 6 mặt', ok: physicalValidation.checks.complete },
                  { label: 'Cân màu', ok: physicalValidation.checks.countsOk },
                  ...(cubeSize === 3
                    ? [{ label: 'Tâm chuẩn', ok: physicalValidation.checks.centersOk }]
                    : []),
                  { label: 'Góc/cạnh', ok: physicalValidation.checks.piecesOk },
                  ...(cubeSize === 3
                    ? [{ label: 'Chẵn-lẻ', ok: physicalValidation.checks.parityOk }]
                    : []),
                ] as Array<{ label: string; ok: boolean }>
              ).map((chk) => {
                const failed = !chk.ok && physicalValidation.checks.complete;
                return (
                  <span
                    key={chk.label}
                    className={`inline-flex items-center gap-1 whitespace-nowrap ${
                      chk.ok
                        ? 'text-emerald-400'
                        : failed
                          ? 'text-rose-400'
                          : mutedTextCls
                    }`}
                  >
                    {chk.ok ? (
                      <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
                    ) : failed ? (
                      <X className="h-3 w-3 shrink-0" aria-hidden="true" />
                    ) : (
                      <span
                        className="inline-block h-1.5 w-1.5 rounded-full bg-current opacity-50 shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    {chk.label}
                  </span>
                );
              })}
            </div>
          </div>

          {(applyError || physicalValidation.errorVi) && (
            <p className="text-xs sm:text-sm text-rose-400 leading-relaxed" role="alert">
              {applyError || physicalValidation.errorVi}
            </p>
          )}
        </div>

        {/* Footer */}
        <div
          className={`flex items-center justify-end gap-2 border-t px-5 py-3.5 ${
            isLight ? 'border-slate-900/10' : 'border-white/10'
          }`}
        >
          <button
            type="button"
            onClick={onClose}
            className={`h-10 rounded-xl border px-4 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${secondaryBtnCls}`}
          >
            Đóng
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            data-testid="scan-apply-btn"
            onClick={handleApplyAndSolve}
            className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-amber-400 px-5 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-300 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
          >
            {isApplying && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {cubeSize === 4 ? 'Áp dụng lên khối' : 'Xáo trộn & Giải'}
          </button>
        </div>
      </div>
    </div>
  );
}
