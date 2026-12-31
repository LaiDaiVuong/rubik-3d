import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const require = createRequire(import.meta.url);
const Cube = require('./server/vendor/cube.cjs') as {
  initSolver: () => void;
  fromString: (str: string) => { isSolved: () => boolean; solve: () => string };
};
require('./server/vendor/solve.cjs');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const VALID_COLORS = new Set([
  'white',
  'yellow',
  'red',
  'orange',
  'blue',
  'green',
]);

const VALID_FACE_KEYS = new Set(['py', 'ny', 'px', 'nx', 'pz', 'nz']);

const MAX_BASE64_CHARS = 6_000_000; // ~4.5MB binary image

const FACE_LABEL_EN: Record<string, string> = {
  py: 'Top (U) face',
  ny: 'Bottom (D) face',
  px: 'Right (R) face',
  nx: 'Left (L) face',
  pz: 'Front (F) face',
  nz: 'Back (B) face',
};

const OPPOSITE_CODE: Record<string, string> = {
  U: 'D',
  D: 'U',
  R: 'L',
  L: 'R',
  F: 'B',
  B: 'F',
};

const CORNER_FACELETS: number[][] = [
  [8, 9, 20],  // URF
  [6, 18, 38], // UFL
  [0, 36, 47], // ULB
  [2, 45, 11], // UBR
  [29, 26, 15], // DFR
  [27, 44, 24], // DLF
  [33, 53, 42], // DBL
  [35, 17, 51], // DRB
];

const REFERENCE_CORNERS = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];

const EDGE_FACELETS: number[][] = [
  [5, 10],  // UR
  [7, 19],  // UF
  [3, 37],  // UL
  [1, 46],  // UB
  [32, 16], // DR
  [28, 25], // DF
  [30, 43], // DL
  [34, 52], // DB
  [23, 12], // FR
  [21, 41], // FL
  [50, 39], // BL
  [48, 14], // BR
];

const REFERENCE_EDGES = [
  'UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR',
];

let solverReady = false;
let solverInitPromise: Promise<void> | null = null;

function ensureCubeSolver(): Promise<void> {
  if (solverReady) return Promise.resolve();
  if (!solverInitPromise) {
    solverInitPromise = new Promise<void>((resolve, reject) => {
      setTimeout(() => {
        try {
          Cube.initSolver();
          solverReady = true;
          resolve();
        } catch (err) {
          solverInitPromise = null;
          reject(err);
        }
      }, 0);
    });
  }
  return solverInitPromise;
}

function validateKociembaState(facelets: string): string | null {
  if (facelets.length !== 54) {
    return 'Dữ liệu mặt Rubik không đủ 54 ô màu.';
  }

  const counts: Record<string, number> = { U: 0, R: 0, F: 0, D: 0, L: 0, B: 0 };
  for (const ch of facelets) {
    if (!(ch in counts)) {
      return 'Ký hiệu màu không hợp lệ.';
    }
    counts[ch] += 1;
  }

  for (const k of Object.keys(counts)) {
    if (counts[k] !== 9) {
      return 'Mỗi màu trên khối 3×3 phải xuất hiện đúng 9 ô.';
    }
  }

  // Validate 6 distinct centers
  const centers = [4, 13, 22, 31, 40, 49].map((i) => facelets[i]);
  if (new Set(centers).size !== 6) {
    return '6 ô tâm ở giữa mỗi mặt phải khác màu nhau.';
  }

  // Validate corners (existence, uniqueness, twist sum mod 3 === 0)
  const cp: number[] = [];
  let twistSum = 0;
  const usedCorners = new Set<number>();

  for (let slot = 0; slot < 8; slot++) {
    const triple = CORNER_FACELETS[slot].map((idx) => facelets[idx]);
    if (
      OPPOSITE_CODE[triple[0]] === triple[1] ||
      OPPOSITE_CODE[triple[0]] === triple[2] ||
      OPPOSITE_CODE[triple[1]] === triple[2]
    ) {
      return 'Phát hiện 1 viên góc chứa cặp màu đối diện không thể có thật. Hãy kiểm tra lại ảnh.';
    }

    const sortedKey = [...triple].sort().join('');
    let matched = -1;
    let ori = -1;
    for (let r = 0; r < 8; r++) {
      if ([...REFERENCE_CORNERS[r]].sort().join('') === sortedKey) {
        matched = r;
        ori = triple.findIndex((c) => c === 'U' || c === 'D');
        break;
      }
    }

    if (matched === -1 || usedCorners.has(matched) || ori < 0) {
      return 'Có viên góc bị trùng hoặc sai màu. Hãy kiểm tra lại các ô góc trên ảnh.';
    }
    usedCorners.add(matched);
    cp.push(matched);
    twistSum += ori;
  }

  if (twistSum % 3 !== 0) {
    return 'Một viên góc đang bị xoắn ngược hoặc đọc nhầm màu. Hãy rà soát lại 8 viên góc.';
  }

  // Validate edges (existence, uniqueness, flip sum mod 2 === 0)
  const ep: number[] = [];
  let flipSum = 0;
  const usedEdges = new Set<number>();

  for (let slot = 0; slot < 12; slot++) {
    const pair = EDGE_FACELETS[slot].map((idx) => facelets[idx]);
    if (OPPOSITE_CODE[pair[0]] === pair[1]) {
      return 'Phát hiện 1 viên cạnh chứa cặp màu đối diện không hợp lệ. Hãy kiểm tra lại ảnh.';
    }

    const sortedKey = [...pair].sort().join('');
    let matched = -1;
    let ori = -1;
    for (let r = 0; r < 12; r++) {
      const ref = REFERENCE_EDGES[r];
      if ([...ref].sort().join('') === sortedKey) {
        matched = r;
        ori = pair[0] === ref[0] ? 0 : 1;
        break;
      }
    }

    if (matched === -1 || usedEdges.has(matched) || ori < 0) {
      return 'Có viên cạnh bị trùng hoặc sai màu. Hãy kiểm tra lại các ô cạnh trên ảnh.';
    }
    usedEdges.add(matched);
    ep.push(matched);
    flipSum += ori;
  }

  if (flipSum % 2 !== 0) {
    return 'Một viên cạnh đang bị lật ngược hoặc đọc nhầm màu. Hãy rà soát lại các ô cạnh.';
  }

  // Validate permutation parity (corner parity === edge parity)
  let cornerInv = 0;
  for (let i = 0; i < 8; i++) {
    for (let j = i + 1; j < 8; j++) {
      if (cp[i] > cp[j]) cornerInv++;
    }
  }
  let edgeInv = 0;
  for (let i = 0; i < 12; i++) {
    for (let j = i + 1; j < 12; j++) {
      if (ep[i] > ep[j]) edgeInv++;
    }
  }

  if (cornerInv % 2 !== edgeInv % 2) {
    return 'Khối Rubik bị lệch chẵn-lẻ (parity) do 2 ô bị nhập sai hoặc đã bị tháo lắp. Hãy kiểm tra lại ảnh.';
  }

  return null;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('MISSING_GEMINI_API_KEY');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '8mb' }));

  app.post('/api/scan-face', async (req: Request, res: Response) => {
    try {
      const body = req.body as {
        imageBase64?: unknown;
        mimeType?: unknown;
        size?: unknown;
        faceKey?: unknown;
      };

      const rawImage = typeof body?.imageBase64 === 'string' ? body.imageBase64 : '';
      const mimeType = typeof body?.mimeType === 'string' ? body.mimeType : '';
      const size = Number(body?.size);
      const faceKey = typeof body?.faceKey === 'string' ? body.faceKey : '';
      const expectedCenterColor =
        typeof (body as { expectedCenterColor?: unknown })?.expectedCenterColor === 'string'
          ? (body as { expectedCenterColor: string }).expectedCenterColor.toLowerCase().trim()
          : '';

      if (!ALLOWED_MIME_TYPES.has(mimeType)) {
        res.status(400).json({ error: 'Định dạng ảnh không hỗ trợ. Hãy dùng ảnh JPG, PNG hoặc WebP.' });
        return;
      }

      if (!VALID_FACE_KEYS.has(faceKey)) {
        res.status(400).json({ error: 'Mặt Rubik không hợp lệ.' });
        return;
      }

      if (size !== 2 && size !== 3 && size !== 4) {
        res.status(400).json({ error: 'Kích thước Rubik không hợp lệ (2, 3 hoặc 4).' });
        return;
      }

      const cleanedBase64 = rawImage.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '').trim();
      if (!cleanedBase64 || cleanedBase64.length > MAX_BASE64_CHARS) {
        res.status(400).json({ error: 'Ảnh quá lớn hoặc bị lỗi. Hãy chọn ảnh dưới 4MB.' });
        return;
      }
      if (!/^[A-Za-z0-9+/=]+$/.test(cleanedBase64)) {
        res.status(400).json({ error: 'Dữ liệu ảnh không hợp lệ.' });
        return;
      }

      const expectedCount = size * size;
      const ai = getGeminiClient();

      const orderGuide =
        size === 3
          ? 'Exact 9-sticker reading order: [0: top-left, 1: top-center, 2: top-right, 3: middle-left, 4: exact center, 5: middle-right, 6: bottom-left, 7: bottom-center, 8: bottom-right].'
          : size === 2
            ? 'Exact 4-sticker reading order: [0: top-left, 1: top-right, 2: bottom-left, 3: bottom-right].'
            : `Read strictly row by row from TOP row (0) to BOTTOM row (${size - 1}), and within each row from LEFT col (0) to RIGHT col (${size - 1}), producing exactly ${expectedCount} entries.`;

      const centerCalibNote =
        size === 3 && VALID_COLORS.has(expectedCenterColor)
          ? `Expected center sticker color (index 4) on this standard face tab is "${expectedCenterColor}". Use the actual photographed center tile as your white-balance anchor when comparing warm vs cool hues, AND still report the TRUE visible color of index 4 honestly if the user photographed a different face.`
          : '';

      const prompt = [
        `Inspect this photo of a single ${size}x${size} Rubik's Cube face (${FACE_LABEL_EN[faceKey]}).`,
        orderGuide,
        `Classify EVERY sticker strictly into one of these 6 exact color strings: "white", "yellow", "red", "orange", "blue", "green".`,
        `Critical color separation rules:`,
        `- Compare brightness and hue RELATIVE to the other stickers on the SAME face before deciding.`,
        `- "white" has very low saturation/chroma even if it looks creamy, warm beige, or pale gray under indoor lighting.`,
        `- "yellow" has clear golden/lemon chroma compared to white.`,
        `- "red" is deep crimson/maroon with minimal yellow tint; "orange" is brighter tangerine/peach with stronger yellow component.`,
        `- "green" has a dominant green channel vs "blue" which has a dominant blue channel.`,
        centerCalibNote,
        `Ignore black plastic borders, specular glare reflections, hands, and angled side faces completely.`,
        `Return JSON with "grid" (${expectedCount} colors in strict row-major order) and "uncertainIndices" (0-based indices where glare, shadow, blur, or red/orange or white/yellow ambiguity makes reading less certain).`,
      ]
        .filter(Boolean)
        .join(' ');

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: [
          {
            type: 'image',
            mime_type: mimeType,
            data: cleanedBase64,
          },
          {
            type: 'text',
            text: prompt,
          },
        ],
        system_instruction:
          'You are a precision Rubik\'s Cube vision calibrator. Accuracy of color classification and exact top-to-bottom, left-to-right row-major ordering are your highest priorities. Never guess blindly—flag ambiguous tiles in uncertainIndices.',
        generation_config: {
          thinking_level: 'medium',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              grid: {
                type: 'array',
                items: {
                  type: 'string',
                  enum: ['white', 'yellow', 'red', 'orange', 'blue', 'green'],
                },
              },
              uncertainIndices: {
                type: 'array',
                items: { type: 'integer' },
              },
            },
            required: ['grid', 'uncertainIndices'],
          },
        },
        store: false,
      });

      const rawText = interaction.output_text?.trim() ?? '';
      if (!rawText) {
        res.status(502).json({ error: 'Không nhận diện được màu từ ảnh. Hãy chụp rõ hơn và thử lại.' });
        return;
      }

      const parsed = JSON.parse(rawText) as {
        grid?: unknown;
        uncertainIndices?: unknown;
      };

      if (!Array.isArray(parsed.grid) || parsed.grid.length !== expectedCount) {
        res.status(502).json({
          error: `Chưa nhận diện đủ ${expectedCount} ô màu cho mặt ${size}×${size}. Hãy canh khung ảnh ngay ngắn hơn.`,
        });
        return;
      }

      const grid = parsed.grid.map((c) => {
        const val = typeof c === 'string' ? c.toLowerCase().trim() : '';
        return VALID_COLORS.has(val) ? val : null;
      });

      if (grid.some((c) => c === null)) {
        res.status(502).json({
          error: 'Có ô màu không rõ ràng. Hãy thử chụp lại ở nơi đủ sáng.',
        });
        return;
      }

      const uncertainIndices = Array.isArray(parsed.uncertainIndices)
        ? parsed.uncertainIndices
            .map((v) => Number(v))
            .filter((v) => Number.isInteger(v) && v >= 0 && v < expectedCount)
        : [];

      const centerMatchesExpected =
        size !== 3 ||
        !VALID_COLORS.has(expectedCenterColor) ||
        grid[4] === expectedCenterColor;

      res.json({ grid, uncertainIndices, centerMatchesExpected });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg === 'MISSING_GEMINI_API_KEY') {
        res.status(500).json({
          error: 'Chưa cấu hình GEMINI_API_KEY trong Settings > Secrets.',
        });
        return;
      }
      if (/429|RESOURCE_EXHAUSTED/i.test(msg)) {
        res.status(429).json({
          error: 'Đã chạm giới hạn lượt quét ảnh. Vui lòng thử lại sau ít phút.',
        });
        return;
      }
      if (/403|PERMISSION_DENIED|API_KEY_INVALID/i.test(msg)) {
        res.status(403).json({
          error: 'Khóa API chưa hợp lệ. Vui lòng kiểm tra Settings > Secrets.',
        });
        return;
      }
      res.status(500).json({
        error: 'Không thể phân tích ảnh lúc này. Vui lòng thử lại hoặc chỉnh tay các ô màu.',
      });
    }
  });

  app.post('/api/solve-cube', async (req: Request, res: Response) => {
    try {
      const body = req.body as {
        kociembaString?: unknown;
        prefixNotation?: unknown;
      };

      const facelets =
        typeof body?.kociembaString === 'string' ? body.kociembaString.trim().toUpperCase() : '';
      const prefixNotation = Array.isArray(body?.prefixNotation)
        ? body.prefixNotation.filter(
            (t): t is string => typeof t === 'string' && /^[URFDLB]['2]?$/.test(t),
          )
        : [];

      const validationErr = validateKociembaState(facelets);
      if (validationErr) {
        res.status(400).json({ error: validationErr });
        return;
      }

      await ensureCubeSolver();

      const cube = Cube.fromString(facelets);
      if (cube.isSolved() && prefixNotation.length === 0) {
        res.json({ solution: '', moves: [], alreadySolved: true });
        return;
      }

      const rawSol = cube.isSolved() ? '' : cube.solve();
      const combined = [...prefixNotation, ...rawSol.trim().split(/\s+/).filter(Boolean)];
      res.json({
        solution: combined.join(' '),
        moves: combined,
        alreadySolved: combined.length === 0,
      });
    } catch {
      res.status(400).json({
        error: 'Trạng thái khối Rubik không giải được. Hãy kiểm tra lại màu sắc ở 6 mặt.',
      });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexPath = path.resolve(distDir, 'index.html');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Rubik 3D server ready at http://localhost:${PORT}`);
    // Pre-warm Kociemba lookup tables asynchronously so first scan solve feels instant
    ensureCubeSolver().catch(() => {
      // lazily retried on first /api/solve-cube request
    });
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
