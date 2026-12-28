export interface MathRenderResult {
  ok: boolean;
  error: string;
  widthVp: number;
  heightVp: number;
  depthVp: number;
  totalHeightVp: number;
  pixelWidth: number;
  pixelHeight: number;
  pixels?: ArrayBuffer;
}

/** Register one bundled KaTeX TTF font by RaTeX fontId (e.g. "Main-Regular"). */
export const registerFont: (fontId: string, bytes: ArrayBuffer) => boolean;

/** Render LaTeX to an RGBA_8888 premultiplied pixel buffer via RaTeX + OH_Drawing. */
export const render: (
  latex: string,
  displayMode: boolean,
  fontSizeVp: number,
  density: number,
  colorArgb: number,
  maxPixelWidth?: number,
  maxPixelHeight?: number
) => MathRenderResult;
