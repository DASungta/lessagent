import { monogramTone, projectIconColorKey, projectInitials, resolveLucideIconSlug } from '../../protocol/Monogram';
import { ProjectFaviconRef, ProjectIconView, projectFaviconTargetsSignature } from '../../protocol/Projects';
import { isEffectiveDarkMode } from '../../protocol/Settings';
import { Radius, Sizes } from '../../common/Theme';
import { projectFaviconStore, ProjectFaviconTargetInput } from '../../services/ProjectFaviconStore';
import { lucideIconStore } from '../../services/LucideIconStore';

/**
 * 项目图标 / Favicon / 双字母色块：默认 22×22、圆角 6。
 * 渲染优先级与上游 t3code 保持一致：
 * 1. 服务端显式配置的 projectIcon（lucide 92 个内置 + 1579 个动态全量 / emoji / monogram）；
 * 2. 项目 Favicon（自动发现或自定义 faviconPath，支持同仓库组兄弟项目回退与本地缓存）；
 * 3. 按项目 id 稳定哈希的 8 色首字母色块（未知 Lucide 图标保留所选 color）。
 */
@Component
export struct ProjectMonogram {
  @Prop projectId: string = '';
  @Prop name: string = '';
  @Prop @Watch('onIconSourceChanged') icon: ProjectIconView | undefined = undefined;
  @Prop boxSize: number = Sizes.monogram;
  @Prop @Watch('onIconSourceChanged') localId: string = '';
  @Prop @Watch('onIconSourceChanged') environmentId: string = '';
  @Prop @Watch('onIconSourceChanged') workspaceRoot: string = '';
  @Prop @Watch('onIconSourceChanged') faviconPath: string = '';
  @Prop @Watch('onIconSourceChanged') fallbackTargets: ProjectFaviconRef[] = [];
  @StorageProp('t3AppearanceMode') @Watch('onAppearanceChanged') appearanceMode: string = 'system';
  @StorageProp('t3SystemColorMode') @Watch('onAppearanceChanged') systemColorMode: number = -1;

  @State private resolvedFaviconUri: string = '';
  @State private resolvedDynamicLucideUri: string = '';
  @State private resolvedFallbackIcon: ProjectIconView | undefined = undefined;

  private activeFaviconTarget: ProjectFaviconTargetInput | undefined = undefined;
  private faviconUnsubs: (() => void)[] = [];
  private lucideUnsub: (() => void) | undefined = undefined;
  private lastSourceSig: string = '';
  private alive: boolean = false;

  aboutToAppear(): void {
    this.alive = true;
    this.syncResolvedIcon(true);
  }

  aboutToDisappear(): void {
    this.alive = false;
    this.clearSubscriptions();
  }

  private onIconSourceChanged(): void {
    if (!this.alive) return;
    this.syncResolvedIcon(false);
  }

  private onAppearanceChanged(): void {
    if (!this.alive) return;
    this.syncResolvedIcon(false);
  }

  private isDarkMode(): boolean {
    return isEffectiveDarkMode(this.appearanceMode || 'system', this.systemColorMode);
  }

  private clearSubscriptions(): void {
    for (let i = 0; i < this.faviconUnsubs.length; i += 1) {
      try { this.faviconUnsubs[i](); } catch (_) {}
    }
    this.faviconUnsubs = [];
    if (this.lucideUnsub !== undefined) {
      try { this.lucideUnsub(); } catch (_) {}
      this.lucideUnsub = undefined;
    }
  }

  private computeSourceSig(dark: boolean): string {
    const iconSig = this.icon !== undefined
      ? (this.icon.kind + ':' + this.icon.name + ':' + this.icon.color + ':' + this.icon.emoji + ':' + this.icon.text)
      : '';
    return iconSig + '\u001f' +
      this.localId + '\u001f' +
      this.environmentId + '\u001f' +
      this.workspaceRoot + '\u001f' +
      this.faviconPath + '\u001f' +
      projectFaviconTargetsSignature(this.fallbackTargets) + '\u001f' +
      (dark ? '1' : '0');
  }

  private resolveDynamicLucide(icon: ProjectIconView, dark: boolean): void {
    if (icon.kind !== 'lucide' || resolveLucideIconSlug(icon.name).length > 0) {
      if (this.resolvedDynamicLucideUri !== '') this.resolvedDynamicLucideUri = '';
      return;
    }
    const snap = lucideIconStore.peek(icon.name, icon.color, dark);
    if (snap.status === 'ready') {
      if (this.resolvedDynamicLucideUri !== snap.uri) this.resolvedDynamicLucideUri = snap.uri;
      return;
    }
    if (this.resolvedDynamicLucideUri !== '') this.resolvedDynamicLucideUri = '';
    if (snap.status === 'loading') {
      this.lucideUnsub = lucideIconStore.subscribe(icon.name, icon.color, dark, () => {
        if (this.alive) this.syncResolvedIcon(true);
      });
      lucideIconStore.request(icon.name, icon.color, dark);
    }
  }

  private buildCandidates(): ProjectFaviconRef[] {
    const candidates: ProjectFaviconRef[] = [];
    const seen = new Set<string>();
    const append = (item: ProjectFaviconRef): void => {
      const key = item.localId + '\u0000' + item.environmentId + '\u0000' + item.workspaceRoot + '\u0000' + (item.faviconPath || '');
      if (seen.has(key)) return;
      if (!item.workspaceRoot && item.projectIcon === undefined) return;
      seen.add(key);
      candidates.push(item);
    };
    if (this.workspaceRoot && this.environmentId) {
      append({
        localId: this.localId,
        environmentId: this.environmentId,
        workspaceRoot: this.workspaceRoot,
        faviconPath: this.faviconPath
      });
    }
    for (let i = 0; i < this.fallbackTargets.length; i += 1) {
      append(this.fallbackTargets[i]);
    }
    return candidates;
  }

  private syncResolvedIcon(force: boolean): void {
    const dark = this.isDarkMode();
    const sig = this.computeSourceSig(dark);
    if (!force && sig === this.lastSourceSig) return;
    this.lastSourceSig = sig;
    this.clearSubscriptions();

    if (this.icon !== undefined) {
      if (this.resolvedFaviconUri !== '') this.resolvedFaviconUri = '';
      if (this.resolvedFallbackIcon !== undefined) this.resolvedFallbackIcon = undefined;
      this.activeFaviconTarget = undefined;
      this.resolveDynamicLucide(this.icon, dark);
      return;
    }

    const candidates = this.buildCandidates();
    for (let i = 0; i < candidates.length; i += 1) {
      const candidate = candidates[i];
      if (candidate.projectIcon !== undefined) {
        if (this.resolvedFaviconUri !== '') this.resolvedFaviconUri = '';
        this.activeFaviconTarget = undefined;
        this.resolvedFallbackIcon = candidate.projectIcon;
        this.resolveDynamicLucide(candidate.projectIcon, dark);
        return;
      }
      if (!candidate.environmentId || !candidate.workspaceRoot) continue;
      const target: ProjectFaviconTargetInput = {
        localId: candidate.localId,
        environmentId: candidate.environmentId,
        workspaceRoot: candidate.workspaceRoot,
        faviconPath: candidate.faviconPath || ''
      };
      const snap = projectFaviconStore.peek(target, dark);
      const unsub = projectFaviconStore.subscribe(target, () => {
        if (this.alive) this.syncResolvedIcon(true);
      });
      this.faviconUnsubs.push(unsub);
      if (candidate.localId) {
        projectFaviconStore.request(target, false);
      }
      if (snap.status === 'ready' && snap.uri) {
        if (this.resolvedFallbackIcon !== undefined) this.resolvedFallbackIcon = undefined;
        if (this.resolvedDynamicLucideUri !== '') this.resolvedDynamicLucideUri = '';
        this.activeFaviconTarget = target;
        if (this.resolvedFaviconUri !== snap.uri) this.resolvedFaviconUri = snap.uri;
        return;
      }
      if (snap.status === 'loading') {
        // Wait for the primary/current candidate rather than flashing a later fallback.
        if (this.resolvedFaviconUri !== '') this.resolvedFaviconUri = '';
        if (this.resolvedFallbackIcon !== undefined) this.resolvedFallbackIcon = undefined;
        if (this.resolvedDynamicLucideUri !== '') this.resolvedDynamicLucideUri = '';
        this.activeFaviconTarget = undefined;
        return;
      }
      // status === 'missing' or 'error': continue to next fallback candidate.
    }

    if (this.resolvedFaviconUri !== '') this.resolvedFaviconUri = '';
    if (this.resolvedFallbackIcon !== undefined) this.resolvedFallbackIcon = undefined;
    if (this.resolvedDynamicLucideUri !== '') this.resolvedDynamicLucideUri = '';
    this.activeFaviconTarget = undefined;
  }

  private handleFaviconImageError(): void {
    const failedUri = this.resolvedFaviconUri;
    const target = this.activeFaviconTarget;
    this.resolvedFaviconUri = '';
    this.activeFaviconTarget = undefined;
    if (target !== undefined && failedUri) {
      projectFaviconStore.reportImageError(target, failedUri);
    }
  }

  private effectiveIcon(): ProjectIconView | undefined {
    return this.icon !== undefined ? this.icon : this.resolvedFallbackIcon;
  }

  private tone(): number {
    return monogramTone(this.projectId.length > 0 ? this.projectId : this.name);
  }

  private cornerRadius(): number {
    if (this.boxSize >= 32) return 8;
    if (this.boxSize >= 26) return 7;
    return Radius.badge;
  }

  private textColorOf(): ResourceColor {
    switch (this.tone()) {
      case 0: return $r('app.color.monogram_1_fg');
      case 1: return $r('app.color.monogram_2_fg');
      case 2: return $r('app.color.monogram_3_fg');
      case 3: return $r('app.color.monogram_4_fg');
      case 4: return $r('app.color.monogram_5_fg');
      case 5: return $r('app.color.monogram_6_fg');
      case 6: return $r('app.color.monogram_7_fg');
      default: return $r('app.color.monogram_8_fg');
    }
  }

  private fillColorOf(): ResourceColor {
    switch (this.tone()) {
      case 0: return $r('app.color.monogram_1_bg');
      case 1: return $r('app.color.monogram_2_bg');
      case 2: return $r('app.color.monogram_3_bg');
      case 3: return $r('app.color.monogram_4_bg');
      case 4: return $r('app.color.monogram_5_bg');
      case 5: return $r('app.color.monogram_6_bg');
      case 6: return $r('app.color.monogram_7_bg');
      default: return $r('app.color.monogram_8_bg');
    }
  }

  private iconFgColor(color: string): ResourceColor {
    switch (projectIconColorKey(color)) {
      case 'gray': return $r('app.color.proj_icon_gray_fg');
      case 'red': return $r('app.color.proj_icon_red_fg');
      case 'orange': return $r('app.color.proj_icon_orange_fg');
      case 'amber': return $r('app.color.proj_icon_amber_fg');
      case 'yellow': return $r('app.color.proj_icon_yellow_fg');
      case 'lime': return $r('app.color.proj_icon_lime_fg');
      case 'green': return $r('app.color.proj_icon_green_fg');
      case 'emerald': return $r('app.color.proj_icon_emerald_fg');
      case 'teal': return $r('app.color.proj_icon_teal_fg');
      case 'cyan': return $r('app.color.proj_icon_cyan_fg');
      case 'sky': return $r('app.color.proj_icon_sky_fg');
      case 'blue': return $r('app.color.proj_icon_blue_fg');
      case 'indigo': return $r('app.color.proj_icon_indigo_fg');
      case 'violet': return $r('app.color.proj_icon_violet_fg');
      case 'purple': return $r('app.color.proj_icon_purple_fg');
      case 'fuchsia': return $r('app.color.proj_icon_fuchsia_fg');
      case 'pink': return $r('app.color.proj_icon_pink_fg');
      case 'rose': return $r('app.color.proj_icon_rose_fg');
      default: return this.textColorOf();
    }
  }

  private iconBgColor(color: string): ResourceColor {
    switch (projectIconColorKey(color)) {
      case 'gray': return $r('app.color.proj_icon_gray_bg');
      case 'red': return $r('app.color.proj_icon_red_bg');
      case 'orange': return $r('app.color.proj_icon_orange_bg');
      case 'amber': return $r('app.color.proj_icon_amber_bg');
      case 'yellow': return $r('app.color.proj_icon_yellow_bg');
      case 'lime': return $r('app.color.proj_icon_lime_bg');
      case 'green': return $r('app.color.proj_icon_green_bg');
      case 'emerald': return $r('app.color.proj_icon_emerald_bg');
      case 'teal': return $r('app.color.proj_icon_teal_bg');
      case 'cyan': return $r('app.color.proj_icon_cyan_bg');
      case 'sky': return $r('app.color.proj_icon_sky_bg');
      case 'blue': return $r('app.color.proj_icon_blue_bg');
      case 'indigo': return $r('app.color.proj_icon_indigo_bg');
      case 'violet': return $r('app.color.proj_icon_violet_bg');
      case 'purple': return $r('app.color.proj_icon_purple_bg');
      case 'fuchsia': return $r('app.color.proj_icon_fuchsia_bg');
      case 'pink': return $r('app.color.proj_icon_pink_bg');
      case 'rose': return $r('app.color.proj_icon_rose_bg');
      default: return this.fillColorOf();
    }
  }

  private lucideMedia(slug: string): Resource {
    switch (slug) {
      case 'archive': return $r('app.media.proj_icon_archive');
      case 'bell': return $r('app.media.proj_icon_bell');
      case 'blocks': return $r('app.media.proj_icon_blocks');
      case 'book-open': return $r('app.media.proj_icon_book_open');
      case 'bookmark': return $r('app.media.proj_icon_bookmark');
      case 'bot': return $r('app.media.proj_icon_bot');
      case 'braces': return $r('app.media.proj_icon_braces');
      case 'brain': return $r('app.media.proj_icon_brain');
      case 'briefcase': return $r('app.media.proj_icon_briefcase');
      case 'bug': return $r('app.media.proj_icon_bug');
      case 'calendar': return $r('app.media.proj_icon_calendar');
      case 'camera': return $r('app.media.proj_icon_camera');
      case 'chart-line': return $r('app.media.proj_icon_chart_line');
      case 'chart-pie': return $r('app.media.proj_icon_chart_pie');
      case 'circle-alert': return $r('app.media.proj_icon_circle_alert');
      case 'circle-check': return $r('app.media.proj_icon_circle_check');
      case 'circle-dot': return $r('app.media.proj_icon_circle_dot');
      case 'clipboard-list': return $r('app.media.proj_icon_clipboard_list');
      case 'clock': return $r('app.media.proj_icon_clock');
      case 'cloud': return $r('app.media.proj_icon_cloud');
      case 'cloud-cog': return $r('app.media.proj_icon_cloud_cog');
      case 'code-2': return $r('app.media.proj_icon_code_2');
      case 'coffee': return $r('app.media.proj_icon_coffee');
      case 'cog': return $r('app.media.proj_icon_cog');
      case 'compass': return $r('app.media.proj_icon_compass');
      case 'cpu': return $r('app.media.proj_icon_cpu');
      case 'database': return $r('app.media.proj_icon_database');
      case 'eye': return $r('app.media.proj_icon_eye');
      case 'file': return $r('app.media.proj_icon_file');
      case 'file-code': return $r('app.media.proj_icon_file_code');
      case 'file-text': return $r('app.media.proj_icon_file_text');
      case 'files': return $r('app.media.proj_icon_files');
      case 'flag': return $r('app.media.proj_icon_flag');
      case 'flame': return $r('app.media.proj_icon_flame');
      case 'flask-conical': return $r('app.media.proj_icon_flask_conical');
      case 'folder': return $r('app.media.proj_icon_folder');
      case 'folder-code': return $r('app.media.proj_icon_folder_code');
      case 'folder-git-2': return $r('app.media.proj_icon_folder_git_2');
      case 'folder-open': return $r('app.media.proj_icon_folder_open');
      case 'gamepad-2': return $r('app.media.proj_icon_gamepad_2');
      case 'gift': return $r('app.media.proj_icon_gift');
      case 'git-branch': return $r('app.media.proj_icon_git_branch');
      case 'git-commit-horizontal': return $r('app.media.proj_icon_git_commit_horizontal');
      case 'git-merge': return $r('app.media.proj_icon_git_merge');
      case 'git-pull-request': return $r('app.media.proj_icon_git_pull_request');
      case 'globe-2': return $r('app.media.proj_icon_globe_2');
      case 'handshake': return $r('app.media.proj_icon_handshake');
      case 'heart': return $r('app.media.proj_icon_heart');
      case 'hourglass': return $r('app.media.proj_icon_hourglass');
      case 'house': return $r('app.media.proj_icon_house');
      case 'image': return $r('app.media.proj_icon_image');
      case 'inbox': return $r('app.media.proj_icon_inbox');
      case 'kanban': return $r('app.media.proj_icon_kanban');
      case 'key': return $r('app.media.proj_icon_key');
      case 'layers-3': return $r('app.media.proj_icon_layers_3');
      case 'leaf': return $r('app.media.proj_icon_leaf');
      case 'lightbulb': return $r('app.media.proj_icon_lightbulb');
      case 'list-todo': return $r('app.media.proj_icon_list_todo');
      case 'lock': return $r('app.media.proj_icon_lock');
      case 'mail': return $r('app.media.proj_icon_mail');
      case 'map': return $r('app.media.proj_icon_map');
      case 'megaphone': return $r('app.media.proj_icon_megaphone');
      case 'message-square': return $r('app.media.proj_icon_message_square');
      case 'monitor': return $r('app.media.proj_icon_monitor');
      case 'moon': return $r('app.media.proj_icon_moon');
      case 'music': return $r('app.media.proj_icon_music');
      case 'notebook-pen': return $r('app.media.proj_icon_notebook_pen');
      case 'package': return $r('app.media.proj_icon_package');
      case 'palette': return $r('app.media.proj_icon_palette');
      case 'paperclip': return $r('app.media.proj_icon_paperclip');
      case 'pen-tool': return $r('app.media.proj_icon_pen_tool');
      case 'pin': return $r('app.media.proj_icon_pin');
      case 'plane': return $r('app.media.proj_icon_plane');
      case 'presentation': return $r('app.media.proj_icon_presentation');
      case 'puzzle': return $r('app.media.proj_icon_puzzle');
      case 'rocket': return $r('app.media.proj_icon_rocket');
      case 'server': return $r('app.media.proj_icon_server');
      case 'shield-check': return $r('app.media.proj_icon_shield_check');
      case 'shopping-bag': return $r('app.media.proj_icon_shopping_bag');
      case 'smartphone': return $r('app.media.proj_icon_smartphone');
      case 'sparkles': return $r('app.media.proj_icon_sparkles');
      case 'star': return $r('app.media.proj_icon_star');
      case 'sun': return $r('app.media.proj_icon_sun');
      case 'target': return $r('app.media.proj_icon_target');
      case 'terminal': return $r('app.media.proj_icon_terminal');
      case 'timer': return $r('app.media.proj_icon_timer');
      case 'trophy': return $r('app.media.proj_icon_trophy');
      case 'users': return $r('app.media.proj_icon_users');
      case 'workflow': return $r('app.media.proj_icon_workflow');
      case 'wrench': return $r('app.media.proj_icon_wrench');
      case 'zap': return $r('app.media.proj_icon_zap');
      default: return $r('app.media.proj_icon_message_square_dashed');
    }
  }

  private lucideSlug(): string {
    const active = this.effectiveIcon();
    if (active === undefined || active.kind !== 'lucide') return '';
    return resolveLucideIconSlug(active.name);
  }

  private glyphSize(initials: string): string {
    // 两个拉丁字符用 size 的 45%，单个字符（含 CJK）用 55%。
    const ratio = Array.from(initials).length >= 2 ? 0.45 : 0.55;
    return Math.round(this.boxSize * ratio) + 'vp';
  }

  private innerIconSize(): number {
    return Math.max(12, Math.round(this.boxSize * 0.62));
  }

  private monogramLabel(): string {
    const active = this.effectiveIcon();
    if (active !== undefined && active.kind === 'monogram' && active.text.trim().length > 0) {
      return active.text.trim();
    }
    return projectInitials(this.name);
  }

  private useExplicitPalette(): boolean {
    const active = this.effectiveIcon();
    return active !== undefined && (active.kind === 'monogram' || active.kind === 'lucide') &&
      projectIconColorKey(active.color).length > 0;
  }

  build() {
    if (this.effectiveIcon() !== undefined && this.effectiveIcon()!.kind === 'lucide' && this.lucideSlug().length > 0) {
      Column() {
        Image(this.lucideMedia(this.lucideSlug()))
          .width(this.innerIconSize())
          .height(this.innerIconSize())
          .fillColor(this.iconFgColor(this.effectiveIcon()!.color))
          .accessibilityLevel('no')
      }
      .width(this.boxSize)
      .height(this.boxSize)
      .backgroundColor(this.iconBgColor(this.effectiveIcon()!.color))
      .borderRadius(this.cornerRadius())
      .justifyContent(FlexAlign.Center)
      .alignItems(HorizontalAlign.Center)
      .flexShrink(0)
      .accessibilityLevel('no')
    } else if (this.effectiveIcon() !== undefined && this.effectiveIcon()!.kind === 'lucide' && this.resolvedDynamicLucideUri.length > 0) {
      Column() {
        Image(this.resolvedDynamicLucideUri)
          .width(this.innerIconSize())
          .height(this.innerIconSize())
          .objectFit(ImageFit.Contain)
          .draggable(false)
          .accessibilityLevel('no')
          .onError(() => { this.resolvedDynamicLucideUri = ''; })
      }
      .width(this.boxSize)
      .height(this.boxSize)
      .backgroundColor(this.iconBgColor(this.effectiveIcon()!.color))
      .borderRadius(this.cornerRadius())
      .justifyContent(FlexAlign.Center)
      .alignItems(HorizontalAlign.Center)
      .flexShrink(0)
      .accessibilityLevel('no')
    } else if (this.effectiveIcon() !== undefined && this.effectiveIcon()!.kind === 'emoji' && this.effectiveIcon()!.emoji.trim().length > 0) {
      Column() {
        Text(this.effectiveIcon()!.emoji.trim())
          .fontSize(Math.max(11, Math.round(this.boxSize * 0.6)) + 'vp')
          .textAlign(TextAlign.Center)
          .maxLines(1)
          .accessibilityLevel('no')
      }
      .width(this.boxSize)
      .height(this.boxSize)
      .backgroundColor($r('app.color.proj_icon_gray_bg'))
      .borderRadius(this.cornerRadius())
      .justifyContent(FlexAlign.Center)
      .alignItems(HorizontalAlign.Center)
      .flexShrink(0)
      .accessibilityLevel('no')
    } else if (this.effectiveIcon() === undefined && this.resolvedFaviconUri.length > 0) {
      Image(this.resolvedFaviconUri)
        .width(this.boxSize)
        .height(this.boxSize)
        .objectFit(ImageFit.Contain)
        .borderRadius(this.cornerRadius())
        .draggable(false)
        .flexShrink(0)
        .accessibilityLevel('no')
        .onError(() => { this.handleFaviconImageError(); })
    } else {
      Text(this.monogramLabel())
        .width(this.boxSize)
        .height(this.boxSize)
        .fontSize(this.glyphSize(this.monogramLabel()))
        .fontWeight(700)
        .fontFamily('monospace')
        .fontColor(this.useExplicitPalette()
          ? this.iconFgColor(this.effectiveIcon()!.color) : this.textColorOf())
        .backgroundColor(this.useExplicitPalette()
          ? this.iconBgColor(this.effectiveIcon()!.color) : this.fillColorOf())
        .borderRadius(this.cornerRadius())
        .textAlign(TextAlign.Center)
        .maxLines(1)
        .flexShrink(0)
        .accessibilityLevel('no')
    }
  }
}
