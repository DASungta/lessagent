import { display, window } from '@kit.ArkUI';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { isEffectiveDarkMode, systemBarThemeForDark } from '../protocol/Settings';
import {
  AdaptiveLayoutMetrics,
  AvoidRectPx,
  computeHorizontalCutoutInsetsPx,
  deriveAdaptiveLayout,
  DisplayOrientationMode,
  nextQuickOrientation,
  parseDisplayOrientation,
  QuickOrientationOverride,
  resolveEffectiveWindowOrientation,
  shouldHideNavigationIndicator
} from '../protocol/Layout';

let boundWindow: window.Window | undefined = undefined;
let sizeChangeHandler: ((size: window.Size) => void) | undefined = undefined;
let avoidAreaHandler: ((data: window.AvoidAreaOptions) => void) | undefined = undefined;
let currentSavedOrientation: DisplayOrientationMode = 'auto';
let currentQuickOverride: QuickOrientationOverride = '';
let lastMetrics: AdaptiveLayoutMetrics = deriveAdaptiveLayout({ widthVp: 0, heightVp: 0 });
let lastNavigationIndicatorVisible: boolean | undefined = undefined;
let lastAppliedDarkMode: boolean | undefined = undefined;

export function syncWindowAppearance(systemColorMode?: number, force: boolean = false): void {
  const main = boundWindow;
  if (!main) return;
  const appearance = AppStorage.get<string>('t3AppearanceMode') || 'system';
  const resolvedSystemMode = systemColorMode !== undefined
    ? systemColorMode
    : (AppStorage.get<number>('t3SystemColorMode') ?? -1);
  const isDark = isEffectiveDarkMode(appearance, resolvedSystemMode);
  if (!force && lastAppliedDarkMode === isDark) return;
  lastAppliedDarkMode = isDark;
  const theme = systemBarThemeForDark(isDark);
  try {
    main.setWindowBackgroundColor(theme.windowBackgroundColor);
  } catch (_) {
    hilog.warn(0x0000, 'WindowLayout', 'setWindowBackgroundColor failed');
  }
  void main.setWindowSystemBarProperties({
    statusBarContentColor: theme.statusBarContentColor,
    navigationBarContentColor: theme.navigationBarContentColor
  }).catch(() => {
    hilog.warn(0x0000, 'WindowLayout', 'setWindowSystemBarProperties failed');
  });
}

function pxToVp(main: window.Window | undefined, px: number): number {
  if (!Number.isFinite(px) || px <= 0) return 0;
  if (main) {
    try {
      const converted = main.getUIContext().px2vp(px);
      if (Number.isFinite(converted) && converted >= 0) return converted;
    } catch (_) {}
  }
  try {
    const density = display.getDefaultDisplaySync().densityPixels;
    if (Number.isFinite(density) && density > 0) {
      return px / density;
    }
  } catch (_) {}
  return px;
}

function vpToPx(main: window.Window | undefined, vp: number): number {
  if (!Number.isFinite(vp) || vp <= 0) return 0;
  if (main) {
    try {
      const converted = main.getUIContext().vp2px(vp);
      if (Number.isFinite(converted) && converted >= 0) return converted;
    } catch (_) {}
  }
  try {
    const density = display.getDefaultDisplaySync().densityPixels;
    if (Number.isFinite(density) && density > 0) {
      return vp * density;
    }
  } catch (_) {}
  return vp;
}

function bottomAvoidStartFromRect(rect: window.Rect | undefined, heightPx: number): number {
  if (!rect || !Number.isFinite(rect.height) || rect.height <= 0) return 0;
  if (Number.isFinite(rect.top) && rect.top > 0) return rect.top;
  return heightPx > rect.height ? heightPx - rect.height : 0;
}

function toAvoidRect(rect: window.Rect | undefined): AvoidRectPx | undefined {
  if (!rect) return undefined;
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
}

function publishMetrics(metrics: AdaptiveLayoutMetrics): void {
  lastMetrics = metrics;
  AppStorage.setOrCreate('t3WindowWidthVp', metrics.widthVp);
  AppStorage.setOrCreate('t3WindowHeightVp', metrics.heightVp);
  AppStorage.setOrCreate('t3SafeLeftVp', metrics.safeLeftVp);
  AppStorage.setOrCreate('t3SafeRightVp', metrics.safeRightVp);
  AppStorage.setOrCreate('t3NavIndicatorBottomVp', metrics.navigationIndicatorBottomVp);
  AppStorage.setOrCreate('t3IsLandscape', metrics.isLandscape);
  AppStorage.setOrCreate('t3CompactHeight', metrics.isCompactHeight);
  AppStorage.setOrCreate('t3UsesSplitView', metrics.usesSplitView);
  AppStorage.setOrCreate('t3NavRailWidthVp', metrics.navRailWidthVp);
  AppStorage.setOrCreate('t3SidebarWidthVp', metrics.sidebarWidthVp);
}

function publishOrientationState(): void {
  AppStorage.setOrCreate('t3DisplayOrientation', currentSavedOrientation);
  AppStorage.setOrCreate('t3QuickOrientationOverride', currentQuickOverride);
}

export function initializeWindowLayoutStorage(savedOrientation: DisplayOrientationMode = 'auto'): void {
  currentSavedOrientation = savedOrientation;
  currentQuickOverride = '';
  publishOrientationState();
  publishMetrics(lastMetrics);
}

function syncNavigationIndicatorVisibility(metrics: AdaptiveLayoutMetrics, force: boolean = false): void {
  const main = boundWindow;
  if (!main || metrics.widthVp <= 0 || metrics.heightVp <= 0) return;
  const shouldShow = !shouldHideNavigationIndicator(metrics);
  if (!force && lastNavigationIndicatorVisible === shouldShow) return;
  lastNavigationIndicatorVisible = shouldShow;
  void main.setSpecificSystemBarEnabled('navigationIndicator', shouldShow, true).catch(() => {
    hilog.warn(0x0000, 'WindowLayout', 'setSpecificSystemBarEnabled(navigationIndicator=%{public}s) failed', String(shouldShow));
  });
}

export function syncWindowLayoutMetrics(explicitSizePx?: window.Size, forceSystemBars: boolean = false): void {
  const main = boundWindow;
  if (!main) return;
  try {
    const props = main.getWindowProperties();
    const widthPx = explicitSizePx && explicitSizePx.width > 0 ? explicitSizePx.width : props.windowRect.width;
    const heightPx = explicitSizePx && explicitSizePx.height > 0 ? explicitSizePx.height : props.windowRect.height;
    let leftCutoutPx = 0;
    let rightCutoutPx = 0;
    let navIndicatorBottomPx = 0;
    try {
      const navArea = main.getWindowAvoidArea(window.AvoidAreaType.TYPE_NAVIGATION_INDICATOR);
      if (navArea?.visible !== false && navArea?.bottomRect && navArea.bottomRect.height > 0) {
        navIndicatorBottomPx = navArea.bottomRect.height;
      }
    } catch (_) {}
    try {
      const cutout = main.getWindowAvoidArea(window.AvoidAreaType.TYPE_CUTOUT);
      let topAvoidEndPx = 0;
      let bottomAvoidStartPx = 0;
      if (props.isLayoutFullScreen !== true) {
        if (props.drawableRect && Number.isFinite(props.drawableRect.top) && props.drawableRect.top > 0) {
          topAvoidEndPx = Math.max(topAvoidEndPx, props.drawableRect.top);
        }
        try {
          const systemArea = main.getWindowAvoidArea(window.AvoidAreaType.TYPE_SYSTEM);
          if (systemArea?.visible !== false) {
            if (systemArea?.topRect && systemArea.topRect.height > 0) {
              const topEnd = Math.max(0, systemArea.topRect.top) + systemArea.topRect.height;
              topAvoidEndPx = Math.max(topAvoidEndPx, topEnd);
            }
            const sysBottomStart = bottomAvoidStartFromRect(systemArea?.bottomRect, heightPx);
            if (sysBottomStart > 0) {
              bottomAvoidStartPx = bottomAvoidStartPx > 0
                ? Math.min(bottomAvoidStartPx, sysBottomStart)
                : sysBottomStart;
            }
          }
        } catch (_) {}
        try {
          const navArea = main.getWindowAvoidArea(window.AvoidAreaType.TYPE_NAVIGATION_INDICATOR);
          if (navArea?.visible !== false) {
            const navBottomStart = bottomAvoidStartFromRect(navArea?.bottomRect, heightPx);
            if (navBottomStart > 0) {
              bottomAvoidStartPx = bottomAvoidStartPx > 0
                ? Math.min(bottomAvoidStartPx, navBottomStart)
                : navBottomStart;
            }
          }
        } catch (_) {}
      }
      const insets = computeHorizontalCutoutInsetsPx(
        widthPx,
        toAvoidRect(cutout?.leftRect),
        toAvoidRect(cutout?.rightRect),
        {
          topAvoidEndPx,
          bottomAvoidStartPx,
          edgeTolerancePx: Math.round(vpToPx(main, 4))
        }
      );
      leftCutoutPx = insets.leftPx;
      rightCutoutPx = insets.rightPx;
    } catch (_) {}

    const metrics = deriveAdaptiveLayout({
      widthVp: pxToVp(main, widthPx),
      heightVp: pxToVp(main, heightPx),
      safeLeftVp: pxToVp(main, leftCutoutPx),
      safeRightVp: pxToVp(main, rightCutoutPx),
      navigationIndicatorBottomVp: pxToVp(main, navIndicatorBottomPx)
    });
    publishMetrics(metrics);
    syncNavigationIndicatorVisibility(metrics, forceSystemBars);
    hilog.info(
      0x0000,
      'WindowLayout',
      'size=%{public}dx%{public}dvp safe=%{public}d/%{public}d navBottom=%{public}d split=%{public}s compactH=%{public}s',
      metrics.widthVp,
      metrics.heightVp,
      metrics.safeLeftVp,
      metrics.safeRightVp,
      metrics.navigationIndicatorBottomVp,
      String(metrics.usesSplitView),
      String(metrics.isCompactHeight)
    );
  } catch (_) {
    hilog.warn(0x0000, 'WindowLayout', 'Unable to read window metrics');
  }
}

export function updateFallbackRootArea(widthVp: number, heightVp: number): void {
  if (lastMetrics.widthVp > 0 && lastMetrics.heightVp > 0) return;
  if (!Number.isFinite(widthVp) || !Number.isFinite(heightVp) || widthVp <= 0 || heightVp <= 0) return;
  publishMetrics(deriveAdaptiveLayout({ widthVp, heightVp }));
}

async function applyOrientationEnum(orientation: number): Promise<void> {
  const main = boundWindow;
  if (!main) return;
  try {
    await main.setPreferredOrientation(orientation as window.Orientation);
  } catch (_) {
    hilog.warn(0x0000, 'WindowLayout', 'setPreferredOrientation(%{public}d) was ignored or unsupported', orientation);
  }
}

export function attachMainWindow(main: window.Window, savedOrientation: DisplayOrientationMode): void {
  detachMainWindow();
  boundWindow = main;
  currentSavedOrientation = savedOrientation;
  currentQuickOverride = '';
  publishOrientationState();

  sizeChangeHandler = (size: window.Size): void => {
    syncWindowLayoutMetrics(size);
  };
  avoidAreaHandler = (data: window.AvoidAreaOptions): void => {
    if (data.type === window.AvoidAreaType.TYPE_CUTOUT ||
      data.type === window.AvoidAreaType.TYPE_SYSTEM ||
      data.type === window.AvoidAreaType.TYPE_NAVIGATION_INDICATOR) {
      syncWindowLayoutMetrics();
    }
  };
  try {
    main.on('windowSizeChange', sizeChangeHandler);
  } catch (_) {}
  try {
    main.on('avoidAreaChange', avoidAreaHandler);
  } catch (_) {}

  syncWindowLayoutMetrics();
  syncWindowAppearance(undefined, true);
  void applyOrientationEnum(resolveEffectiveWindowOrientation(currentSavedOrientation, currentQuickOverride));
}

export function detachMainWindow(): void {
  const main = boundWindow;
  if (main) {
    if (sizeChangeHandler) {
      try { main.off('windowSizeChange', sizeChangeHandler); } catch (_) {}
    }
    if (avoidAreaHandler) {
      try { main.off('avoidAreaChange', avoidAreaHandler); } catch (_) {}
    }
  }
  boundWindow = undefined;
  sizeChangeHandler = undefined;
  avoidAreaHandler = undefined;
  lastNavigationIndicatorVisible = undefined;
  lastAppliedDarkMode = undefined;
}

export async function applySavedDisplayOrientation(mode: string): Promise<void> {
  const parsed = parseDisplayOrientation(mode);
  currentSavedOrientation = parsed;
  currentQuickOverride = '';
  publishOrientationState();
  await applyOrientationEnum(resolveEffectiveWindowOrientation(currentSavedOrientation, currentQuickOverride));
}

export async function toggleQuickOrientation(): Promise<void> {
  const decision = nextQuickOrientation(
    currentSavedOrientation,
    currentQuickOverride,
    lastMetrics.isLandscape
  );
  currentQuickOverride = decision.override;
  publishOrientationState();
  await applyOrientationEnum(decision.windowOrientation);
}

export function currentAdaptiveLayout(): AdaptiveLayoutMetrics {
  return lastMetrics;
}
