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

@Component
export struct QueuePanel {
  @Prop runs: QueuedRun[] = [];
  @Prop models: ModelChoice[] = [];
  @Prop config: Record<string, Object> = {};
  @Prop busy: boolean = false;
  @Prop active: boolean = false;
  @Prop status: string = '';
  onAction: (action: string, runId: string, beforeRunId: string | null, prompt: string, modelSelection?: ModelSelection) => void = () => {};
  onClose: () => void = () => {};
  @State editingId: string = '';
  @State editedText: string = '';
  @State editingModelSelection: ModelSelection | undefined = undefined;
  @State editingModelPickerOpen: boolean = false;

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
    const sel = this.editingModelSelection;
    if (!sel) return;
    const options: OptionSelection[] = (sel.options || []).filter((opt: OptionSelection) => opt.id !== id);
    options.push({ id, value });
    this.editingModelSelection = { instanceId: sel.instanceId, model: sel.model, options };
  }

  private clearEditingOption(id: string): void {
    const sel = this.editingModelSelection;
    if (!sel) return;
    const options: OptionSelection[] = (sel.options || []).filter((opt: OptionSelection) => opt.id !== id);
    this.editingModelSelection = options.length > 0
      ? { instanceId: sel.instanceId, model: sel.model, options }
      : { instanceId: sel.instanceId, model: sel.model };
  }

  private beginEdit(run: QueuedRun): void {
    this.editingId = run.id;
    this.editedText = run.text;
    this.editingModelSelection = run.followsThreadSelection === true
      ? undefined
      : this.cloneSelection(run.modelSelection);
    this.editingModelPickerOpen = false;
  }

  private cancelEdit(): void {
    this.editingId = '';
    this.editedText = '';
    this.editingModelSelection = undefined;
    this.editingModelPickerOpen = false;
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

  private saveEdit(run: QueuedRun): void {
    const trimmed = this.editedText.trim();
    if (!trimmed) return;
    const nextModel = queuedEditModelSelection(run, this.editingModelSelection);
    this.cancelEdit();
    this.onAction('edit', run.id, null, trimmed, nextModel);
  }

  build() {
    Column() {
      TopBar({
        title: '消息队列 · ' + this.runs.length,
        showBack: true,
        closeStyle: true,
        onBack: () => { if (!this.busy) this.onClose(); }
      })
      Column({ space: Space.sm }) {
        if (this.runs.some((run: QueuedRun) => run.held)) {
          AppButton({
            label: '恢复队列',
            kind: 'primary',
            fill: true,
            disabled: this.busy,
            onTap: () => this.onAction('resume', '', null, '')
          })
        }
        List({ space: Space.sm }) {
          ForEach(this.runs, (run: QueuedRun, index: number) => {
            ListItem() {
              Column({ space: Space.xs }) {
                Row({ space: Space.xs }) {
                  Text('#' + (index + 1)).fontSize(FontSize.caption).fontColor($r('app.color.muted'))
                  StatusBadge({ text: run.held ? '暂停' : '等待中', tone: run.held ? 'warning' : 'info' })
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
                    .onChange((value: string) => { this.editedText = value; })
                    .height(110)
                    .fontSize(FontSize.body)
                    .fontColor($r('app.color.ink'))
                    .backgroundColor($r('app.color.group'))
                    .borderRadius(Radius.button)
                    .padding(Space.sm)
                    .enabled(!this.busy)

                  Row({ space: Space.xs }) {
                    Text('模型：' + this.editingModelSummary(run))
                      .fontSize(FontSize.caption)
                      .fontColor($r('app.color.muted'))
                      .maxLines(1)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                      .layoutWeight(1)
                    if (this.models.length > 0) {
                      AppButton({
                        label: this.editingModelPickerOpen ? '收起模型' : '调整模型',
                        kind: 'text',
                        compact: true,
                        disabled: this.busy,
                        onTap: () => { this.editingModelPickerOpen = !this.editingModelPickerOpen; }
                      })
                    }
                  }.width('100%').alignItems(VerticalAlign.Center)

                  if (this.editingModelPickerOpen && this.models.length > 0) {
                    Column({ space: Space.xs }) {
                      Select(this.models.map((choice: ModelChoice): SelectOption => { return { value: choice.label }; }))
                        .value(this.editingModelSelection ? this.modelLabel(this.editingModelSelection) : this.editingModelSummary(run))
                        .width('100%')
                        .constraintSize({ minHeight: 38 })
                        .enabled(!this.busy)
                        .backgroundColor($r('app.color.group'))
                        .fontColor($r('app.color.ink'))
                        .onSelect((idx: number) => {
                          const picked = this.models[idx];
                          if (!picked) return;
                          const prev = this.editingModelSelection;
                          if (prev && prev.instanceId === picked.instanceId && prev.model === picked.model) {
                            this.editingModelSelection = this.cloneSelection(prev);
                          } else {
                            this.editingModelSelection = { instanceId: picked.instanceId, model: picked.model };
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
                            disabled: this.busy,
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
                                disabled: this.busy,
                                onTap: () => this.clearEditingOption(control.id)
                              })
                            }.width('100%').alignItems(VerticalAlign.Center)
                            Select(control.choices.map((choice: ModelOptionValue): SelectOption => { return { value: choice.label }; }))
                              .value(control.choices.find((choice: ModelOptionValue) => choice.id === this.editingOptionValue(control.id))?.label || '默认')
                              .width('100%')
                              .constraintSize({ minHeight: 36 })
                              .enabled(!this.busy)
                              .backgroundColor($r('app.color.group'))
                              .fontColor($r('app.color.ink'))
                              .onSelect((idx: number) => {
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
                    .backgroundColor($r('app.color.group'))
                    .borderRadius(Radius.button)
                  }

                  Row({ space: Space.xs }) {
                    AppButton({
                      label: '取消编辑',
                      kind: 'secondary',
                      compact: true,
                      disabled: this.busy,
                      onTap: () => this.cancelEdit()
                    })
                    AppButton({
                      label: '保存',
                      kind: 'primary',
                      compact: true,
                      disabled: this.busy || !this.editedText.trim(),
                      onTap: () => this.saveEdit(run)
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
                        disabled: this.busy || !run.text,
                        onTap: () => this.beginEdit(run)
                      })
                    }.margin({ right: Space.xs, top: Space.xxs })
                    if (index > 0) {
                      Row() {
                        AppButton({
                          label: '上移',
                          kind: 'secondary',
                          compact: true,
                          disabled: this.busy,
                          onTap: () => this.onAction('reorder', run.id, this.runs[index - 1].id, '')
                        })
                      }.margin({ right: Space.xs, top: Space.xxs })
                    }
                    if (index < this.runs.length - 1) {
                      Row() {
                        AppButton({
                          label: '下移',
                          kind: 'secondary',
                          compact: true,
                          disabled: this.busy,
                          onTap: () => this.onAction('reorder', run.id, index + 2 < this.runs.length ? this.runs[index + 2].id : null, '')
                        })
                      }.margin({ right: Space.xs, top: Space.xxs })
                    }
                    Row() {
                      AppButton({
                        label: '立即引导',
                        kind: 'secondary',
                        compact: true,
                        disabled: this.busy,
                        onTap: () => this.onAction('promote', run.id, null, '')
                      })
                    }.margin({ right: Space.xs, top: Space.xxs })
                    if (!this.active) {
                      Row() {
                        AppButton({
                          label: '立即开始',
                          kind: 'secondary',
                          compact: true,
                          disabled: this.busy,
                          onTap: () => this.onAction('start', run.id, null, '')
                        })
                      }.margin({ right: Space.xs, top: Space.xxs })
                    }
                    Row() {
                      AppButton({
                        label: '移除',
                        kind: 'danger',
                        compact: true,
                        disabled: this.busy,
                        onTap: () => {
                          AlertDialog.show({
                            title: '移除待发送消息？',
                            message: '此操作会取消这条排队消息。',
                            primaryButton: { value: '取消', action: () => {} },
                            secondaryButton: { value: '移除', action: () => this.onAction('cancel', run.id, null, '') }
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
