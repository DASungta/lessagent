import { FontSize, LineHeight, Opacity, Radius, Sizes, Space, Weight } from '../common/Theme';
import {
  canHideHostPressureUntilClear,
  formatPressureBytes,
  HOST_PRESSURE_KINDS,
  HostPressureHide,
  HostPressureKind,
  hostPressureExplanation,
  hostPressureSummary,
  hostPressureTitle,
  macOSMemoryMessage,
  resolveStrainedAgentViews,
  StrainedAgentView,
  StrainedMachineView
} from '../protocol/HostPressure';

/**
 * 主机资源压力告警胶囊：
 * - 折叠态展示单行紧凑告警（单机显示具体主机与首要问题，多机汇总台数）。
 * - 展开态在原地展示各主机原因说明、占用最高的智能体列表（支持跳转会话与强制停止）以及忽略选项。
 * - 所有展开状态内聚于组件内部 `@State expanded`，不向根页面增加任何状态。
 */
@Component
export struct HostPressurePill {
  @Prop @Watch('onEntriesChange') entries: StrainedMachineView[] = [];
  onOpenThread: (localId: string, environmentId: string, threadId: string) => void = () => {};
  onForceStop: (localId: string, environmentId: string, threadId: string, runId: string) => void = () => {};
  onDismiss: (choice: HostPressureHide) => void = () => {};

  @State expanded: boolean = false;

  private onEntriesChange(): void {
    if (this.entries.length === 0 && this.expanded) {
      this.expanded = false;
    }
  }

  private headerTitle(): string {
    if (this.entries.length === 0) return '';
    if (this.entries.length === 1) {
      const only = this.entries[0];
      if (only.kinds.length === 0) return only.label;
      return hostPressureTitle(only.kinds[0], only.label);
    }
    return hostPressureSummary(this.entries);
  }

  private sharedKinds(): HostPressureKind[] {
    const active: HostPressureKind[] = [];
    for (let i = 0; i < HOST_PRESSURE_KINDS.length; i += 1) {
      const kind = HOST_PRESSURE_KINDS[i];
      let matched = false;
      for (let j = 0; j < this.entries.length; j += 1) {
        if (this.entries[j].kinds.includes(kind)) {
          matched = true;
          break;
        }
      }
      if (matched) {
        active.push(kind);
      }
    }
    return active;
  }

  private machineKindsSubtitle(entry: StrainedMachineView): string {
    const labels: string[] = [];
    for (let i = 0; i < entry.kinds.length; i += 1) {
      labels.push(hostPressureTitle(entry.kinds[i], null));
    }
    return labels.join(' · ');
  }

  private agentsFor(entry: StrainedMachineView): StrainedAgentView[] {
    if (entry.agents !== undefined && entry.agents.length > 0) {
      return entry.agents;
    }
    return resolveStrainedAgentViews(entry.pressure);
  }

  private machineRenderKey(entry: StrainedMachineView): string {
    const agents = this.agentsFor(entry);
    const agentSig: string[] = [];
    for (let i = 0; i < agents.length; i += 1) {
      const a = agents[i];
      agentSig.push((a.threadId !== null ? a.threadId : a.agent) + '@' + a.usageText + '@' + a.runId);
    }
    const macSig =
      entry.pressure.macOSMemory !== undefined && entry.pressure.macOSMemory !== null
        ? String(entry.pressure.macOSMemory.agentBytes)
        : '';
    return (
      entry.localId +
      ':' +
      entry.environmentId +
      ':' +
      entry.label +
      ':' +
      entry.kinds.join(',') +
      ':' +
      (entry.canForceStop ? '1' : '0') +
      ':' +
      macSig +
      ':' +
      agentSig.join('|')
    );
  }

  private canHideUntilClear(): boolean {
    return canHideHostPressureUntilClear(this.entries);
  }

  private handleDismiss(choice: HostPressureHide): void {
    this.expanded = false;
    this.onDismiss(choice);
  }

  @Builder
  AgentList(entry: StrainedMachineView) {
    ForEach(
      this.agentsFor(entry),
      (agent: StrainedAgentView) => {
        Row({ space: Space.xs }) {
          if (agent.threadId !== null) {
            Button({ type: ButtonType.Normal, stateEffect: true }) {
              Text(agent.title)
                .fontSize(FontSize.caption)
                .lineHeight(LineHeight.caption)
                .fontWeight(Weight.medium)
                .fontColor($r('app.color.ink'))
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
                .width('100%')
                .textAlign(TextAlign.Start)
            }
            .layoutWeight(1)
            .constraintSize({ minHeight: 34, minWidth: 0 })
            .padding({ top: Space.xxs, bottom: Space.xxs })
            .backgroundColor(Color.Transparent)
            .accessibilityText('打开会话 ' + agent.title)
            .onClick(() => {
              if (agent.threadId !== null) {
                this.expanded = false;
                this.onOpenThread(entry.localId, entry.environmentId, agent.threadId);
              }
            })
          } else {
            Text(agent.title)
              .fontSize(FontSize.caption)
              .lineHeight(LineHeight.caption)
              .fontColor($r('app.color.ink'))
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .layoutWeight(1)
              .constraintSize({ minHeight: 34, minWidth: 0 })
          }

          Text(agent.usageText)
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontColor($r('app.color.muted'))
            .fontFeature('"tnum" 1')
            .maxLines(1)
            .flexShrink(0)

          if (agent.threadId !== null && entry.canForceStop) {
            Button({ type: ButtonType.Normal, stateEffect: true }) {
              Text('强制停止')
                .fontSize(FontSize.caption)
                .lineHeight(LineHeight.caption)
                .fontWeight(Weight.medium)
                .fontColor($r('app.color.danger'))
                .maxLines(1)
            }
            .constraintSize({ minHeight: 34 })
            .padding({ left: Space.xs, right: Space.xxs })
            .backgroundColor(Color.Transparent)
            .flexShrink(0)
            .accessibilityText('强制停止 ' + agent.title)
            .onClick(() => {
              if (agent.threadId !== null) {
                this.onForceStop(entry.localId, entry.environmentId, agent.threadId, agent.runId);
              }
            })
          }
        }
        .width('100%')
        .alignItems(VerticalAlign.Center)
      },
      (agent: StrainedAgentView, index: number): string =>
        entry.environmentId +
        ':' +
        (agent.threadId !== null ? agent.threadId : agent.agent + ':' + index) +
        ':' +
        agent.title +
        ':' +
        agent.usageText +
        ':' +
        agent.runId +
        ':' +
        (entry.canForceStop ? '1' : '0')
    )
  }

  @Builder
  DismissOption(label: string, choice: HostPressureHide) {
    Button({ type: ButtonType.Normal, stateEffect: true }) {
      Text(label)
        .fontSize(FontSize.caption)
        .lineHeight(LineHeight.caption)
        .fontWeight(Weight.medium)
        .fontColor($r('app.color.primary_text'))
        .maxLines(1)
    }
    .constraintSize({ minHeight: 34 })
    .padding({ left: Space.xxs, right: Space.xxs })
    .backgroundColor(Color.Transparent)
    .accessibilityText('忽略主机资源告警：' + label)
    .onClick(() => this.handleDismiss(choice))
  }

  build() {
    if (this.entries.length > 0) {
      Column() {
        Column() {
          Row({ space: Space.xs }) {
            Row()
              .width(7)
              .height(7)
              .borderRadius(Radius.full)
              .backgroundColor($r('app.color.warning'))
              .flexShrink(0)
              .accessibilityLevel('no')

            Text(this.headerTitle())
              .fontSize(FontSize.caption)
              .lineHeight(LineHeight.caption)
              .fontWeight(Weight.medium)
              .fontColor($r('app.color.warning'))
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .layoutWeight(1)
              .constraintSize({ minWidth: 0 })

            Image(this.expanded ? $r('app.media.ui_up') : $r('app.media.ui_chevron_down'))
              .width(14)
              .height(14)
              .objectFit(ImageFit.Contain)
              .flexShrink(0)
              .accessibilityLevel('no')
          }
          .width('100%')
          .constraintSize({ minHeight: 40 })
          .padding({ left: Space.sm + 2, right: Space.sm, top: Space.xs, bottom: Space.xs })
          .alignItems(VerticalAlign.Center)
          .stateStyles({
            normal: { .opacity(1) },
            pressed: { .opacity(Opacity.pressed) }
          })
          .accessibilityGroup(true)
          .accessibilityText(this.headerTitle() + (this.expanded ? '，点击收起详情' : '，点击展开详情'))
          .onClick(() => {
            this.expanded = !this.expanded;
          })

          if (this.expanded) {
            Divider()
              .strokeWidth(Sizes.hairline)
              .color($r('app.color.warning_border'))
              .width('100%')

            Column({ space: Space.sm }) {
              Scroll() {
                Column({ space: Space.sm }) {
                  if (this.entries.length === 1) {
                    ForEach(
                      this.entries[0].kinds,
                      (kind: HostPressureKind) => {
                        Column({ space: Space.xxs }) {
                          if (this.entries[0].kinds.length > 1) {
                            Text(hostPressureTitle(kind, this.entries[0].label))
                              .fontSize(FontSize.caption)
                              .lineHeight(LineHeight.caption)
                              .fontWeight(Weight.medium)
                              .fontColor($r('app.color.ink'))
                              .width('100%')
                          }
                          Text(hostPressureExplanation(kind, this.entries[0].pressure, formatPressureBytes))
                            .fontSize(FontSize.caption)
                            .lineHeight(LineHeight.caption)
                            .fontColor($r('app.color.muted'))
                            .width('100%')
                        }
                        .width('100%')
                        .alignItems(HorizontalAlign.Start)
                      },
                      (kind: HostPressureKind): string =>
                        'single:' +
                        this.entries[0].environmentId +
                        ':' +
                        kind +
                        ':' +
                        this.entries[0].kinds.length +
                        ':' +
                        hostPressureExplanation(kind, this.entries[0].pressure, formatPressureBytes)
                    )

                    this.AgentList(this.entries[0])
                  } else {
                    ForEach(
                      this.sharedKinds(),
                      (kind: HostPressureKind) => {
                        Column({ space: Space.xxs }) {
                          if (this.sharedKinds().length > 1) {
                            Text(hostPressureTitle(kind, null))
                              .fontSize(FontSize.caption)
                              .lineHeight(LineHeight.caption)
                              .fontWeight(Weight.medium)
                              .fontColor($r('app.color.ink'))
                              .width('100%')
                          }
                          Text(hostPressureExplanation(kind, null, formatPressureBytes))
                            .fontSize(FontSize.caption)
                            .lineHeight(LineHeight.caption)
                            .fontColor($r('app.color.muted'))
                            .width('100%')
                        }
                        .width('100%')
                        .alignItems(HorizontalAlign.Start)
                      },
                      (kind: HostPressureKind): string => 'shared:' + kind + ':' + this.sharedKinds().length
                    )

                    ForEach(
                      this.entries,
                      (entry: StrainedMachineView) => {
                        Column({ space: Space.xs }) {
                          Divider()
                            .strokeWidth(Sizes.hairline)
                            .color($r('app.color.separator'))
                            .width('100%')

                          Column({ space: 2 }) {
                            Text(entry.label)
                              .fontSize(FontSize.caption)
                              .lineHeight(LineHeight.caption)
                              .fontWeight(Weight.medium)
                              .fontColor($r('app.color.ink'))
                              .width('100%')

                            if (this.sharedKinds().length > 1) {
                              Text(this.machineKindsSubtitle(entry))
                                .fontSize(FontSize.badge)
                                .lineHeight(LineHeight.badge)
                                .fontColor($r('app.color.muted'))
                                .width('100%')
                            }
                          }
                          .width('100%')
                          .alignItems(HorizontalAlign.Start)

                          if (
                            entry.kinds.includes('memory') &&
                            entry.pressure.macOSMemory !== undefined &&
                            entry.pressure.macOSMemory !== null
                          ) {
                            Text(macOSMemoryMessage(entry.pressure.macOSMemory, formatPressureBytes))
                              .fontSize(FontSize.caption)
                              .lineHeight(LineHeight.caption)
                              .fontColor($r('app.color.muted'))
                              .width('100%')
                          }

                          this.AgentList(entry)
                        }
                        .width('100%')
                        .alignItems(HorizontalAlign.Start)
                      },
                      (entry: StrainedMachineView): string => this.machineRenderKey(entry)
                    )
                  }
                }
                .width('100%')
                .alignItems(HorizontalAlign.Start)
              }
              .width('100%')
              .constraintSize({ maxHeight: 280 })
              .scrollBar(BarState.Auto)

              Divider()
                .strokeWidth(Sizes.hairline)
                .color($r('app.color.separator'))
                .width('100%')

              Column({ space: Space.xxs }) {
                Text('忽略提示')
                  .fontSize(FontSize.badge)
                  .lineHeight(LineHeight.badge)
                  .fontColor($r('app.color.muted'))
                  .width('100%')

                Row({ space: Space.md }) {
                  if (this.canHideUntilClear()) {
                    this.DismissOption('直到恢复', 'untilClear')
                  }
                  this.DismissOption('1 小时', 'hour')
                  this.DismissOption('明天', 'tomorrow')
                }
                .width('100%')
                .alignItems(VerticalAlign.Center)
              }
              .width('100%')
              .alignItems(HorizontalAlign.Start)
            }
            .width('100%')
            .padding({ left: Space.sm + 2, right: Space.sm + 2, top: Space.sm, bottom: Space.sm })
            .backgroundColor($r('app.color.card'))
            .alignItems(HorizontalAlign.Start)
          }
        }
        .width('100%')
        .borderRadius(this.expanded ? Radius.card : Radius.full)
        .backgroundColor($r('app.color.warning_bg'))
        .border({ width: Sizes.hairline, color: $r('app.color.warning_border') })
        .shadow({ radius: 12, color: '#24000000', offsetX: 0, offsetY: 2 })
        .clip(true)
      }
      .width('100%')
      .padding({ left: Space.sm, right: Space.sm, bottom: Space.xs })
    }
  }
}
