import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compile, data } from './load-core.mjs';

const layoutSrc = await readFile(new URL('../entry/src/main/ets/protocol/Layout.ts', import.meta.url), 'utf8');
const layout = await import(data(compile(layoutSrc)));

test('deriveAdaptiveLayout switches cleanly between portrait phone, landscape phone, foldable, and tablet', () => {
  // Mate 60 Pro portrait (~388 x 837 vp)
  const portrait = layout.deriveAdaptiveLayout({ widthVp: 388, heightVp: 837 });
  assert.equal(portrait.usesSplitView, false);
  assert.equal(portrait.isLandscape, false);
  assert.equal(layout.shouldHideNavigationIndicator(portrait), false);
  assert.equal(portrait.isCompactHeight, false);
  assert.equal(portrait.navRailWidthVp, 0);
  assert.equal(portrait.sidebarWidthVp, 0);

  // Mate 60 Pro landscape (~837 x 388 vp with 38 vp left camera cutout)
  const phoneLandscape = layout.deriveAdaptiveLayout({ widthVp: 837, heightVp: 388, safeLeftVp: 38, safeRightVp: 0 });
  assert.equal(phoneLandscape.usesSplitView, true);
  assert.equal(phoneLandscape.isLandscape, true);
  assert.equal(layout.shouldHideNavigationIndicator(phoneLandscape), true);
  assert.equal(phoneLandscape.isCompactHeight, true);
  assert.equal(phoneLandscape.usableWidthVp, 799);
  assert.equal(phoneLandscape.navRailWidthVp, 52);
  assert.ok(phoneLandscape.sidebarWidthVp >= 220 && phoneLandscape.sidebarWidthVp <= 340);
  assert.ok(phoneLandscape.detailWidthVp >= 320);
  assert.equal(phoneLandscape.navRailWidthVp + phoneLandscape.sidebarWidthVp + phoneLandscape.detailWidthVp, 799);

  // Unfolded foldable (square-ish 715 x 650 vp) -> split view without compact height
  const foldable = layout.deriveAdaptiveLayout({ widthVp: 715, heightVp: 650 });
  assert.equal(foldable.usesSplitView, true);
  assert.equal(foldable.isCompactHeight, false);
  assert.ok(foldable.sidebarWidthVp >= 220);
  assert.ok(foldable.detailWidthVp >= 320);

  // Tablet landscape (1120 x 720 vp) -> wide nav rail & capped sidebar
  const tablet = layout.deriveAdaptiveLayout({ widthVp: 1120, heightVp: 720 });
  assert.equal(tablet.usesSplitView, true);
  assert.equal(tablet.isLandscape, true);
  assert.equal(layout.shouldHideNavigationIndicator(tablet), true);
  assert.equal(tablet.isCompactHeight, false);
  assert.equal(tablet.navRailWidthVp, 60);
  assert.equal(tablet.sidebarWidthVp, 340);
  assert.equal(tablet.detailWidthVp, 720);

  // Narrow split-screen window (560 x 720 vp) -> collapses back to single-pane
  const narrowSplit = layout.deriveAdaptiveLayout({ widthVp: 560, heightVp: 720 });
  assert.equal(narrowSplit.usesSplitView, false);
  assert.equal(layout.shouldHideNavigationIndicator(narrowSplit), false);
  assert.equal(layout.shouldHideNavigationIndicator(layout.deriveAdaptiveLayout({ widthVp: 0, heightVp: 0 })), false);
});

test('computeHorizontalCutoutInsetsPx handles left/right camera punch-holes and clamps oversized rects', () => {
  // Left camera cutout in landscape (2720px wide, cutout 0..124px)
  assert.deepEqual(
    layout.computeHorizontalCutoutInsetsPx(2720, { left: 0, top: 480, width: 124, height: 300 }, { left: 0, top: 0, width: 0, height: 0 }),
    { leftPx: 124, rightPx: 0 }
  );
  // Right camera cutout in reverse landscape (2720px wide, cutout at x=2596, width=124)
  assert.deepEqual(
    layout.computeHorizontalCutoutInsetsPx(2720, { left: 0, top: 0, width: 0, height: 0 }, { left: 2596, top: 480, width: 124, height: 300 }),
    { leftPx: 0, rightPx: 124 }
  );
  // Clamp unreasonable cutout to 20% of window width
  assert.deepEqual(
    layout.computeHorizontalCutoutInsetsPx(1000, { left: 0, top: 0, width: 450, height: 100 }),
    { leftPx: 200, rightPx: 0 }
  );
  // Tablet top-left corner punch-hole enclosed by visible status bar (e.g. MatePad Mini landscape) -> no left dead strip
  assert.deepEqual(
    layout.computeHorizontalCutoutInsetsPx(
      2000,
      { left: 20, top: 15, width: 64, height: 64 },
      { left: 0, top: 0, width: 0, height: 0 },
      { topAvoidEndPx: 81, bottomAvoidStartPx: 0, edgeTolerancePx: 8 }
    ),
    { leftPx: 0, rightPx: 0 }
  );
  // Corner cutout flush with status bar seam (within 4vp tolerance) -> still excluded
  assert.deepEqual(
    layout.computeHorizontalCutoutInsetsPx(
      2000,
      { left: 0, top: 0, width: 84, height: 84 },
      undefined,
      { topAvoidEndPx: 81, bottomAvoidStartPx: 0, edgeTolerancePx: 8 }
    ),
    { leftPx: 0, rightPx: 0 }
  );
  // Reverse landscape tablet: bottom-right corner punch-hole when navigation indicator is hidden -> still avoided
  assert.deepEqual(
    layout.computeHorizontalCutoutInsetsPx(
      2000,
      undefined,
      { left: 1916, top: 1166, width: 64, height: 64 },
      { topAvoidEndPx: 81, bottomAvoidStartPx: 0, edgeTolerancePx: 8 }
    ),
    { leftPx: 0, rightPx: 84 }
  );
  // Phone landscape mid-edge cutout still avoided even if status bar is visible
  assert.deepEqual(
    layout.computeHorizontalCutoutInsetsPx(
      2720,
      { left: 0, top: 480, width: 124, height: 300 },
      undefined,
      { topAvoidEndPx: 81, bottomAvoidStartPx: 0, edgeTolerancePx: 12 }
    ),
    { leftPx: 124, rightPx: 0 }
  );
});

test('orientation validation and quick toggle state machine guarantee predictable landscape/portrait switches', () => {
  assert.equal(layout.parseDisplayOrientation(undefined), 'auto');
  assert.equal(layout.parseDisplayOrientation('landscape'), 'landscape');
  assert.equal(layout.parseDisplayOrientation('portrait'), 'portrait');
  assert.throws(() => layout.parseDisplayOrientation('upside-down'), /方向/);

  // Auto mode in portrait -> tap enters forced landscape (ignoring Control Panel rotation lock)
  assert.deepEqual(layout.nextQuickOrientation('auto', '', false), {
    override: 'landscape',
    windowOrientation: layout.WINDOW_ORIENTATION_AUTO_ROTATION_LANDSCAPE
  });
  // Auto mode in landscape -> tap exits back to portrait and resumes sensor auto-rotation
  assert.deepEqual(layout.nextQuickOrientation('auto', 'landscape', true), {
    override: '',
    windowOrientation: layout.WINDOW_ORIENTATION_USER_ROTATION_PORTRAIT
  });
  // Locked landscape -> tap temporarily switches to portrait, second tap restores landscape
  assert.deepEqual(layout.nextQuickOrientation('landscape', '', true), {
    override: 'portrait',
    windowOrientation: layout.WINDOW_ORIENTATION_PORTRAIT
  });
  assert.deepEqual(layout.nextQuickOrientation('landscape', 'portrait', false), {
    override: '',
    windowOrientation: layout.WINDOW_ORIENTATION_AUTO_ROTATION_LANDSCAPE
  });
  // Locked portrait -> tap temporarily enters landscape, second tap returns to locked portrait
  assert.deepEqual(layout.nextQuickOrientation('portrait', '', false), {
    override: 'landscape',
    windowOrientation: layout.WINDOW_ORIENTATION_AUTO_ROTATION_LANDSCAPE
  });
  assert.deepEqual(layout.nextQuickOrientation('portrait', 'landscape', true), {
    override: '',
    windowOrientation: layout.WINDOW_ORIENTATION_PORTRAIT
  });
});

test('resolveSheetKind, resolveSheetHeight, and resolveSplitSidebarMode handle landscape and subpages cleanly', () => {
  assert.equal(layout.resolveSheetKind('thread', false), 'bottom');
  assert.equal(layout.resolveSheetKind('thread', true), 'side');
  assert.equal(layout.resolveSheetKind('markdown-image', true), 'center');
  assert.equal(layout.resolveSheetKind('mcp-app', true), 'center');

  assert.equal(layout.resolveSheetHeight('rename', false), '36%');
  assert.equal(layout.resolveSheetHeight('rename', true), '76%');
  assert.equal(layout.resolveSheetHeight('thread', true), '92%');

  assert.equal(layout.resolveSplitSidebarMode('sessions', 'workflows'), 'sessions');
  assert.equal(layout.resolveSplitSidebarMode('chat', 'workflows'), 'sessions');
  assert.equal(layout.resolveSplitSidebarMode('terminal', 'workflows'), 'sessions');
  assert.equal(layout.resolveSplitSidebarMode('files', 'workflows'), 'sessions');
  assert.equal(layout.resolveSplitSidebarMode('review', 'workflows'), 'sessions');
  assert.equal(layout.resolveSplitSidebarMode('workflows', 'workflows'), 'workflows');
  assert.equal(layout.resolveSplitSidebarMode('workflow-run', 'workflows'), 'workflows');
  assert.equal(layout.resolveSplitSidebarMode('workflow-run', 'home-pulls'), 'none');
  assert.equal(layout.resolveSplitSidebarMode('workflow-run', 'pull-requests'), 'sessions');
  assert.equal(layout.resolveSplitSidebarMode('workflow-run', 'project-issues'), 'settings');
  assert.equal(layout.resolveSplitSidebarMode('settings', 'workflows'), 'settings');
  assert.equal(layout.resolveSplitSidebarMode('project-overview', 'workflows'), 'settings');
  assert.equal(layout.resolveSplitSidebarMode('archive', 'workflows'), 'settings');
  assert.equal(layout.resolveSplitSidebarMode('home-pulls', 'workflows'), 'none');
  assert.equal(layout.resolveSplitSidebarMode('home-issues', 'workflows'), 'none');
  assert.equal(layout.resolveSplitSidebarMode('usage', 'workflows'), 'none');

  assert.equal(layout.resolveRailActiveTab('sessions', 'workflows'), 'sessions');
  assert.equal(layout.resolveRailActiveTab('chat', 'workflows'), 'sessions');
  assert.equal(layout.resolveRailActiveTab('terminal', 'workflows'), 'sessions');
  assert.equal(layout.resolveRailActiveTab('home-pulls', 'workflows'), 'home-pulls');
  assert.equal(layout.resolveRailActiveTab('home-issues', 'workflows'), 'home-pulls');
  assert.equal(layout.resolveRailActiveTab('workflows', 'workflows'), 'workflows');
  assert.equal(layout.resolveRailActiveTab('workflow-run', 'workflows'), 'workflows');
  assert.equal(layout.resolveRailActiveTab('workflow-run', 'home-pulls'), 'home-pulls');
  assert.equal(layout.resolveRailActiveTab('workflow-run', 'project-issues'), 'settings');
  assert.equal(layout.resolveRailActiveTab('workflow-run', 'pull-requests'), 'sessions');
  assert.equal(layout.resolveRailActiveTab('usage', 'workflows'), 'usage');
  assert.equal(layout.resolveRailActiveTab('settings', 'workflows'), 'settings');
  assert.equal(layout.resolveRailActiveTab('project-overview', 'workflows'), 'settings');
  assert.equal(layout.resolveRailActiveTab('archive', 'workflows'), 'settings');
  assert.equal(layout.resolveRailActiveTab('project-issues', 'workflows'), 'settings');
  assert.equal(layout.resolveRailActiveTab('linked-thread', 'workflows', 'workflows'), 'workflows');
});

test('bottom navigation indicator immersion helpers adapt HomeBottomBar and composer spacing cleanly', () => {
  const portraitWithNav = layout.deriveAdaptiveLayout({
    widthVp: 388,
    heightVp: 837,
    navigationIndicatorBottomVp: 28
  });
  assert.equal(portraitWithNav.navigationIndicatorBottomVp, 28);
  assert.equal(layout.resolveHomeBottomBarPaddingBottom(28), 0);
  assert.equal(layout.resolveHomeBottomBarPaddingBottom(16), 0);
  assert.equal(layout.resolveHomeBottomBarPaddingBottom(10), 6);
  assert.equal(layout.resolveHomeBottomBarPaddingBottom(0), 16);

  assert.equal(layout.resolveHomeBottomBarContentInset(false, 28), 72);
  assert.equal(layout.resolveHomeBottomBarContentInset(false, 0), 88);
  assert.equal(layout.resolveHomeBottomBarContentInset(true, 28), 16);

  assert.equal(layout.resolveChatComposerPaddingBottom(false, false, 28), 4);
  assert.equal(layout.resolveChatComposerPaddingBottom(false, false, 0), 12);
  assert.equal(layout.resolveChatComposerPaddingBottom(true, false, 28), 8);
  assert.equal(layout.resolveChatComposerPaddingBottom(false, true, 28), 8);

  // Oversized bogus nav indicator height is clamped to 15% of window height
  const clamped = layout.deriveAdaptiveLayout({
    widthVp: 388,
    heightVp: 800,
    navigationIndicatorBottomVp: 400
  });
  assert.equal(clamped.navigationIndicatorBottomVp, 120);
});

test('HarmonyOS manifest, EntryAbility, Index, and Settings wire landscape orientation and dual-pane layout', async () => {
  const manifest = await readFile(new URL('../entry/src/main/module.json5', import.meta.url), 'utf8');
  assert.match(manifest, /"tablet"/);
  assert.match(manifest, /"orientation"\s*:\s*"auto_rotation_unspecified"/);
  assert.match(manifest, /"supportWindowMode"\s*:\s*\[[\s\S]*"split"/);

  const windowLayout = await readFile(new URL('../entry/src/main/ets/services/WindowLayout.ets', import.meta.url), 'utf8');
  assert.ok(windowLayout.includes("setSpecificSystemBarEnabled('navigationIndicator'"));

  const ability = await readFile(new URL('../entry/src/main/ets/entryability/EntryAbility.ets', import.meta.url), 'utf8');
  assert.ok(ability.includes('attachMainWindow('));
  assert.ok(ability.includes('detachMainWindow('));

  const index = await readFile(new URL('../entry/src/main/ets/pages/Index.ets', import.meta.url), 'utf8');
  assert.ok(index.includes('WorkspaceNavRail({'));
  assert.ok(index.includes('this.splitSidebarVisible()'));
  assert.ok(index.includes('this.sheetPreferType()'));
  assert.ok(index.includes('this.orientationQuickButton()'));
  // Composer must declare explicit .width('100%') before .constraintSize({ maxWidth: ... CHAT_READING_MAX_WIDTH_VP })
  // inside a full-width centering wrapper so ArkUI does not size inner Stack('100%') past 840vp and clip buttons on tablets.
  assert.match(
    index,
    /\.width\('100%'\)\s*\.constraintSize\(\{\s*maxWidth: this\.usesSplitView\(\) \? CHAT_READING_MAX_WIDTH_VP : '100%',\s*maxHeight: this\.compactHeightWindow \? 148 : '100%'\s*\}\)/
  );
  assert.ok(windowLayout.includes('AvoidAreaType.TYPE_SYSTEM'));
  assert.ok(windowLayout.includes('topAvoidEndPx'));

  const settingsPanel = await readFile(new URL('../entry/src/main/ets/components/SettingsPanel.ets', import.meta.url), 'utf8');
  assert.ok(settingsPanel.includes("this.sectionLabel('屏幕方向与横屏视图')"));
  assert.ok(settingsPanel.includes("this.orientationChoice('跟随系统旋转'"));
  assert.ok(settingsPanel.includes("this.orientationChoice('锁定横屏'"));
  assert.ok(settingsPanel.includes("this.orientationChoice('锁定竖屏'"));
  assert.ok(settingsPanel.includes('clipContent(ContentClipMode.SAFE_AREA)'));

  assert.ok(windowLayout.includes("AppStorage.setOrCreate('t3NavIndicatorBottomVp'"));
  assert.ok(index.includes("@StorageProp('t3NavIndicatorBottomVp')"));
  assert.ok(index.includes('resolveHomeBottomBarPaddingBottom('));
  assert.ok(index.includes('resolveHomeBottomBarContentInset('));

  for (const rel of [
    '../entry/src/main/ets/components/ThreadList.ets',
    '../entry/src/main/ets/components/PullRequestsPanel.ets',
    '../entry/src/main/ets/components/IssuesPanel.ets',
    '../entry/src/main/ets/components/WorkflowsPanel.ets',
    '../entry/src/main/ets/components/UsagePanel.ets'
  ]) {
    const src = await readFile(new URL(rel, import.meta.url), 'utf8');
    assert.ok(src.includes('clipContent(ContentClipMode.SAFE_AREA)'), `${rel} must clip scrollable content to SAFE_AREA`);
    assert.ok(src.includes('expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.BOTTOM])'), `${rel} must expand bottom safe area`);
  }
});

test('undo notice layout anchors cleanly above HomeBottomBar, inside split sidebar, and clear of chat composer', async () => {
  assert.deepEqual(
    layout.resolveUndoNoticeLayout({
      usesSplitView: false,
      splitSidebarVisible: false,
      splitSidebarMode: 'sessions',
      navRailWidthVp: 0,
      sidebarWidthVp: 0,
      showHomeBottomBar: true,
      page: 'sessions',
      composerAreaHeightVp: 0,
      navigationIndicatorBottomVp: 28
    }),
    {
      leftInsetVp: 16,
      rightInsetVp: 16,
      bottomInsetVp: 0,
      fixedWidthVp: 0,
      maxWidthVp: 0,
      alignStart: false
    }
  );

  assert.deepEqual(
    layout.resolveUndoNoticeLayout({
      usesSplitView: false,
      splitSidebarVisible: false,
      splitSidebarMode: 'sessions',
      navRailWidthVp: 0,
      sidebarWidthVp: 0,
      showHomeBottomBar: false,
      page: 'sessions',
      composerAreaHeightVp: 0,
      navigationIndicatorBottomVp: 28
    }),
    {
      leftInsetVp: 16,
      rightInsetVp: 16,
      bottomInsetVp: 12,
      fixedWidthVp: 0,
      maxWidthVp: 0,
      alignStart: false
    }
  );

  assert.equal(
    layout.resolveUndoNoticeLayout({
      usesSplitView: false,
      splitSidebarVisible: false,
      splitSidebarMode: 'sessions',
      navRailWidthVp: 0,
      sidebarWidthVp: 0,
      showHomeBottomBar: false,
      page: 'sessions',
      composerAreaHeightVp: 0,
      navigationIndicatorBottomVp: 0
    }).bottomInsetVp,
    16
  );

  assert.equal(
    layout.resolveUndoNoticeLayout({
      usesSplitView: false,
      splitSidebarVisible: false,
      splitSidebarMode: 'sessions',
      navRailWidthVp: 0,
      sidebarWidthVp: 0,
      showHomeBottomBar: false,
      page: 'chat',
      composerAreaHeightVp: 92,
      navigationIndicatorBottomVp: 28
    }).bottomInsetVp,
    104
  );

  assert.deepEqual(
    layout.resolveUndoNoticeLayout({
      usesSplitView: true,
      splitSidebarVisible: true,
      splitSidebarMode: 'sessions',
      navRailWidthVp: 68,
      sidebarWidthVp: 320,
      showHomeBottomBar: false,
      page: 'chat',
      composerAreaHeightVp: 92,
      navigationIndicatorBottomVp: 0
    }),
    {
      leftInsetVp: 80,
      rightInsetVp: 12,
      bottomInsetVp: 16,
      fixedWidthVp: 296,
      maxWidthVp: 296,
      alignStart: true
    }
  );

  assert.deepEqual(
    layout.resolveUndoNoticeLayout({
      usesSplitView: true,
      splitSidebarVisible: false,
      splitSidebarMode: 'sessions',
      navRailWidthVp: 68,
      sidebarWidthVp: 320,
      showHomeBottomBar: false,
      page: 'chat',
      composerAreaHeightVp: 92,
      navigationIndicatorBottomVp: 0
    }),
    {
      leftInsetVp: 84,
      rightInsetVp: 16,
      bottomInsetVp: 16,
      fixedWidthVp: 0,
      maxWidthVp: 380,
      alignStart: false
    }
  );

  const homeBottomBar = await readFile(new URL('../entry/src/main/ets/components/ui/HomeBottomBar.ets', import.meta.url), 'utf8');
  assert.ok(homeBottomBar.includes('export struct HomeBottomFadeMask'));
  const barSection = homeBottomBar.slice(homeBottomBar.indexOf('export struct HomeBottomBar'));
  assert.equal(barSection.includes('linearGradient('), false, 'HomeBottomBar must not inflate its own layout height with the fade mask');

  const undoBanner = await readFile(new URL('../entry/src/main/ets/components/ui/UndoNoticeBanner.ets', import.meta.url), 'utf8');
  assert.ok(undoBanner.includes("$r('app.media.ui_close')"));
  assert.ok(undoBanner.includes('padding({ left: this.leftInsetVp, right: this.rightInsetVp, bottom: this.bottomInsetVp })'));
  assert.equal(undoBanner.includes("Button('×')"), false);

  const index = await readFile(new URL('../entry/src/main/ets/pages/Index.ets', import.meta.url), 'utf8');
  assert.ok(index.includes('HomeBottomFadeMask({'));
  assert.ok(index.includes('UndoNoticeBanner({'));
  assert.ok(index.includes('resolveUndoNoticeLayout('));
});
