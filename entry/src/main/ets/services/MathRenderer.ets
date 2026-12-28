import { image } from '@kit.ImageKit';
import { display } from '@kit.ArkUI';
import { resourceManager } from '@kit.LocalizationKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import nativeMath, { MathRenderResult } from 'libt3math.so';

export interface RenderedMath {
  ok: boolean;
  error: string;
  pixelMap?: image.PixelMap;
  widthVp: number;
  heightVp: number;
  depthVp: number;
  totalHeightVp: number;
  empty: boolean;
}

interface FontEntry {
  fontId: string;
  fileName: string;
}

const KATEX_FONTS: FontEntry[] = [
  { fontId: 'AMS-Regular', fileName: 'KaTeX_AMS-Regular.ttf' },
  { fontId: 'Caligraphic-Regular', fileName: 'KaTeX_Caligraphic-Regular.ttf' },
  { fontId: 'Fraktur-Bold', fileName: 'KaTeX_Fraktur-Bold.ttf' },
  { fontId: 'Fraktur-Regular', fileName: 'KaTeX_Fraktur-Regular.ttf' },
  { fontId: 'Main-Bold', fileName: 'KaTeX_Main-Bold.ttf' },
  { fontId: 'Main-BoldItalic', fileName: 'KaTeX_Main-BoldItalic.ttf' },
  { fontId: 'Main-Italic', fileName: 'KaTeX_Main-Italic.ttf' },
  { fontId: 'Main-Regular', fileName: 'KaTeX_Main-Regular.ttf' },
  { fontId: 'Math-BoldItalic', fileName: 'KaTeX_Math-BoldItalic.ttf' },
  { fontId: 'Math-Italic', fileName: 'KaTeX_Math-Italic.ttf' },
  { fontId: 'SansSerif-Bold', fileName: 'KaTeX_SansSerif-Bold.ttf' },
  { fontId: 'SansSerif-Italic', fileName: 'KaTeX_SansSerif-Italic.ttf' },
  { fontId: 'SansSerif-Regular', fileName: 'KaTeX_SansSerif-Regular.ttf' },
  { fontId: 'Script-Regular', fileName: 'KaTeX_Script-Regular.ttf' },
  { fontId: 'Size1-Regular', fileName: 'KaTeX_Size1-Regular.ttf' },
  { fontId: 'Size2-Regular', fileName: 'KaTeX_Size2-Regular.ttf' },
  { fontId: 'Size3-Regular', fileName: 'KaTeX_Size3-Regular.ttf' },
  { fontId: 'Size4-Regular', fileName: 'KaTeX_Size4-Regular.ttf' },
  { fontId: 'Typewriter-Regular', fileName: 'KaTeX_Typewriter-Regular.ttf' }
];

const MAX_CACHE_ENTRIES = 192;
const mathCache: Map<string, RenderedMath> = new Map<string, RenderedMath>();
let sharedResourceManager: resourceManager.ResourceManager | undefined = undefined;
let fontsLoaded: boolean = false;

export function setMathResourceManager(rm: resourceManager.ResourceManager): void {
  sharedResourceManager = rm;
}

export function ensureMathFontsLoaded(rm?: resourceManager.ResourceManager): boolean {
  if (fontsLoaded) return true;
  const activeRm = rm || sharedResourceManager;
  if (!activeRm) return false;
  let loadedCount = 0;
  for (let i = 0; i < KATEX_FONTS.length; i += 1) {
    const entry = KATEX_FONTS[i];
    try {
      const bytes = activeRm.getRawFileContentSync('fonts/' + entry.fileName);
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      if (nativeMath.registerFont(entry.fontId, buffer)) {
        loadedCount += 1;
      }
    } catch (_) {
      hilog.warn(0x0000, 'T3Math', 'Failed to load font %{public}s', entry.fileName);
    }
  }
  if (loadedCount > 0) {
    fontsLoaded = true;
    hilog.info(0x0000, 'T3Math', 'Loaded %{public}d/%{public}d KaTeX fonts', loadedCount, KATEX_FONTS.length);
  }
  return fontsLoaded;
}

export function currentMathDensity(): number {
  try {
    const raw = display.getDefaultDisplaySync().densityPixels;
    if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 1 && raw <= 6) {
      return raw;
    }
  } catch (_) {}
  return 3.0;
}

function failedMath(error: string): RenderedMath {
  return {
    ok: false,
    error,
    widthVp: 0,
    heightVp: 0,
    depthVp: 0,
    totalHeightVp: 0,
    empty: true
  };
}

function putCache(key: string, value: RenderedMath): void {
  if (mathCache.has(key)) {
    mathCache.delete(key);
  }
  mathCache.set(key, value);
  while (mathCache.size > MAX_CACHE_ENTRIES) {
    const oldest = mathCache.keys().next();
    if (oldest.done) break;
    mathCache.delete(oldest.value);
  }
}

export function clearMathCache(): void {
  mathCache.clear();
}

export function renderMathFormula(
  latex: string,
  displayMode: boolean,
  fontSizeVp: number,
  colorArgb: number,
  rm?: resourceManager.ResourceManager
): RenderedMath {
  const trimmed = latex.trim();
  if (!trimmed) {
    return failedMath('empty formula');
  }
  const density = currentMathDensity();
  const safeSize = Math.max(8, Math.min(96, Number.isFinite(fontSizeVp) ? fontSizeVp : 16));
  const argb = colorArgb >>> 0;
  const cacheKey = (displayMode ? 'D' : 'I') + '|' +
    String(Math.round(safeSize * 10)) + '|' +
    String(Math.round(density * 100)) + '|' +
    argb.toString(16) + '|' +
    trimmed;

  const cached = mathCache.get(cacheKey);
  if (cached !== undefined) {
    // Refresh LRU order.
    mathCache.delete(cacheKey);
    mathCache.set(cacheKey, cached);
    return cached;
  }

  ensureMathFontsLoaded(rm);

  try {
    const raw: MathRenderResult = nativeMath.render(trimmed, displayMode, safeSize, density, argb);
    if (!raw || !raw.ok) {
      const fail = failedMath(raw && raw.error ? raw.error : 'render failed');
      putCache(cacheKey, fail);
      return fail;
    }
    if (!raw.pixels || raw.pixelWidth <= 0 || raw.pixelHeight <= 0 || raw.widthVp <= 0 || raw.totalHeightVp <= 0) {
      const emptyResult: RenderedMath = {
        ok: true,
        error: '',
        widthVp: 0,
        heightVp: 0,
        depthVp: 0,
        totalHeightVp: 0,
        empty: true
      };
      putCache(cacheKey, emptyResult);
      return emptyResult;
    }
    const opts: image.InitializationOptions = {
      editable: false,
      srcPixelFormat: image.PixelMapFormat.RGBA_8888,
      pixelFormat: image.PixelMapFormat.RGBA_8888,
      alphaType: image.AlphaType.PREMUL,
      size: {
        width: raw.pixelWidth,
        height: raw.pixelHeight
      }
    };
    const pixelMap = image.createPixelMapSync(raw.pixels, opts);
    const rendered: RenderedMath = {
      ok: true,
      error: '',
      pixelMap,
      widthVp: raw.widthVp,
      heightVp: raw.heightVp,
      depthVp: raw.depthVp,
      totalHeightVp: raw.totalHeightVp,
      empty: false
    };
    putCache(cacheKey, rendered);
    return rendered;
  } catch (err) {
    const message = (err as Error)?.message || 'native math render error';
    hilog.warn(0x0000, 'T3Math', 'renderMathFormula failed: %{public}s', message);
    const fail = failedMath(message);
    putCache(cacheKey, fail);
    return fail;
  }
}
