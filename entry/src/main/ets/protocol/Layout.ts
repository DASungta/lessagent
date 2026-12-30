export type DisplayOrientationMode = 'auto' | 'landscape' | 'portrait';
export type QuickOrientationOverride = '' | 'landscape' | 'portrait';
export type AdaptiveSheetKind = 'bottom' | 'side' | 'center';

/**
 * Mirrors HarmonyOS `@kit.ArkUI` `window.Orientation` numeric enum values so
 * layout/orientation decisions stay pure and unit-testable outside ArkUI.
 */
export const WINDOW_ORIENTATION_PORTRAIT = 1;
export const WINDOW_ORIENTATION_AUTO_ROTATION_LANDSCAPE = 7;
export const WINDOW_ORIENTATION_AUTO_ROTATION_UNSPECIFIED = 12;
export const WINDOW_ORIENTATION_USER_ROTATION_PORTRAIT = 13;

export const SPLIT_VIEW_MIN_USABLE_WIDTH_VP = 600;
export const LANDSCAPE_MIN_WIDTH_VP = 520;
export const COMPACT_HEIGHT_MAX_VP = 500;
export const NAV_RAIL_COMPACT_WIDTH_VP = 52;
export const NAV_RAIL_WIDE_WIDTH_VP = 60;
export const SIDEBAR_MIN_WIDTH_VP = 220;
export const SIDEBAR_MAX_WIDTH_VP = 340;
export const DETAIL_MIN_WIDTH_VP = 320;
export const CHAT_READING_MAX_WIDTH_VP = 840;

export interface AvoidRectPx {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface HorizontalCutoutInsetsPx {
  leftPx: number;
  rightPx: number;
}

export interface HorizontalCutoutBoundsPx {
  topAvoidEndPx?: number;
  bottomAvoidStartPx?: number;
  edgeTolerancePx?: number;
}

export interface WindowMetricsInput {
  widthVp: number;
  heightVp: number;
  safeLeftVp?: number;
  safeRightVp?: number;
  navigationIndicatorBottomVp?: number;
}

export interface AdaptiveLayoutMetrics {
  widthVp: number;
  heightVp: number;
  safeLeftVp: number;
  safeRightVp: number;
  navigationIndicatorBottomVp: number;
  usableWidthVp: number;
  isLandscape: boolean;
  isCompactHeight: boolean;
  usesSplitView: boolean;
  navRailWidthVp: number;
  sidebarWidthVp: number;
  detailWidthVp: number;
}

export interface QuickOrientationDecision {
  override: QuickOrientationOverride;
  windowOrientation: number;
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

function nonNegativeFinite(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

export function isDisplayOrientationMode(value: string): boolean {
  return value === 'auto' || value === 'landscape' || value === 'portrait';
}

export function parseDisplayOrientation(value: Object | undefined): DisplayOrientationMode {
  if (value === undefined) return 'auto';
  if (value === 'auto') return 'auto';
  if (value === 'landscape') return 'landscape';
  if (value === 'portrait') return 'portrait';
  throw new Error('屏幕方向设置无效');
}

export function displayOrientationLabel(mode: DisplayOrientationMode): string {
  if (mode === 'landscape') return '锁定横屏';
  if (mode === 'portrait') return '锁定竖屏';
  return '跟随系统';
}

export function windowOrientationForMode(mode: DisplayOrientationMode): number {
  if (mode === 'landscape') return WINDOW_ORIENTATION_AUTO_ROTATION_LANDSCAPE;
  if (mode === 'portrait') return WINDOW_ORIENTATION_PORTRAIT;
  return WINDOW_ORIENTATION_AUTO_ROTATION_UNSPECIFIED;
}

export function resolveEffectiveWindowOrientation(
  savedMode: DisplayOrientationMode,
  override: QuickOrientationOverride
): number {
  if (override === 'landscape') return WINDOW_ORIENTATION_AUTO_ROTATION_LANDSCAPE;
  if (override === 'portrait') return WINDOW_ORIENTATION_PORTRAIT;
  return windowOrientationForMode(savedMode);
}

/**
 * Computes the next state when the user taps the quick orientation toggle in the top bar / rail.
 * Guarantees a visible switch between portrait and landscape regardless of system rotation lock,
 * while restoring sensor-following auto-rotation when leaving a temporary landscape session.
 */
export function nextQuickOrientation(
  savedMode: DisplayOrientationMode,
  currentOverride: QuickOrientationOverride,
  isCurrentlyLandscape: boolean
): QuickOrientationDecision {
  if (!isCurrentlyLandscape) {
    if (savedMode === 'landscape') {
      return { override: '', windowOrientation: WINDOW_ORIENTATION_AUTO_ROTATION_LANDSCAPE };
    }
    return { override: 'landscape', windowOrientation: WINDOW_ORIENTATION_AUTO_ROTATION_LANDSCAPE };
  }
  if (savedMode === 'landscape') {
    return { override: 'portrait', windowOrientation: WINDOW_ORIENTATION_PORTRAIT };
  }
  if (savedMode === 'portrait') {
    return { override: '', windowOrientation: WINDOW_ORIENTATION_PORTRAIT };
  }
  // savedMode === 'auto': USER_ROTATION_PORTRAIT flips immediately to portrait and resumes sensor auto-rotation.
  return {
    override: currentOverride === 'landscape' ? '' : '',
    windowOrientation: WINDOW_ORIENTATION_USER_ROTATION_PORTRAIT
  };
}

function cutoutOverlapsContentVertically(
  rect: AvoidRectPx,
  bounds?: HorizontalCutoutBoundsPx
): boolean {
  const rectTop = nonNegativeFinite(rect.top);
  const rectHeight = nonNegativeFinite(rect.height);
  if (rectHeight <= 0) return false;
  if (!bounds) return true;
  const rectBottom = rectTop + rectHeight;
  const tolerance = nonNegativeFinite(bounds.edgeTolerancePx);
  const topAvoidEnd = nonNegativeFinite(bounds.topAvoidEndPx);
  if (topAvoidEnd > 0 && rectBottom <= topAvoidEnd + tolerance) {
    return false;
  }
  const bottomAvoidStart = nonNegativeFinite(bounds.bottomAvoidStartPx);
  if (bottomAvoidStart > 0 && rectTop >= Math.max(0, bottomAvoidStart - tolerance)) {
    return false;
  }
  return true;
}

export function computeHorizontalCutoutInsetsPx(
  windowWidthPx: number,
  leftRect?: AvoidRectPx,
  rightRect?: AvoidRectPx,
  bounds?: HorizontalCutoutBoundsPx
): HorizontalCutoutInsetsPx {
  const width = nonNegativeFinite(windowWidthPx);
  if (width <= 0) return { leftPx: 0, rightPx: 0 };
  const maxEdgePx = Math.floor(width * 0.2);

  let leftPx = 0;
  if (leftRect && nonNegativeFinite(leftRect.width) > 0 &&
    cutoutOverlapsContentVertically(leftRect, bounds)) {
    const end = nonNegativeFinite(leftRect.left) + nonNegativeFinite(leftRect.width);
    leftPx = clamp(Math.round(end), 0, maxEdgePx);
  }

  let rightPx = 0;
  if (rightRect && nonNegativeFinite(rightRect.width) > 0 &&
    cutoutOverlapsContentVertically(rightRect, bounds)) {
    const rectLeft = nonNegativeFinite(rightRect.left);
    const rectWidth = nonNegativeFinite(rightRect.width);
    const distanceFromRight = rectLeft > 0 && rectLeft < width ? width - rectLeft : rectWidth;
    rightPx = clamp(Math.round(Math.max(rectWidth, distanceFromRight)), 0, maxEdgePx);
  }

  return { leftPx, rightPx };
}

export function deriveAdaptiveLayout(input: WindowMetricsInput): AdaptiveLayoutMetrics {
  const widthVp = Math.round(nonNegativeFinite(input.widthVp));
  const heightVp = Math.round(nonNegativeFinite(input.heightVp));
  const maxEdge = Math.floor(widthVp * 0.2);
  const safeLeftVp = clamp(Math.round(nonNegativeFinite(input.safeLeftVp)), 0, maxEdge);
  const safeRightVp = clamp(Math.round(nonNegativeFinite(input.safeRightVp)), 0, maxEdge);
  const maxBottomNav = heightVp > 0 ? Math.floor(heightVp * 0.15) : 64;
  const navigationIndicatorBottomVp = clamp(
    Math.round(nonNegativeFinite(input.navigationIndicatorBottomVp)),
    0,
    maxBottomNav
  );
  const usableWidthVp = Math.max(0, widthVp - safeLeftVp - safeRightVp);
  const isLandscape = widthVp > heightVp && widthVp >= LANDSCAPE_MIN_WIDTH_VP;
  const isCompactHeight = heightVp > 0 && heightVp < COMPACT_HEIGHT_MAX_VP;
  const usesSplitView = usableWidthVp >= SPLIT_VIEW_MIN_USABLE_WIDTH_VP;

  if (!usesSplitView) {
    return {
      widthVp,
      heightVp,
      safeLeftVp,
      safeRightVp,
      navigationIndicatorBottomVp,
      usableWidthVp,
      isLandscape,
      isCompactHeight,
      usesSplitView: false,
      navRailWidthVp: 0,
      sidebarWidthVp: 0,
      detailWidthVp: usableWidthVp
    };
  }

  const navRailWidthVp = usableWidthVp >= 900 && !isCompactHeight
    ? NAV_RAIL_WIDE_WIDTH_VP
    : NAV_RAIL_COMPACT_WIDTH_VP;
  const workspaceWidthVp = Math.max(0, usableWidthVp - navRailWidthVp);
  const maxSidebar = Math.min(SIDEBAR_MAX_WIDTH_VP, Math.max(SIDEBAR_MIN_WIDTH_VP, workspaceWidthVp - DETAIL_MIN_WIDTH_VP));
  const sidebarWidthVp = clamp(Math.round(workspaceWidthVp * 0.34), SIDEBAR_MIN_WIDTH_VP, maxSidebar);
  const detailWidthVp = Math.max(0, workspaceWidthVp - sidebarWidthVp);

  return {
    widthVp,
    heightVp,
    safeLeftVp,
    safeRightVp,
    navigationIndicatorBottomVp,
    usableWidthVp,
    isLandscape,
    isCompactHeight,
    usesSplitView: true,
    navRailWidthVp,
    sidebarWidthVp,
    detailWidthVp
  };
}

export function shouldHideNavigationIndicator(metrics: AdaptiveLayoutMetrics): boolean {
  return metrics.isLandscape;
}

/**
 * Computes extra bottom padding for the floating HomeBottomBar inside the system safe area.
 * When the system gesture navigation indicator avoid area (~28vp) is visible, it already leaves
 * ~16-18vp of visual breathing room above the indicator pill, so adding another 16vp floats the
 * bar awkwardly high.
 */
export function resolveHomeBottomBarPaddingBottom(navigationIndicatorBottomVp: number): number {
  const navBottom = nonNegativeFinite(navigationIndicatorBottomVp);
  if (navBottom >= 16) return 0;
  return clamp(Math.round(16 - navBottom), 0, 16);
}

/**
 * Computes scroll content bottom clearance so the last item scrolls cleanly above HomeBottomBar.
 */
export function resolveHomeBottomBarContentInset(
  usesSplitView: boolean,
  navigationIndicatorBottomVp: number
): number {
  if (usesSplitView) return 16;
  return 72 + resolveHomeBottomBarPaddingBottom(navigationIndicatorBottomVp);
}

/**
 * Computes bottom padding for the chat composer inside the system safe area.
 */
export function resolveChatComposerPaddingBottom(
  composerFocused: boolean,
  isCompactHeight: boolean,
  navigationIndicatorBottomVp: number
): number {
  if (composerFocused || isCompactHeight) return 8;
  const navBottom = nonNegativeFinite(navigationIndicatorBottomVp);
  if (navBottom >= 12) return 4;
  return 12;
}

export interface UndoNoticeLayoutInput {
  usesSplitView: boolean;
  splitSidebarVisible: boolean;
  splitSidebarMode: 'sessions' | 'workflows' | 'settings' | 'none';
  navRailWidthVp: number;
  sidebarWidthVp: number;
  showHomeBottomBar: boolean;
  page: string;
  composerAreaHeightVp: number;
  navigationIndicatorBottomVp: number;
}

export interface UndoNoticeLayout {
  leftInsetVp: number;
  rightInsetVp: number;
  bottomInsetVp: number;
  fixedWidthVp: number;
  maxWidthVp: number;
  alignStart: boolean;
}

/**
 * Computes floating placement for the bottom undo toast so it sits directly above HomeBottomBar
 * on portrait phones, stays within the sessions sidebar in split view, and clears the chat
 * composer if the user navigates into a chat before the undo timer expires.
 */
export function resolveUndoNoticeLayout(input: UndoNoticeLayoutInput): UndoNoticeLayout {
  const navBottomPadding = resolveHomeBottomBarPaddingBottom(input.navigationIndicatorBottomVp);
  const standaloneBottom = Math.max(12, navBottomPadding);
  if (input.usesSplitView) {
    const navRail = nonNegativeFinite(input.navRailWidthVp);
    const sidebar = nonNegativeFinite(input.sidebarWidthVp);
    if (input.splitSidebarVisible && input.splitSidebarMode === 'sessions' && sidebar > 144) {
      const sideInset = 12;
      const width = Math.max(0, sidebar - sideInset * 2);
      return {
        leftInsetVp: navRail + sideInset,
        rightInsetVp: sideInset,
        bottomInsetVp: standaloneBottom,
        fixedWidthVp: width,
        maxWidthVp: width,
        alignStart: true
      };
    }
    return {
      leftInsetVp: navRail + 16,
      rightInsetVp: 16,
      bottomInsetVp: standaloneBottom,
      fixedWidthVp: 0,
      maxWidthVp: 380,
      alignStart: false
    };
  }
  if (input.showHomeBottomBar) {
    return {
      leftInsetVp: 16,
      rightInsetVp: 16,
      bottomInsetVp: 0,
      fixedWidthVp: 0,
      maxWidthVp: 0,
      alignStart: false
    };
  }
  const bottomInsetVp = input.page === 'chat'
    ? Math.max(76, Math.ceil(nonNegativeFinite(input.composerAreaHeightVp)) + 12)
    : standaloneBottom;
  return {
    leftInsetVp: 16,
    rightInsetVp: 16,
    bottomInsetVp,
    fixedWidthVp: 0,
    maxWidthVp: 0,
    alignStart: false
  };
}

export function resolveSheetKind(panel: string, usesSplitView: boolean): AdaptiveSheetKind {
  if (!usesSplitView) return 'bottom';
  if (panel === 'markdown-image' || panel === 'mcp-app') return 'center';
  return 'side';
}

export function resolveSheetHeight(panel: string, isCompactHeight: boolean): string {
  if (isCompactHeight) {
    if (panel === 'rename') return '76%';
    if (panel === 'paste-context' || panel === 'background-work') return '82%';
    if (panel === 'markdown-image' || panel === 'mcp-app') return '94%';
    return '92%';
  }
  if (panel === 'thread') return '66%';
  if (panel === 'attachment') return '80%';
  if (panel === 'extras' || panel === 'agents') return '62%';
  if (panel === 'background-work') return '52%';
  if (panel === 'composer-command') return '78%';
  if (panel === 'paste-context') return '48%';
  if (panel === 'markdown-image') return '92%';
  if (panel === 'rename') return '36%';
  if (panel === 'filter') return '58%';
  if (panel === 'linked-thread' || panel === 'side-thread' || panel === 'link-batch' || panel === 'mcp-app') return '88%';
  if (panel === 'mcp-sign-in') return '72%';
  if (panel === 'cloud' || panel === 'snooze' || panel === 'group-snooze' || panel === 'group-edit' || panel === 'group-assign') return '85%';
  return '70%';
}

/**
 * Determines which split-view sidebar mode matches the active page.
 * - 'sessions': thread list sidebar on the left, chat / chat subpages / empty state on the right.
 * - 'workflows': workflows list sidebar on the left, workflow run detail / empty state on the right.
 * - 'settings': settings navigation sidebar on the left, settings section / projects / archive on the right.
 * - 'none': full-workspace views (PRs, Issues, Usage) beside the left navigation rail.
 */
export function resolveSplitSidebarMode(
  page: string,
  workflowReturnPage: string,
  linkedThreadReturnPage: string = 'chat'
): 'sessions' | 'workflows' | 'settings' | 'none' {
  if (page === 'home-pulls' || page === 'home-issues' || page === 'usage') {
    return 'none';
  }
  if (page === 'workflow-run') {
    if (workflowReturnPage === 'home-pulls' || workflowReturnPage === 'home-issues') return 'none';
    if (workflowReturnPage === 'project-issues') return 'settings';
    if (workflowReturnPage === 'pull-requests' || workflowReturnPage === 'issues') return 'sessions';
    return 'workflows';
  }
  if (page === 'linked-thread') {
    if (linkedThreadReturnPage === 'workflows') return 'workflows';
    if (linkedThreadReturnPage === 'workflow-run') {
      if (workflowReturnPage === 'home-pulls' || workflowReturnPage === 'home-issues') return 'none';
      if (workflowReturnPage === 'project-issues') return 'settings';
      if (workflowReturnPage === 'pull-requests' || workflowReturnPage === 'issues') return 'sessions';
      return 'workflows';
    }
    return 'sessions';
  }
  if (page === 'workflows') return 'workflows';
  if (page === 'settings' || page === 'project-overview' || page === 'archive' || page === 'project-issues') {
    return 'settings';
  }
  return 'sessions';
}

export type RailTabId = 'sessions' | 'home-pulls' | 'workflows' | 'usage' | 'settings';

export function resolveRailActiveTab(
  page: string,
  workflowReturnPage: string,
  linkedThreadReturnPage: string = 'chat'
): RailTabId {
  if (page === 'home-pulls' || page === 'home-issues') return 'home-pulls';
  if (page === 'usage') return 'usage';
  if (page === 'workflows') return 'workflows';
  if (page === 'settings' || page === 'project-overview' || page === 'archive' || page === 'project-issues') {
    return 'settings';
  }
  if (page === 'workflow-run') {
    if (workflowReturnPage === 'home-pulls' || workflowReturnPage === 'home-issues') return 'home-pulls';
    if (workflowReturnPage === 'project-issues') return 'settings';
    if (workflowReturnPage === 'pull-requests' || workflowReturnPage === 'issues') return 'sessions';
    return 'workflows';
  }
  if (page === 'linked-thread') {
    if (linkedThreadReturnPage === 'workflows') return 'workflows';
    if (linkedThreadReturnPage === 'workflow-run') {
      if (workflowReturnPage === 'home-pulls' || workflowReturnPage === 'home-issues') return 'home-pulls';
      if (workflowReturnPage === 'project-issues') return 'settings';
      if (workflowReturnPage === 'pull-requests' || workflowReturnPage === 'issues') return 'sessions';
      return 'workflows';
    }
    return 'sessions';
  }
  return 'sessions';
}
