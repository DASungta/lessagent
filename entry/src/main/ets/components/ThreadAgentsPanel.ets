import { FontSize, LineHeight, Radius, Sizes, Space, Weight } from '../common/Theme';
import { formatWorkingDuration } from '../protocol/FloatingStatus';
import { SubagentView } from '../protocol/R4';
import {
  buildSubagentTree,
  MAX_SUBAGENT_TREE_DEPTH,
  parseSubagentRecord,
  SubagentHierarchyInput,
  SubagentTreeNode,
  SubagentTreeResult
} from '../protocol/ThreadItems';
import { AppButton } from './ui/AppButton';
import { BadgeTone, StatusBadge } from './ui/StatusBadge';
import { TopBar } from './ui/TopBar';

function subagentStatusText(status: string): string {
  if (status === 'running') return '运行中';
  if (status === 'pending') return '排队中';
  if (status === 'waiting') return '等待中';
  if (status === 'idle') return '空闲';
  if (status === 'completed') return '已完成';
  if (status === 'failed') return '失败';
  if (status === 'cancelled') return '已取消';
  if (status === 'interrupted') return '已停止';
  return status || '未知';
}

function subagentStatusTone(status: string, parked: boolean = false): BadgeTone {
  if (parked && status === 'waiting') return 'warning';
  if (status === 'running' || status === 'pending' || status === 'waiting') return 'info';
  if (status === 'completed') return 'success';
  if (status === 'failed') return 'danger';
  return 'neutral';
}

@Component
export struct ThreadAgentsPanel {
  @Prop @Watch('syncTimer') subagents: SubagentView[] = [];
  @Prop @Watch('syncTimer') rawSubagents: Record<string, Object>[] = [];
  @Prop executionNodes: Record<string, Object>[] = [];
  @Prop busy: boolean = false;
  @Prop connected: boolean = false;
  @State private nowMs: number = Date.now();
  private timerId: number = 0;
  private cachedSubagents: SubagentView[] | undefined = undefined;
  private cachedRawSubagents: Record<string, Object>[] | undefined = undefined;
  private cachedExecutionNodes: Record<string, Object>[] | undefined = undefined;
  private cachedTree: SubagentTreeResult | undefined = undefined;
  onClose: () => void = () => {};
  onOpenThread: (threadId: string, remoteEnvironmentId: string, remoteLabel: string) => void = () => {};
  onStopSubagent: (id: string) => void = () => {};

  aboutToAppear(): void {
    this.syncTimer();
  }

  aboutToDisappear(): void {
    if (this.timerId) {
      clearInterval(this.timerId);
      this.timerId = 0;
    }
  }

  private resolvedTree(): SubagentTreeResult {
    if (
      this.cachedTree !== undefined &&
      this.cachedSubagents === this.subagents &&
      this.cachedRawSubagents === this.rawSubagents &&
      this.cachedExecutionNodes === this.executionNodes
    ) {
      return this.cachedTree;
    }
    const rawById: Map<string, SubagentHierarchyInput> = new Map();
    for (const raw of this.rawSubagents) {
      const parsed = parseSubagentRecord(raw);
      if (parsed !== undefined) {
        rawById.set(parsed.id, parsed);
      }
    }

    const inputs: SubagentHierarchyInput[] = [];
    const seen: Set<string> = new Set();
    for (const agent of this.subagents) {
      const rawExtra = rawById.get(agent.id);
      const merged: SubagentHierarchyInput = {
        id: agent.id,
        title: agent.title,
        status: agent.status,
        parked: rawExtra !== undefined ? rawExtra.parked === true : false,
        origin: agent.origin || (rawExtra ? rawExtra.origin : ''),
        driver: agent.driver || (rawExtra ? rawExtra.driver : ''),
        childThreadId: agent.childThreadId || (rawExtra ? rawExtra.childThreadId : ''),
        remoteThreadId: agent.remoteThreadId || (rawExtra ? rawExtra.remoteThreadId : ''),
        remoteEnvironmentId: agent.remoteEnvironmentId || (rawExtra ? rawExtra.remoteEnvironmentId : ''),
        remoteLabel: agent.remoteLabel || (rawExtra ? rawExtra.remoteLabel : ''),
        detail: agent.detail || (rawExtra ? rawExtra.detail : ''),
        canStop: agent.canStop,
        pendingKind: agent.pendingKind,
        runId: agent.runId,
        startedAt: agent.startedAt,
        completedAt: agent.completedAt,
        updatedAt: agent.updatedAt,
        isWorkflow: agent.isWorkflow || (rawExtra ? rawExtra.isWorkflow === true : false),
        parentAgentId: rawExtra ? rawExtra.parentAgentId : '',
        parentNodeId: rawExtra ? rawExtra.parentNodeId : '',
        parentThreadId: rawExtra ? rawExtra.parentThreadId : '',
        creationSource: rawExtra ? rawExtra.creationSource : ''
      };
      inputs.push(merged);
      seen.add(agent.id);
    }

    rawById.forEach((rawAgent: SubagentHierarchyInput, id: string) => {
      if (!seen.has(id)) {
        inputs.push(rawAgent);
      }
    });

    const tree = buildSubagentTree(inputs, MAX_SUBAGENT_TREE_DEPTH, this.executionNodes);
    this.cachedSubagents = this.subagents;
    this.cachedRawSubagents = this.rawSubagents;
    this.cachedExecutionNodes = this.executionNodes;
    this.cachedTree = tree;
    return tree;
  }

  private hasActiveAgent(): boolean {
    return this.resolvedTree().flat.some((node: SubagentTreeNode) =>
      node.status === 'pending' || node.status === 'running' || node.status === 'waiting');
  }

  private syncTimer(): void {
    if (this.hasActiveAgent()) {
      if (!this.timerId) {
        this.nowMs = Date.now();
        this.timerId = setInterval(() => {
          if (this.hasActiveAgent()) {
            this.nowMs = Date.now();
          } else if (this.timerId) {
            clearInterval(this.timerId);
            this.timerId = 0;
          }
        }, 1000) as number;
      }
    } else if (this.timerId) {
      clearInterval(this.timerId);
      this.timerId = 0;
    }
  }

  private elapsedLabel(node: SubagentTreeNode): string {
    if (!node.startedAt) return '';
    const startMs = Date.parse(node.startedAt);
    if (!Number.isFinite(startMs)) return '';
    const active = node.status === 'pending' || node.status === 'running' || node.status === 'waiting';
    if (active) return formatWorkingDuration(node.startedAt, this.nowMs);
    if (node.status !== 'completed' || !node.completedAt) return '';
    const endMs = Date.parse(node.completedAt);
    if (!Number.isFinite(endMs) || endMs <= startMs) return '';
    return formatWorkingDuration(node.startedAt, endMs);
  }

  private pendingLabel(kind: string): string {
    if (kind === 'user_input') return '等待回答问题';
    return '等待审批操作';
  }

  private summarySubtitle(tree: SubagentTreeResult): string {
    if (tree.counts.total === 0) return '';
    const parts: string[] = [];
    if (tree.counts.running > 0) parts.push('运行中 ' + String(tree.counts.running));
    if (tree.counts.waiting > 0) parts.push('等待中 ' + String(tree.counts.waiting));
    if (tree.counts.completed > 0) parts.push('已完成 ' + String(tree.counts.completed));
    if (tree.counts.failed > 0) parts.push('失败 ' + String(tree.counts.failed));
    if (tree.counts.idle > 0) parts.push('空闲 ' + String(tree.counts.idle));
    return parts.join(' · ');
  }

  private confirmStop(node: SubagentTreeNode): void {
    AlertDialog.show({
      title: node.isWorkflow ? '停止工作流？' : '停止子 Agent？',
      message: node.isWorkflow
        ? '「' + node.title + '」中正在运行的子 Agent 将全部停止。'
        : '将请求停止「' + node.title + '」。',
      primaryButton: { value: '取消', action: () => {} },
      secondaryButton: {
        value: '停止',
        fontColor: $r('app.color.danger'),
        action: () => { this.onStopSubagent(node.id); }
      }
    });
  }

  @Builder
  agentCard(node: SubagentTreeNode) {
    Row({ space: 0 }) {
      if (node.cappedDepth > 0) {
        Row({ space: 4 }) {
          Row()
            .width(2)
            .height(28)
            .borderRadius(1)
            .backgroundColor($r('app.color.border'))
            .accessibilityLevel('no')
          Text('└')
            .fontSize(FontSize.caption)
            .fontColor($r('app.color.muted_tertiary'))
            .accessibilityLevel('no')
        }
        .padding({ left: (node.cappedDepth - 1) * 14 + 4, right: Space.xxs })
        .alignItems(VerticalAlign.Center)
        .flexShrink(0)
      }

      Column({ space: Space.xs }) {
        Row({ space: Space.xs }) {
          Text(node.title)
            .fontSize(FontSize.body)
            .lineHeight(LineHeight.body)
            .fontWeight(Weight.medium)
            .fontColor($r('app.color.ink'))
            .layoutWeight(1)
            .maxLines(2)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          if (this.elapsedLabel(node)) {
            Text(this.elapsedLabel(node))
              .fontSize(FontSize.caption)
              .lineHeight(LineHeight.caption)
              .fontColor($r('app.color.muted'))
              .flexShrink(0)
          }
          StatusBadge({
            text: subagentStatusText(node.displayStatus),
            tone: subagentStatusTone(node.displayStatus, node.parked)
          })
        }.width('100%').alignItems(VerticalAlign.Center)

        if (node.creationSourceLabel || node.totalDescendantCount > 0 || (node.parked && node.status === 'idle')) {
          Row({ space: Space.xs }) {
            if (node.creationSourceLabel) {
              StatusBadge({
                text: '来源：' + node.creationSourceLabel,
                tone: 'neutral'
              })
            }
            if (node.totalDescendantCount > 0) {
              StatusBadge({
                text: node.activeDescendantCount > 0
                  ? '子任务 ' + String(node.activeDescendantCount) + '/' + String(node.totalDescendantCount)
                  : '含 ' + String(node.totalDescendantCount) + ' 个子任务',
                tone: node.activeDescendantCount > 0 ? 'info' : 'neutral'
              })
            }
            if (node.parked && node.status === 'idle') {
              StatusBadge({
                text: '已驻留待唤醒',
                tone: 'warning'
              })
            }
          }
          .width('100%')
          .alignItems(VerticalAlign.Center)
        }

        if (node.remoteEnvironmentId) {
          Text('远端环境：' + (node.remoteLabel || node.remoteEnvironmentId))
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontColor($r('app.color.muted'))
            .width('100%')
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        if (node.pendingKind) {
          Text('子会话待处理：' + this.pendingLabel(node.pendingKind))
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontColor($r('app.color.warning'))
            .width('100%')
        }
        if (node.detail) {
          Text(node.detail)
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontColor($r('app.color.muted'))
            .width('100%')
            .maxLines(4)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        if (node.childThreadId || node.remoteThreadId || node.canStop) {
          Row({ space: Space.xs }) {
            if (node.childThreadId || node.remoteThreadId) {
              Row() {
                AppButton({
                  label: '打开会话',
                  kind: 'secondary',
                  compact: true,
                  fill: true,
                  disabled: !this.connected,
                  onTap: () => this.onOpenThread(node.childThreadId || node.remoteThreadId, node.remoteEnvironmentId, node.remoteLabel || '')
                })
              }.layoutWeight(1)
            }
            if (node.canStop) {
              Row() {
                AppButton({
                  label: '停止',
                  kind: 'danger',
                  compact: true,
                  fill: true,
                  disabled: this.busy || !this.connected,
                  onTap: () => this.confirmStop(node)
                })
              }.layoutWeight(1)
            }
          }.width('100%').padding({ top: Space.xxs })
        }
      }
      .padding(Space.md)
      .layoutWeight(1)
      .alignItems(HorizontalAlign.Start)
      .backgroundColor($r('app.color.card'))
      .borderRadius(Radius.card)
      .border({
        width: node.cappedDepth > 0 ? Sizes.hairline : 0,
        color: $r('app.color.border')
      })
    }
    .width('100%')
    .alignItems(VerticalAlign.Top)
  }

  build() {
    Column() {
      TopBar({
        title: '子 Agent · ' + String(this.resolvedTree().counts.total),
        subtitle: this.summarySubtitle(this.resolvedTree()),
        showBack: true,
        closeStyle: true,
        backLabel: '关闭子 Agent 列表',
        onBack: () => this.onClose()
      })
      Scroll() {
        Column({ space: Space.sm }) {
          if (this.resolvedTree().flat.length === 0) {
            Column() {
              Text('当前轮次没有子 Agent')
                .fontSize(FontSize.body)
                .lineHeight(LineHeight.body)
                .fontColor($r('app.color.muted'))
                .textAlign(TextAlign.Center)
                .width('100%')
            }
            .padding(Space.lg)
            .width('100%')
            .backgroundColor($r('app.color.card'))
            .borderRadius(Radius.card)
          } else {
            Row({ space: Space.xs }) {
              StatusBadge({
                text: '共 ' + String(this.resolvedTree().counts.total),
                tone: 'neutral'
              })
              if (this.resolvedTree().counts.running > 0) {
                StatusBadge({
                  text: '运行中 ' + String(this.resolvedTree().counts.running),
                  tone: 'info'
                })
              }
              if (this.resolvedTree().counts.waiting > 0) {
                StatusBadge({
                  text: '等待中 ' + String(this.resolvedTree().counts.waiting),
                  tone: this.resolvedTree().counts.parked > 0 ? 'warning' : 'info'
                })
              }
              if (this.resolvedTree().counts.completed > 0) {
                StatusBadge({
                  text: '已完成 ' + String(this.resolvedTree().counts.completed),
                  tone: 'success'
                })
              }
              if (this.resolvedTree().counts.failed > 0) {
                StatusBadge({
                  text: '失败 ' + String(this.resolvedTree().counts.failed),
                  tone: 'danger'
                })
              }
            }
            .width('100%')
            .padding({ left: Space.xxs, right: Space.xxs })
            .alignItems(VerticalAlign.Center)

            if (!this.hasActiveAgent() && this.resolvedTree().counts.parked > 0) {
              Text('有子 Agent 处于驻留等待状态，将在后续消息或事件触发时自动唤醒。')
                .fontSize(FontSize.caption)
                .lineHeight(LineHeight.caption)
                .fontColor($r('app.color.muted'))
                .padding({ left: Space.xxs, right: Space.xxs, top: 2, bottom: 2 })
                .width('100%')
            } else if (!this.hasActiveAgent() && this.resolvedTree().counts.idle > 0) {
              Text('当前轮次已结束；以下子 Agent 处于空闲待命状态，未在后台运行，可随时打开查看记录。')
                .fontSize(FontSize.caption)
                .lineHeight(LineHeight.caption)
                .fontColor($r('app.color.muted'))
                .padding({ left: Space.xxs, right: Space.xxs, top: 2, bottom: 2 })
                .width('100%')
            }
            ForEach(this.resolvedTree().flat, (node: SubagentTreeNode) => {
              this.agentCard(node)
            }, (node: SubagentTreeNode) => node.id + '|' + node.displayStatus + '|' + String(node.parked) + '|' +
              String(node.cappedDepth) + '|' + String(node.totalDescendantCount) + '|' + node.creationSource + '|' +
              String(node.canStop) + '|' + node.pendingKind + '|' + node.detail + '|' + node.title + '|' +
              node.updatedAt + '|' + String(this.busy) + '|' + String(this.connected))
          }
        }
        .padding({ left: Space.page, right: Space.page, top: Space.xs, bottom: Space.lg })
        .width('100%')
        .alignItems(HorizontalAlign.Start)
      }
      .layoutWeight(1)
      .width('100%')
      .align(Alignment.TopStart)
    }
    .width('100%')
    .height('100%')
    .backgroundColor($r('app.color.group'))
    .foregroundColor($r('app.color.ink'))
  }
}
