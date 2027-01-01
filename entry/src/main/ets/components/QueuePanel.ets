import { FontSize, LineHeight, Radius, Sizes, Space } from '../common/Theme';
import { ModelChoice } from '../protocol/Core';
import {
  formatMentionPreviewText,
  ModelOptionControl,
  ModelOptionValue,
  modelOptionsSummary,
  ModelSelection,
  optionControls,
  OptionSelection,
  queuedEditModelSelection,
  QueuedRun
} from '../protocol/Composer';
import { AppButton } from './ui/AppButton';
import { FormRow } from './ui/FormRow';
import { StatusBadge } from './ui/StatusBadge';
import { TopBar } from './ui/TopBar';

export type QueueEditSubmitState = 'idle' | 'submitting' | 'succeeded' | 'rejected' | 'unknown';

export const QUEUE_EDIT_UNKNOWN_NOTICE = '操作结果未确认，请先刷新队列核对，不会自动重试';

export interface QueueEditFailureInfo {
  state: QueueEditSubmitState;
  message: string;
}

export interface QueueEditErrorLike {
  outcome?: string;
  message?: string;
}

export function isQueueEditUnknownMessage(message: string): boolean {
  return message.includes('未确认') || message.includes('未知') || message.includes('核对');
}

export function classifyQueueEditFailure(reason: Object | undefined): QueueEditFailureInfo {
  let raw = '';
  let outcome = '';
  if (typeof reason === 'string') {
    raw = reason;
  } else if (reason !== undefined && reason !== null && typeof reason === 'object') {
    const errLike = reason as QueueEditErrorLike;
    if (typeof errLike.outcome === 'string') {
      outcome = errLike.outcome.trim();
    }
    if (reason instanceof Error) {
      raw = reason.message || '';
    } else if (typeof errLike.message === 'string') {
      raw = errLike.message;
    }
  }
  const trimmed = raw.trim();
  if (outcome === 'not_sent') {
    return {
      state: 'rejected',
      message: trimmed || '未发送请求，请检查后重试'
    };
  }
  if (outcome === 'rejected') {
    return {
      state: 'rejected',
      message: trimmed || '保存失败，请检查后重试'
    };
  }
  if (outcome === 'unknown') {
    return {
      state: 'unknown',
      message: QUEUE_EDIT_UNKNOWN_NOTICE
    };
  }
  if (isQueueEditUnknownMessage(trimmed)) {
    return {
      state: 'unknown',
      message: QUEUE_EDIT_UNKNOWN_NOTICE
    };
  }
  return {
    state: 'rejected',
    message: trimmed || '保存失败，请检查后重试'
  };
}

@Component
export struct QueuePanel {
  @Prop runs: QueuedRun[] = [];
  @Prop models: ModelChoice[] = [];
  @Prop config: Record<string, Object> = {};
  @Prop busy: boolean = false;
  @Prop active: boolean = false;
  @Prop status: string = '';
  onAction: (action: string, runId: string, beforeRunId: string | null, prompt: string, modelSelection?: ModelSelection) => void | Promise<void> = () => {};
  onClose: () => void = () => {};
  @State editingId: string = '';
  @State editedText: string = '';
  @State editingModelSelection: ModelSelection | undefined = undefined;
  @State editingModelPickerOpen: boolean = false;
  @State editSubmitState: QueueEditSubmitState = 'idle';
  @State editError: string = '';

  private isEditSubmitting(): boolean {
    return this.editSubmitState === 'submitting';
  }

  private isPanelLocked(): boolean {
    return this.busy || this.isEditSubmitting();
  }

  private cloneSelection(selection: ModelSelection | undefined): ModelSelection | undefined {
    if (!selection) return undefined;
    if (selection.options && selection.options.length > 0) {
      const options: OptionSelection[] = selection.options.map((opt: OptionSelection): OptionSelection => {
        return { id: opt.id, value: opt.value };
      });
      return { instanceId: selection.instanceId, model: selection.model, options };
    }
    return { instanceId: selection.instanceId, model: selection.model };
  }

  private modelLabel(selection: ModelSelection): string {
    const matched = this.models.find((m: ModelChoice) =>
      m.instanceId === selection.instanceId && m.model === selection.model
    );
    if (matched) return matched.label;
    return selection.instanceId ? selection.instanceId + ' / ' + selection.model : selection.model;
  }

  private selectionSummary(selection: ModelSelection): string {
    const base = this.modelLabel(selection);
    const opts = modelOptionsSummary(this.config, selection);
    return opts ? base + ' · ' + opts : base;
  }

  private runModelSummary(run: QueuedRun): string {
    if (run.followsThreadSelection === true) return '跟随会话模型';
    if (run.modelSelection !== undefined) return this.selectionSummary(run.modelSelection);
    return '';
  }

  private selectableModels(run: QueuedRun): ModelChoice[] {
    const active = this.editingModelSelection || run.modelSelection;
    return this.models.filter((choice: ModelChoice) =>
      choice.hidden !== true ||
      (active !== undefined && active.instanceId === choice.instanceId && active.model === choice.model)
    );
  }

  private editingModelSummary(run: QueuedRun): string {
    if (this.editingModelSelection !== undefined) return this.selectionSummary(this.editingModelSelection);
    if (run.followsThreadSelection === true) return '跟随会话模型';
    if (run.modelSelection !== undefined) return this.selectionSummary(run.modelSelection);
    return '保持原模型';
  }

  private editingControls(): ModelOptionControl[] {
    if (!this.editingModelSelection) return [];
    try {
      return optionControls(this.config, this.editingModelSelection);
    } catch (_) {
      return [];
    }
  }

  private editingOptionValue(id: string): string | boolean | undefined {
    const sel = this.editingModelSelection;
    if (!sel || !sel.options) return undefined;
    const hit = sel.options.find((opt: OptionSelection) => opt.id === id);
    return hit ? hit.value : undefined;
  }

  private setEditingOption(id: string, value: string | boolean): void {
    if (this.isEditSubmitting()) return;
    const sel = this.editingModelSelection;
    if (!sel) return;
    const options: OptionSelection[] = (sel.options || []).filter((opt: OptionSelection) => opt.id !== id);
    options.push({ id, value });
    this.editingModelSelection = { instanceId: sel.instanceId, model: sel.model, options };
    if (this.editSubmitState === 'rejected') {
      this.editSubmitState = 'idle';
      this.editError = '';
    }
  }

  private clearEditingOption(id: string): void {
    if (this.isEditSubmitting()) return;
    const sel = this.editingModelSelection;
    if (!sel) return;
    const options: OptionSelection[] = (sel.options || []).filter((opt: OptionSelection) => opt.id !== id);
    this.editingModelSelection = options.length > 0
      ? { instanceId: sel.instanceId, model: sel.model, options }
      : { instanceId: sel.instanceId, model: sel.model };
    if (this.editSubmitState === 'rejected') {
      this.editSubmitState = 'idle';
      this.editError = '';
    }
  }

  private beginEdit(run: QueuedRun): void {
    if (this.isEditSubmitting()) return;
    this.editingId = run.id;
    this.editedText = run.text;
    this.editingModelSelection = run.followsThreadSelection === true
      ? undefined
      : this.cloneSelection(run.modelSelection);
    this.editingModelPickerOpen = false;
    this.editSubmitState = 'idle';
    this.editError = '';
  }

  private cancelEdit(force: boolean = false): void {
    if (!force && this.isEditSubmitting()) return;
    this.editingId = '';
    this.editedText = '';
    this.editingModelSelection = undefined;
    this.editingModelPickerOpen = false;
    this.editSubmitState = 'idle';
    this.editError = '';
  }

  private queueRowKey(run: QueuedRun): string {
    return JSON.stringify([
      run.id,
      run.position,
      run.held,
      run.followsThreadSelection === true,
      run.modelSelection || null,
      run.attachmentNames,
      run.text
    ]);
  }

  private async invokeAction(
    action: string,
    runId: string,
    beforeRunId: string | null,
    prompt: string,
    modelSelection?: ModelSelection
  ): Promise<void> {
    if (this.isPanelLocked()) return;
    try {
      await this.onAction(action, runId, beforeRunId, prompt, modelSelection);
    } catch (_) {}
  }

  private async saveEdit(run: QueuedRun): Promise<void> {
    if (this.isPanelLocked()) return;
    if (this.editingId !== run.id) return;
    const trimmed = this.editedText.trim();
    if (!trimmed) return;
    // Freeze submission snapshot and keep draft/mentions intact until confirmed (#59559, #60313).
    const targetRunId = run.id;
    const nextModel = this.cloneSelection(queuedEditModelSelection(run, this.editingModelSelection));
    this.editSubmitState = 'submitting';
    this.editError = '';
    try {
      await this.onAction('edit', targetRunId, null, trimmed, nextModel);
      if (this.editingId === targetRunId) {
        this.editSubmitState = 'succeeded';
        this.cancelEdit(true);
      }
    } catch (error) {
      if (this.editingId === targetRunId) {
        const failure = classifyQueueEditFailure(error as Object);
        this.editSubmitState = failure.state;
        this.editError = failure.message;
      }
    }
  }

  build() {
    Column() {
      TopBar({
        title: '消息队列 · ' + this.runs.length,
        showBack: true,
        closeStyle: true,
        onBack: () => { if (!this.isPanelLocked()) this.onClose(); }
      })
      Column({ space: Space.sm }) {
        if (this.runs.some((run: QueuedRun) => run.held)) {
          AppButton({
            label: '恢复队列',
            kind: 'primary',
            fill: true,
            disabled: this.isPanelLocked(),
            onTap: () => { void this.invokeAction('resume', '', null, ''); }
          })
        }
        List({ space: Space.sm }) {
          ForEach(this.runs, (run: QueuedRun, index: number) => {
            ListItem() {
              Column({ space: Space.xs }) {
                Row({ space: Space.xs }) {
                  Text('#' + (index + 1)).fontSize(FontSize.caption).fontColor($r('app.color.muted'))
                  StatusBadge({ text: run.held ? '暂停' : '等待中', tone: run.held ? 'warning' : 'info' })
                  if (this.editingId === run.id && this.editSubmitState === 'submitting') {
                    StatusBadge({ text: '保存中', tone: 'info' })
                  } else if (this.editingId === run.id && this.editSubmitState === 'rejected') {
                    StatusBadge({ text: '保存失败', tone: 'danger' })
                  } else if (this.editingId === run.id && this.editSubmitState === 'unknown') {
                    StatusBadge({ text: '结果未知', tone: 'warning' })
                  }
                  if (this.editingId !== run.id && this.runModelSummary(run)) {
                    Text(this.runModelSummary(run))
                      .fontSize(FontSize.caption)
                      .fontColor($r('app.color.muted'))
                      .maxLines(1)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                      .layoutWeight(1)
                      .textAlign(TextAlign.End)
                  }
                }.width('100%').alignItems(VerticalAlign.Center)
                if (this.editingId === run.id) {
                  TextArea({ text: this.editedText })
                    .onChange((value: string) => {
                      if (this.isEditSubmitting()) return;
                      this.editedText = value;
                      if (this.editSubmitState === 'rejected') {
                        this.editSubmitState = 'idle';
                        this.editError = '';
                      }
                    })
                    .height(110)
                    .fontSize(FontSize.body)
                    .fontColor($r('app.color.ink'))
                    .backgroundColor($r('app.color.control'))
                    .borderRadius(Radius.button)
                    .padding(Space.sm)
                    .enabled(!this.isPanelLocked())

                  Row({ space: Space.xs }) {
                    Text('模型：' + this.editingModelSummary(run))
                      .fontSize(FontSize.caption)
                      .fontColor($r('app.color.muted'))
                      .maxLines(1)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                      .layoutWeight(1)
                    if (this.selectableModels(run).length > 0) {
                      AppButton({
                        label: this.editingModelPickerOpen ? '收起模型' : '调整模型',
                        kind: 'text',
                        compact: true,
                        disabled: this.isPanelLocked(),
                        onTap: () => {
                          if (!this.isPanelLocked()) {
                            this.editingModelPickerOpen = !this.editingModelPickerOpen;
                          }
                        }
                      })
                    }
                  }.width('100%').alignItems(VerticalAlign.Center)

                  if (this.editingModelPickerOpen && this.selectableModels(run).length > 0) {
                    Column({ space: Space.xs }) {
                      Select(this.selectableModels(run).map((choice: ModelChoice): SelectOption => { return { value: choice.label }; }))
                        .value(this.editingModelSelection ? this.modelLabel(this.editingModelSelection) : this.editingModelSummary(run))
                        .width('100%')
                        .constraintSize({ minHeight: 38 })
                        .enabled(!this.isPanelLocked())
                        .backgroundColor($r('app.color.control'))
                        .fontColor($r('app.color.ink'))
                        .onSelect((idx: number) => {
                          if (this.isPanelLocked()) return;
                          const picked = this.selectableModels(run)[idx];
                          if (!picked) return;
                          const prev = this.editingModelSelection;
                          if (prev && prev.instanceId === picked.instanceId && prev.model === picked.model) {
                            this.editingModelSelection = this.cloneSelection(prev);
                          } else {
                            this.editingModelSelection = { instanceId: picked.instanceId, model: picked.model };
                          }
                          if (this.editSubmitState === 'rejected') {
                            this.editSubmitState = 'idle';
                            this.editError = '';
                          }
                        })

                      ForEach(this.editingControls(), (control: ModelOptionControl, optIdx: number) => {
                        if (control.type === 'boolean') {
                          FormRow({
                            kind: 'switch',
                            label: control.label,
                            subtitle: this.editingOptionValue(control.id) === undefined
                              ? '使用默认值'
                              : this.editingOptionValue(control.id) === true ? '已开启' : '已关闭',
                            checked: this.editingOptionValue(control.id) === true,
                            disabled: this.isPanelLocked(),
                            isFirst: optIdx === 0,
                            onToggle: (value: boolean) => this.setEditingOption(control.id, value)
                          })
                        } else {
                          Column({ space: Space.xxs }) {
                            Row({ space: 10 }) {
                              Text(control.label).fontSize(FontSize.caption).fontColor($r('app.color.ink')).layoutWeight(1)
                              AppButton({
                                label: '默认',
                                kind: 'text',
                                compact: true,
                                disabled: this.isPanelLocked(),
                                onTap: () => this.clearEditingOption(control.id)
                              })
                            }.width('100%').alignItems(VerticalAlign.Center)
                            Select(control.choices.map((choice: ModelOptionValue): SelectOption => { return { value: choice.label }; }))
                              .value(control.choices.find((choice: ModelOptionValue) => choice.id === this.editingOptionValue(control.id))?.label || '默认')
                              .width('100%')
                              .constraintSize({ minHeight: 36 })
                              .enabled(!this.isPanelLocked())
                              .backgroundColor($r('app.color.control'))
                              .fontColor($r('app.color.ink'))
                              .onSelect((idx: number) => {
                                if (this.isPanelLocked()) return;
                                const choice = control.choices[idx];
                                if (choice) this.setEditingOption(control.id, choice.id);
                              })
                          }
                          .width('100%')
                          .padding({ top: Space.xxs, bottom: Space.xxs })
                          .border({ width: { top: optIdx === 0 ? 0 : Sizes.hairline }, color: { top: $r('app.color.separator') } })
                        }
                      }, (control: ModelOptionControl) => control.id)
                    }
                    .width('100%')
                    .padding(Space.xs)
                    .backgroundColor($r('app.color.control'))
                    .borderRadius(Radius.button)
                  }

                  if (this.editError) {
                    Text(this.editError)
                      .fontSize(FontSize.caption)
                      .lineHeight(LineHeight.caption)
                      .fontColor(this.editSubmitState === 'unknown' ? $r('app.color.warning') : $r('app.color.danger'))
                      .backgroundColor(this.editSubmitState === 'unknown' ? $r('app.color.warning_bg') : $r('app.color.danger_bg'))
                      .borderRadius(Radius.button)
                      .padding(Space.xs)
                      .width('100%')
                  }

                  Row({ space: Space.xs }) {
                    AppButton({
                      label: '取消编辑',
                      kind: 'secondary',
                      compact: true,
                      disabled: this.isPanelLocked(),
                      onTap: () => this.cancelEdit()
                    })
                    AppButton({
                      label: this.isEditSubmitting() ? '保存中…' : '保存',
                      kind: 'primary',
                      compact: true,
                      disabled: this.isPanelLocked() || !this.editedText.trim(),
                      onTap: () => { void this.saveEdit(run); }
                    })
                  }.width('100%').justifyContent(FlexAlign.End)
                } else {
                  Text(run.text ? formatMentionPreviewText(run.text) : '消息内容未随当前快照提供')
                    .fontSize(FontSize.body).lineHeight(LineHeight.body).fontColor($r('app.color.ink')).width('100%')
                  ForEach(run.attachmentNames, (name: string) => {
                    Text('附件 · ' + name).fontSize(FontSize.caption).fontColor($r('app.color.muted')).width('100%')
                  })
                  Flex({ wrap: FlexWrap.Wrap, justifyContent: FlexAlign.Start }) {
                    Row() {
                      AppButton({
                        label: '编辑',
                        kind: 'secondary',
                        compact: true,
                        disabled: this.isPanelLocked() || !run.text,
                        onTap: () => this.beginEdit(run)
                      })
                    }.margin({ right: Space.xs, top: Space.xxs })
                    if (index > 0) {
                      Row() {
                        AppButton({
                          label: '上移',
                          kind: 'secondary',
                          compact: true,
                          disabled: this.isPanelLocked(),
                          onTap: () => { void this.invokeAction('reorder', run.id, this.runs[index - 1].id, ''); }
                        })
                      }.margin({ right: Space.xs, top: Space.xxs })
                    }
                    if (index < this.runs.length - 1) {
                      Row() {
                        AppButton({
                          label: '下移',
                          kind: 'secondary',
                          compact: true,
                          disabled: this.isPanelLocked(),
                          onTap: () => { void this.invokeAction('reorder', run.id, index + 2 < this.runs.length ? this.runs[index + 2].id : null, ''); }
                        })
                      }.margin({ right: Space.xs, top: Space.xxs })
                    }
                    Row() {
                      AppButton({
                        label: '立即引导',
                        kind: 'secondary',
                        compact: true,
                        disabled: this.isPanelLocked(),
                        onTap: () => { void this.invokeAction('promote', run.id, null, ''); }
                      })
                    }.margin({ right: Space.xs, top: Space.xxs })
                    if (!this.active) {
                      Row() {
                        AppButton({
                          label: '立即开始',
                          kind: 'secondary',
                          compact: true,
                          disabled: this.isPanelLocked(),
                          onTap: () => { void this.invokeAction('start', run.id, null, ''); }
                        })
                      }.margin({ right: Space.xs, top: Space.xxs })
                    }
                    Row() {
                      AppButton({
                        label: '移除',
                        kind: 'danger',
                        compact: true,
                        disabled: this.isPanelLocked(),
                        onTap: () => {
                          if (this.isPanelLocked()) return;
                          AlertDialog.show({
                            title: '移除待发送消息？',
                            message: '此操作会取消这条排队消息。',
                            primaryButton: { value: '取消', action: () => {} },
                            secondaryButton: { value: '移除', action: () => { void this.invokeAction('cancel', run.id, null, ''); } }
                          });
                        }
                      })
                    }.margin({ right: Space.xs, top: Space.xxs })
                  }.width('100%')
                }
              }.padding(Space.md).width('100%').backgroundColor($r('app.color.card')).borderRadius(Radius.card)
            }
          }, (run: QueuedRun) => this.queueRowKey(run))
          if (!this.runs.length) {
            ListItem() {
              Column() {
                Text('没有排队消息').fontSize(FontSize.body).fontColor($r('app.color.muted')).width('100%')
              }.width('100%').padding(Space.md).backgroundColor($r('app.color.card')).borderRadius(Radius.card)
            }
          }
        }.layoutWeight(1).width('100%')
        if (this.status) {
          Text(this.status).fontSize(FontSize.caption).fontColor($r('app.color.muted')).width('100%')
        }
      }.layoutWeight(1).width('100%').padding({ left: Space.page, right: Space.page, top: Space.xs, bottom: Space.md })
    }.width('100%').height('100%').backgroundColor($r('app.color.group')).foregroundColor($r('app.color.ink'))
  }
}
