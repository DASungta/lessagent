import { FontSize, LineHeight, Opacity, Radius, Sizes, Space, Weight } from '../common/Theme';
import { HandoffRequestView } from '../protocol/ThreadItems';
import {
  ThreadHandoffOptionView,
  ThreadHandoffProjectChoice,
  isSelectableHandoffOption,
  selectHandoffTargetOption
} from '../protocol/ThreadHandoff';
import { AppButton } from './ui/AppButton';
import { BadgeTone, StatusBadge } from './ui/StatusBadge';

@Component
export struct HandoffRequestCard {
  @Prop item: HandoffRequestView;
  @Prop @Watch('onScopeKeyChanged') scopeKey: string = '';
  @Prop canOperate: boolean = true;
  @Prop @Watch('onOptionsChanged') options: ThreadHandoffOptionView[] = [];
  onLoadOptions: (() => Promise<ThreadHandoffOptionView[]>) | undefined = undefined;
  onApprove: (turnItemId: string, environmentId: string, projectId: string) => Promise<void> =
    async () => {};
  onDecline: (turnItemId: string) => Promise<void> = async () => {};

  @State busy: boolean = false;
  @State loadingOptions: boolean = false;
  @State optionsLoaded: boolean = false;
  @State loadedOptions: ThreadHandoffOptionView[] = [];
  @State selectedEnvironmentId: string = '';
  @State selectedProjectId: string = '';
  @State localError: string = '';
  private alive: boolean = false;
  private optionsLoadGen: number = 0;

  aboutToAppear(): void {
    this.alive = true;
    this.selectedProjectId = this.item.projectId.trim();
    this.optionsLoaded = this.options.length > 0;
    this.syncDefaultTargetSelection();
    if (this.item.status === 'pending' && this.options.length === 0 && this.onLoadOptions !== undefined) {
      void this.loadOptionsIfNeeded();
    }
  }

  aboutToDisappear(): void {
    this.alive = false;
    this.optionsLoadGen += 1;
  }

  private onScopeKeyChanged(): void {
    this.optionsLoadGen += 1;
    this.busy = false;
    this.loadingOptions = false;
    this.loadedOptions = [];
    this.optionsLoaded = this.options.length > 0;
    this.selectedEnvironmentId = '';
    this.selectedProjectId = this.item.projectId.trim();
    this.localError = '';
    this.syncDefaultTargetSelection();
    if (this.item.status === 'pending' && this.options.length === 0 && this.onLoadOptions !== undefined) {
      void this.loadOptionsIfNeeded();
    }
  }

  private onOptionsChanged(): void {
    if (this.options.length > 0) {
      this.optionsLoaded = true;
    }
    if (!this.selectedProjectId && this.item.projectId.trim()) {
      this.selectedProjectId = this.item.projectId.trim();
    }
    this.syncDefaultTargetSelection();
  }

  private suggestedEnvironmentId(): string {
    return (this.item.targetEnvironmentId || this.item.environmentId).trim();
  }

  private activeOptions(): ThreadHandoffOptionView[] {
    return this.options.length > 0 ? this.options : this.loadedOptions;
  }

  private selectableOptions(): ThreadHandoffOptionView[] {
    return this.activeOptions().filter((opt: ThreadHandoffOptionView) => isSelectableHandoffOption(opt));
  }

  private syncDefaultTargetSelection(): void {
    if (this.selectedEnvironmentId.trim().length > 0) {
      const stillValid = selectHandoffTargetOption(this.activeOptions(), this.selectedEnvironmentId, '');
      if (this.activeOptions().length > 0 && stillValid === undefined) {
        this.selectedEnvironmentId = '';
        this.selectedProjectId = '';
      }
      return;
    }
    if (this.suggestedEnvironmentId().length === 0) {
      const selectable = this.selectableOptions();
      if (selectable.length === 1) {
        this.selectedEnvironmentId = selectable[0].environmentId;
      }
    }
  }

  private matchedOption(): ThreadHandoffOptionView | undefined {
    const list = this.activeOptions();
    if (list.length === 0) return undefined;
    const exact = selectHandoffTargetOption(list, this.selectedEnvironmentId, this.suggestedEnvironmentId());
    if (exact !== undefined) return exact;
    if (this.selectedEnvironmentId.trim().length === 0 && this.suggestedEnvironmentId().length === 0) {
      const selectable = this.selectableOptions();
      if (selectable.length === 1) return selectable[0];
    }
    return undefined;
  }

  private rawMatchedOption(): ThreadHandoffOptionView | undefined {
    const wanted = this.selectedEnvironmentId.trim() || this.suggestedEnvironmentId();
    if (!wanted) return undefined;
    const list = this.activeOptions();
    for (let i = 0; i < list.length; i += 1) {
      if (list[i].environmentId === wanted) return list[i];
    }
    return undefined;
  }

  private targetEnvironmentId(): string {
    const list = this.activeOptions();
    if (list.length > 0 || this.optionsLoaded) {
      const matched = this.matchedOption();
      return matched !== undefined ? matched.environmentId : '';
    }
    if (this.onLoadOptions !== undefined) {
      return '';
    }
    return this.selectedEnvironmentId.trim() || this.suggestedEnvironmentId();
  }

  private targetLabel(): string {
    const opt = this.matchedOption() || this.rawMatchedOption();
    if (opt !== undefined) {
      return opt.label || opt.environmentId;
    }
    const suggested = this.suggestedEnvironmentId();
    if (suggested.length > 0) {
      return this.item.targetLabel || this.item.label || suggested;
    }
    return '请选择目标环境';
  }

  private shouldShowEnvironmentPicker(): boolean {
    const list = this.activeOptions();
    if (list.length === 0) return false;
    return (
      this.suggestedEnvironmentId().length === 0 ||
      this.matchedOption() === undefined ||
      this.selectableOptions().length > 1
    );
  }

  private projectChoices(): ThreadHandoffProjectChoice[] {
    const opt = this.matchedOption();
    return opt !== undefined ? opt.projectChoices : [];
  }

  private isProjectSelectionRequired(): boolean {
    const opt = this.matchedOption();
    return opt !== undefined && opt.projectSelectionRequired;
  }

  private optionReason(): string {
    const opt = this.rawMatchedOption();
    return opt !== undefined ? opt.reason : '';
  }

  private effectiveProjectId(): string {
    const selected = this.selectedProjectId.trim();
    if (selected.length > 0) return selected;
    const opt = this.matchedOption();
    const targetEnvId = this.targetEnvironmentId();
    if (targetEnvId.length > 0 && targetEnvId === this.suggestedEnvironmentId()) {
      const itemProjectId = this.item.projectId.trim();
      if (itemProjectId.length > 0) return itemProjectId;
    }
    if (!this.isProjectSelectionRequired()) {
      if (opt !== undefined && opt.projectId.trim().length > 0) {
        return opt.projectId.trim();
      }
    }
    return '';
  }

  private isFailed(): boolean {
    return this.item.failed || this.item.status === 'failed' || this.item.failure.trim().length > 0;
  }

  private statusBadgeText(): string {
    if (this.isFailed()) return '迁移失败';
    if (this.item.status === 'pending') return '待确认';
    if (this.item.status === 'accepted') return '已同意';
    if (this.item.status === 'declined') return '已拒绝';
    if (this.item.status === 'cancelled') return '已取消';
    return this.item.status || '会话迁移';
  }

  private statusBadgeTone(): BadgeTone {
    if (this.isFailed()) return 'danger';
    if (this.item.status === 'pending') return 'warning';
    if (this.item.status === 'accepted') return 'success';
    if (this.item.status === 'declined' || this.item.status === 'cancelled') return 'neutral';
    return 'info';
  }

  private canApproveNow(): boolean {
    if (this.busy || !this.canOperate || this.item.status !== 'pending') return false;
    if (this.loadingOptions) return false;
    const list = this.activeOptions();
    if (list.length > 0 || this.optionsLoaded) {
      const opt = this.matchedOption();
      if (opt === undefined) return false;
    } else if (this.onLoadOptions !== undefined) {
      return false;
    }
    if (!this.targetEnvironmentId()) return false;
    if (this.isProjectSelectionRequired() && !this.effectiveProjectId()) return false;
    return true;
  }

  private async loadOptionsIfNeeded(): Promise<void> {
    const loader = this.onLoadOptions;
    if (this.loadingOptions || loader === undefined) return;
    const loadGen = ++this.optionsLoadGen;
    const capturedScope = this.scopeKey;
    this.loadingOptions = true;
    try {
      const fetched = await loader();
      if (this.alive && loadGen === this.optionsLoadGen && this.scopeKey === capturedScope) {
        this.loadedOptions = Array.isArray(fetched) ? fetched : [];
        this.optionsLoaded = true;
        this.syncDefaultTargetSelection();
      }
    } catch (reason) {
      if (this.alive && loadGen === this.optionsLoadGen && this.scopeKey === capturedScope) {
        this.optionsLoaded = true;
        this.localError = reason instanceof Error && reason.message ? reason.message : '加载目标环境列表失败';
      }
    } finally {
      if (this.alive && loadGen === this.optionsLoadGen && this.scopeKey === capturedScope) {
        this.loadingOptions = false;
      }
    }
  }

  private async handleApprove(): Promise<void> {
    if (!this.canApproveNow()) {
      if (this.loadingOptions) {
        this.localError = '正在加载目标环境列表，请稍候再试';
      } else if (!this.targetEnvironmentId()) {
        this.localError = '请先选择有效的目标环境后再同意迁移';
      } else if (this.isProjectSelectionRequired() && !this.effectiveProjectId()) {
        this.localError = '请先选择目标项目后再同意迁移';
      }
      return;
    }
    const envId = this.targetEnvironmentId();
    const projectId = this.effectiveProjectId();
    const capturedScope = this.scopeKey;
    const turnItemId = this.item.id;
    this.busy = true;
    this.localError = '';
    try {
      await this.onApprove(turnItemId, envId, projectId);
    } catch (reason) {
      if (this.alive && this.scopeKey === capturedScope) {
        this.localError = reason instanceof Error && reason.message ? reason.message : '同意迁移失败，请稍后重试';
      }
    } finally {
      if (this.alive && this.scopeKey === capturedScope) {
        this.busy = false;
      }
    }
  }

  private async handleDecline(): Promise<void> {
    if (this.busy || !this.canOperate || this.item.status !== 'pending') return;
    const capturedScope = this.scopeKey;
    const turnItemId = this.item.id;
    this.busy = true;
    this.localError = '';
    try {
      await this.onDecline(turnItemId);
    } catch (reason) {
      if (this.alive && this.scopeKey === capturedScope) {
        this.localError = reason instanceof Error && reason.message ? reason.message : '拒绝迁移失败，请稍后重试';
      }
    } finally {
      if (this.alive && this.scopeKey === capturedScope) {
        this.busy = false;
      }
    }
  }

  build() {
    Column({ space: Space.xs }) {
      Row({ space: Space.xs }) {
        Text('会话迁移请求')
          .fontSize(FontSize.body)
          .lineHeight(LineHeight.body)
          .fontWeight(Weight.semibold)
          .fontColor($r('app.color.ink'))
          .layoutWeight(1)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
        StatusBadge({ text: this.statusBadgeText(), tone: this.statusBadgeTone() })
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      Text('目标环境：' + this.targetLabel())
        .fontSize(FontSize.callout)
        .lineHeight(LineHeight.callout)
        .fontColor($r('app.color.muted'))
        .width('100%')
        .maxLines(2)
        .textOverflow({ overflow: TextOverflow.Ellipsis })

      if (this.optionReason().length > 0) {
        Text(this.optionReason())
          .fontSize(FontSize.caption)
          .lineHeight(LineHeight.caption)
          .fontColor($r('app.color.muted'))
          .width('100%')
      }

      if (this.item.continuationPrompt.trim().length > 0) {
        Column({ space: Space.xxs }) {
          Text('继续提示预览')
            .fontSize(FontSize.badge)
            .lineHeight(LineHeight.badge)
            .fontWeight(Weight.medium)
            .fontColor($r('app.color.muted'))
          Text(this.item.continuationPrompt)
            .fontSize(FontSize.callout)
            .lineHeight(LineHeight.callout)
            .fontColor($r('app.color.ink'))
            .width('100%')
            .maxLines(4)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        .width('100%')
        .padding(Space.sm)
        .alignItems(HorizontalAlign.Start)
        .backgroundColor($r('app.color.control'))
        .borderRadius(Radius.tool)
      }

      if (this.isFailed() && this.item.failure.trim().length > 0) {
        Column({ space: Space.xxs }) {
          Text('失败原因：' + this.item.failure)
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontColor($r('app.color.danger'))
            .width('100%')
        }
        .width('100%')
        .padding(Space.sm)
        .alignItems(HorizontalAlign.Start)
        .backgroundColor($r('app.color.danger_bg'))
        .borderRadius(Radius.tool)
        .border({ width: Sizes.hairline, color: $r('app.color.danger_border') })
      }

      if (this.item.status === 'pending') {
        if (this.loadingOptions) {
          Text('正在加载目标环境与可选项目…')
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontColor($r('app.color.muted'))
            .width('100%')
        } else if (this.optionsLoaded && this.selectableOptions().length === 0) {
          Text('当前没有可用的迁移目标环境')
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontColor($r('app.color.muted'))
            .width('100%')
        }

        if (this.shouldShowEnvironmentPicker()) {
          Column({ space: Space.xxs }) {
            Text('选择目标环境')
              .fontSize(FontSize.caption)
              .lineHeight(LineHeight.caption)
              .fontWeight(Weight.medium)
              .fontColor($r('app.color.muted'))
              .width('100%')

            ForEach(
              this.activeOptions(),
              (opt: ThreadHandoffOptionView) => {
                Button({ type: ButtonType.Normal, stateEffect: true }) {
                  Row({ space: Space.xs }) {
                    Column({ space: 2 }) {
                      Text(opt.label || opt.environmentId)
                        .fontSize(FontSize.callout)
                        .lineHeight(LineHeight.callout)
                        .fontWeight(
                          this.targetEnvironmentId() === opt.environmentId ? Weight.semibold : Weight.medium
                        )
                        .fontColor(
                          this.targetEnvironmentId() === opt.environmentId
                            ? $r('app.color.primary_text')
                            : $r('app.color.ink')
                        )
                        .maxLines(1)
                        .textOverflow({ overflow: TextOverflow.Ellipsis })
                      if (opt.reason.trim().length > 0) {
                        Text(opt.reason)
                          .fontSize(FontSize.badge)
                          .lineHeight(LineHeight.badge)
                          .fontColor($r('app.color.muted'))
                          .maxLines(2)
                          .textOverflow({ overflow: TextOverflow.Ellipsis })
                      }
                    }
                    .layoutWeight(1)
                    .alignItems(HorizontalAlign.Start)

                    if (this.targetEnvironmentId() === opt.environmentId) {
                      Text('已选')
                        .fontSize(FontSize.badge)
                        .lineHeight(LineHeight.badge)
                        .fontWeight(Weight.medium)
                        .fontColor($r('app.color.primary_text'))
                    } else if (!isSelectableHandoffOption(opt)) {
                      Text('不可用')
                        .fontSize(FontSize.badge)
                        .lineHeight(LineHeight.badge)
                        .fontColor($r('app.color.muted'))
                    }
                  }
                  .width('100%')
                  .alignItems(VerticalAlign.Center)
                }
                .width('100%')
                .padding({ left: Space.sm, right: Space.sm, top: Space.xs, bottom: Space.xs })
                .backgroundColor(
                  this.targetEnvironmentId() === opt.environmentId
                    ? $r('app.color.info_bg')
                    : $r('app.color.control')
                )
                .borderRadius(Radius.tool)
                .enabled(!this.busy && this.canOperate && isSelectableHandoffOption(opt))
                .opacity(this.busy || !this.canOperate || !isSelectableHandoffOption(opt) ? Opacity.disabled : 1)
                .onClick(() => {
                  if (!this.busy && this.canOperate && isSelectableHandoffOption(opt)) {
                    if (this.selectedEnvironmentId !== opt.environmentId) {
                      this.selectedEnvironmentId = opt.environmentId;
                      this.selectedProjectId = opt.environmentId === this.suggestedEnvironmentId()
                        ? this.item.projectId.trim()
                        : '';
                    }
                    this.localError = '';
                  }
                })
              },
              (opt: ThreadHandoffOptionView) => opt.environmentId
            )
          }
          .width('100%')
          .alignItems(HorizontalAlign.Start)
        }

        if (this.projectChoices().length > 0) {
          Column({ space: Space.xxs }) {
            Text(this.isProjectSelectionRequired() ? '选择目标项目（必选）' : '选择目标项目')
              .fontSize(FontSize.caption)
              .lineHeight(LineHeight.caption)
              .fontWeight(Weight.medium)
              .fontColor($r('app.color.muted'))
              .width('100%')

            ForEach(
              this.projectChoices(),
              (choice: ThreadHandoffProjectChoice) => {
                Button({ type: ButtonType.Normal, stateEffect: true }) {
                  Row({ space: Space.xs }) {
                    Column({ space: 2 }) {
                      Text(choice.label || choice.projectId)
                        .fontSize(FontSize.callout)
                        .lineHeight(LineHeight.callout)
                        .fontWeight(
                          this.effectiveProjectId() === choice.projectId ? Weight.semibold : Weight.medium
                        )
                        .fontColor(
                          this.effectiveProjectId() === choice.projectId
                            ? $r('app.color.primary_text')
                            : $r('app.color.ink')
                        )
                        .maxLines(1)
                        .textOverflow({ overflow: TextOverflow.Ellipsis })
                      if (choice.cwd.length > 0) {
                        Text(choice.cwd)
                          .fontSize(FontSize.badge)
                          .lineHeight(LineHeight.badge)
                          .fontColor($r('app.color.muted'))
                          .maxLines(1)
                          .textOverflow({ overflow: TextOverflow.Ellipsis })
                      }
                    }
                    .layoutWeight(1)
                    .alignItems(HorizontalAlign.Start)

                    if (this.effectiveProjectId() === choice.projectId) {
                      Text('已选')
                        .fontSize(FontSize.badge)
                        .lineHeight(LineHeight.badge)
                        .fontWeight(Weight.medium)
                        .fontColor($r('app.color.primary_text'))
                    }
                  }
                  .width('100%')
                  .alignItems(VerticalAlign.Center)
                }
                .width('100%')
                .padding({ left: Space.sm, right: Space.sm, top: Space.xs, bottom: Space.xs })
                .backgroundColor(
                  this.effectiveProjectId() === choice.projectId
                    ? $r('app.color.info_bg')
                    : $r('app.color.control')
                )
                .borderRadius(Radius.tool)
                .enabled(!this.busy && this.canOperate)
                .opacity(this.busy || !this.canOperate ? Opacity.disabled : 1)
                .onClick(() => {
                  if (!this.busy && this.canOperate) {
                    this.selectedProjectId = choice.projectId;
                    this.localError = '';
                  }
                })
              },
              (choice: ThreadHandoffProjectChoice) => choice.projectId
            )
          }
          .width('100%')
          .alignItems(HorizontalAlign.Start)
        }

        if (this.localError.length > 0) {
          Text(this.localError)
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontColor($r('app.color.danger'))
            .width('100%')
        }

        Row({ space: Space.xs }) {
          Column() {
            AppButton({
              label: '拒绝',
              kind: 'secondary',
              compact: true,
              fill: true,
              disabled: this.busy || !this.canOperate,
              onTap: () => {
                void this.handleDecline();
              }
            })
          }.layoutWeight(1)

          Column() {
            AppButton({
              label: this.busy ? '处理中…' : '同意迁移',
              kind: 'confirm',
              compact: true,
              fill: true,
              loading: this.busy,
              disabled: !this.canApproveNow(),
              onTap: () => {
                void this.handleApprove();
              }
            })
          }.layoutWeight(1)
        }
        .width('100%')
        .padding({ top: Space.xxs })
      }
    }
    .width('100%')
    .padding(Space.md)
    .alignItems(HorizontalAlign.Start)
    .backgroundColor($r('app.color.card'))
    .borderRadius(Radius.card)
    .border({ width: Sizes.hairline, color: $r('app.color.border') })
  }
}

@Component
export struct WorkspaceRecoveryBanner {
  @Prop missingPath: string = '';
  @Prop projectChoices: ThreadHandoffProjectChoice[] = [];
  @Prop originLabel: string = '';
  @Prop canAdopt: boolean = false;
  @Prop canOperate: boolean = true;
  onMoveToProject: (projectId: string) => Promise<void> = async () => {};
  onMoveToScratch: () => Promise<void> = async () => {};
  onMoveToDirectory: (path: string) => Promise<void> = async () => {};
  onAdopt: () => Promise<void> = async () => {};

  @State busy: boolean = false;
  @State selectedProjectId: string = '';
  @State showDirectoryInput: boolean = false;
  @State directoryInput: string = '';
  @State localError: string = '';
  private alive: boolean = false;

  aboutToAppear(): void {
    this.alive = true;
  }

  aboutToDisappear(): void {
    this.alive = false;
  }

  private hasMissingWorkspace(): boolean {
    return this.missingPath.trim().length > 0;
  }

  private adoptDescription(): string {
    const origin = this.originLabel.trim();
    if (origin.length > 0) {
      return '此会话通过受限链接从 ' + origin + ' 迁移而来，转为当前环境的常规会话后可解除链接限制。';
    }
    return '此会话通过受限链接迁移而来，转为当前环境的常规会话后可解除链接限制。';
  }

  private async handleMoveToProject(projectId: string): Promise<void> {
    if (this.busy || !this.canOperate) return;
    const cleanId = projectId.trim();
    if (!cleanId) {
      this.localError = '请先选择有效的目标项目';
      return;
    }
    this.busy = true;
    this.localError = '';
    try {
      await this.onMoveToProject(cleanId);
    } catch (reason) {
      if (this.alive) {
        this.localError = reason instanceof Error && reason.message ? reason.message : '迁移到项目失败，请稍后重试';
      }
    } finally {
      if (this.alive) {
        this.busy = false;
      }
    }
  }

  private async handleMoveToScratch(): Promise<void> {
    if (this.busy || !this.canOperate) return;
    this.busy = true;
    this.localError = '';
    try {
      await this.onMoveToScratch();
    } catch (reason) {
      if (this.alive) {
        this.localError = reason instanceof Error && reason.message ? reason.message : '迁移到临时工作区失败，请稍后重试';
      }
    } finally {
      if (this.alive) {
        this.busy = false;
      }
    }
  }

  private async handleMoveToDirectory(): Promise<void> {
    if (this.busy || !this.canOperate) return;
    const targetPath = this.directoryInput.trim();
    if (!targetPath) {
      this.localError = '请输入有效的目录路径';
      return;
    }
    this.busy = true;
    this.localError = '';
    try {
      await this.onMoveToDirectory(targetPath);
      if (this.alive) {
        this.directoryInput = '';
        this.showDirectoryInput = false;
      }
    } catch (reason) {
      if (this.alive) {
        this.localError = reason instanceof Error && reason.message ? reason.message : '迁移到指定目录失败，请稍后重试';
      }
    } finally {
      if (this.alive) {
        this.busy = false;
      }
    }
  }

  private async handleAdopt(): Promise<void> {
    if (this.busy || !this.canOperate || !this.canAdopt) return;
    this.busy = true;
    this.localError = '';
    try {
      await this.onAdopt();
    } catch (reason) {
      if (this.alive) {
        this.localError = reason instanceof Error && reason.message ? reason.message : '转为常规会话失败，请稍后重试';
      }
    } finally {
      if (this.alive) {
        this.busy = false;
      }
    }
  }

  build() {
    if (this.hasMissingWorkspace() || this.canAdopt) {
      Column({ space: Space.xs }) {
        if (this.hasMissingWorkspace()) {
          Column({ space: Space.xs }) {
            Row({ space: Space.xs }) {
              StatusBadge({ text: '工作区不可用', tone: 'warning' })
              Text('原工作区目录已不存在')
                .fontSize(FontSize.body)
                .lineHeight(LineHeight.body)
                .fontWeight(Weight.semibold)
                .fontColor($r('app.color.ink'))
                .layoutWeight(1)
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
            }
            .width('100%')
            .alignItems(VerticalAlign.Center)

            Text('可将此会话迁移至其他工作区继续，全部对话历史将完整保留：')
              .fontSize(FontSize.callout)
              .lineHeight(LineHeight.callout)
              .fontColor($r('app.color.muted'))
              .width('100%')

            Text(this.missingPath.trim())
              .fontSize(FontSize.mono)
              .lineHeight(LineHeight.mono)
              .fontColor($r('app.color.ink'))
              .width('100%')
              .padding(Space.xs)
              .backgroundColor($r('app.color.control'))
              .borderRadius(Radius.tool)
              .maxLines(3)
              .textOverflow({ overflow: TextOverflow.Ellipsis })

            if (this.projectChoices.length > 0) {
              Column({ space: Space.xxs }) {
                Text('迁移到已有项目')
                  .fontSize(FontSize.caption)
                  .lineHeight(LineHeight.caption)
                  .fontWeight(Weight.medium)
                  .fontColor($r('app.color.muted'))
                  .width('100%')

                ForEach(
                  this.projectChoices,
                  (choice: ThreadHandoffProjectChoice) => {
                    Button({ type: ButtonType.Normal, stateEffect: true }) {
                      Row({ space: Space.xs }) {
                        Column({ space: 2 }) {
                          Text(choice.label || choice.projectId)
                            .fontSize(FontSize.callout)
                            .lineHeight(LineHeight.callout)
                            .fontWeight(
                              this.selectedProjectId === choice.projectId ? Weight.semibold : Weight.medium
                            )
                            .fontColor(
                              this.selectedProjectId === choice.projectId
                                ? $r('app.color.primary_text')
                                : $r('app.color.ink')
                            )
                            .maxLines(1)
                            .textOverflow({ overflow: TextOverflow.Ellipsis })
                          if (choice.cwd.length > 0) {
                            Text(choice.cwd)
                              .fontSize(FontSize.badge)
                              .lineHeight(LineHeight.badge)
                              .fontColor($r('app.color.muted'))
                              .maxLines(1)
                              .textOverflow({ overflow: TextOverflow.Ellipsis })
                          }
                        }
                        .layoutWeight(1)
                        .alignItems(HorizontalAlign.Start)

                        if (this.selectedProjectId === choice.projectId) {
                          Text('已选')
                            .fontSize(FontSize.badge)
                            .lineHeight(LineHeight.badge)
                            .fontWeight(Weight.medium)
                            .fontColor($r('app.color.primary_text'))
                        }
                      }
                      .width('100%')
                      .alignItems(VerticalAlign.Center)
                    }
                    .width('100%')
                    .padding({ left: Space.sm, right: Space.sm, top: Space.xs, bottom: Space.xs })
                    .backgroundColor(
                      this.selectedProjectId === choice.projectId
                        ? $r('app.color.info_bg')
                        : $r('app.color.control')
                    )
                    .borderRadius(Radius.tool)
                    .enabled(!this.busy && this.canOperate)
                    .opacity(this.busy || !this.canOperate ? Opacity.disabled : 1)
                    .onClick(() => {
                      if (!this.busy && this.canOperate) {
                        this.selectedProjectId = choice.projectId;
                        this.localError = '';
                      }
                    })
                  },
                  (choice: ThreadHandoffProjectChoice) => choice.projectId
                )

                AppButton({
                  label: this.busy ? '迁移中…' : '移至所选项目',
                  kind: 'primary',
                  compact: true,
                  fill: true,
                  loading: this.busy,
                  disabled: this.busy || !this.canOperate || !this.selectedProjectId.trim(),
                  onTap: () => {
                    void this.handleMoveToProject(this.selectedProjectId);
                  }
                })
              }
              .width('100%')
              .alignItems(HorizontalAlign.Start)
            }

            Row({ space: Space.xs }) {
              Column() {
                AppButton({
                  label: '移至临时工作区',
                  kind: 'secondary',
                  compact: true,
                  fill: true,
                  disabled: this.busy || !this.canOperate,
                  onTap: () => {
                    void this.handleMoveToScratch();
                  }
                })
              }.layoutWeight(1)

              Column() {
                AppButton({
                  label: this.showDirectoryInput ? '收起目录输入' : '指定目录',
                  kind: 'secondary',
                  compact: true,
                  fill: true,
                  disabled: this.busy || !this.canOperate,
                  onTap: () => {
                    this.showDirectoryInput = !this.showDirectoryInput;
                    this.localError = '';
                  }
                })
              }.layoutWeight(1)
            }
            .width('100%')

            if (this.showDirectoryInput) {
              Row({ space: Space.xs }) {
                TextInput({ text: this.directoryInput, placeholder: '/path/to/workspace' })
                  .layoutWeight(1)
                  .height(Sizes.buttonHeightCompact)
                  .fontSize(FontSize.callout)
                  .fontColor($r('app.color.ink'))
                  .placeholderColor($r('app.color.placeholder'))
                  .backgroundColor($r('app.color.input_bg'))
                  .borderRadius(Radius.button)
                  .border({ width: Sizes.hairline, color: $r('app.color.input_border') })
                  .padding({ left: Space.sm, right: Space.sm })
                  .enabled(!this.busy && this.canOperate)
                  .accessibilityText('目标工作区目录路径')
                  .onChange((value: string) => {
                    this.directoryInput = value;
                    if (this.localError.length > 0) {
                      this.localError = '';
                    }
                  })
                AppButton({
                  label: '确认',
                  kind: 'primary',
                  compact: true,
                  disabled: this.busy || !this.canOperate || !this.directoryInput.trim(),
                  onTap: () => {
                    void this.handleMoveToDirectory();
                  }
                })
              }
              .width('100%')
              .alignItems(VerticalAlign.Center)
            }
          }
          .width('100%')
          .padding(Space.md)
          .alignItems(HorizontalAlign.Start)
          .backgroundColor($r('app.color.card'))
          .borderRadius(Radius.card)
          .border({ width: Sizes.hairline, color: $r('app.color.warning_border') })
        }

        if (this.canAdopt) {
          Column({ space: Space.xs }) {
            Row({ space: Space.xs }) {
              StatusBadge({ text: '受限链接', tone: 'info' })
              Text('转为当前环境的常规会话')
                .fontSize(FontSize.body)
                .lineHeight(LineHeight.body)
                .fontWeight(Weight.semibold)
                .fontColor($r('app.color.ink'))
                .layoutWeight(1)
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
            }
            .width('100%')
            .alignItems(VerticalAlign.Center)

            Text(this.adoptDescription())
              .fontSize(FontSize.callout)
              .lineHeight(LineHeight.callout)
              .fontColor($r('app.color.muted'))
              .width('100%')

            AppButton({
              label: this.busy ? '处理中…' : '转为常规会话',
              kind: 'primary',
              compact: true,
              fill: true,
              loading: this.busy,
              disabled: this.busy || !this.canOperate,
              onTap: () => {
                void this.handleAdopt();
              }
            })
          }
          .width('100%')
          .padding(Space.md)
          .alignItems(HorizontalAlign.Start)
          .backgroundColor($r('app.color.card'))
          .borderRadius(Radius.card)
          .border({ width: Sizes.hairline, color: $r('app.color.border') })
        }

        if (this.localError.length > 0) {
          Text(this.localError)
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontColor($r('app.color.danger'))
            .width('100%')
            .padding({ left: Space.xxs, right: Space.xxs })
        }
      }
      .width('100%')
      .alignItems(HorizontalAlign.Start)
    }
  }
}
