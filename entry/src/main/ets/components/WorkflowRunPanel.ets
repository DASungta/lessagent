import { FontSize, LineHeight, Radius, Sizes, Space, Weight } from '../common/Theme';
import { relativeTime } from '../protocol/Projects';
import { RpcFailure } from '../protocol/Wire';
import {
  allWorkflowRunNodes,
  buildWorkflowFeed,
  buildWorkflowTimeline,
  groupWorkflowRuns,
  isOwnWorkflowAnswer,
  isWorkflowAccessDeniedOrDisabledError,
  isWorkflowAuthorizationError,
  isWorkflowDisabledError,
  parseWorkflowRunDetail,
  readWorkflowQuestion,
  WorkflowAgentFact,
  workflowAgentSummary,
  workflowAnswer,
  WorkflowAnswerView,
  WorkflowBeat,
  WorkflowBeatKind,
  WorkflowFeedRow,
  workflowPausedBeat,
  WorkflowQuestion,
  WorkflowQuestionChoice,
  workflowQuestionKey,
  WorkflowQuestionLink,
  WorkflowQuestionView,
  workflowQueueAheadText,
  WorkflowQuickSteps,
  WorkflowResultLine,
  workflowResultLines,
  WorkflowRun,
  WorkflowRunDetail,
  WorkflowRunNode,
  workflowRunNow,
  workflowRunProgressSummary,
  WorkflowRunReference,
  workflowRunRefreshKey,
  WorkflowRunsSnapshot,
  workflowRunState,
  WorkflowRunStateView,
  WorkflowRunSubject,
  WorkflowRunTone,
  workflowSafeWebUrl,
  workflowSaidStart,
  WorkflowStep,
  workflowStepTime,
  workflowSubjectLine,
  WorkflowTogether,
  workflowWithdrawal,
  WorkflowWithdrawalView,
  WORKFLOW_REFERENCE_KIND_ISSUE,
  WORKFLOW_REFERENCE_KIND_PULL_REQUEST,
  WORKFLOW_REFERENCE_KIND_THREAD,
  WORKFLOW_REFERENCE_KIND_URL
} from '../protocol/Workflows';
import { T3Client } from '../services/T3Client';
import { AppButton } from './ui/AppButton';
import { GroupCard } from './ui/GroupCard';
import { BadgeTone, StatusBadge } from './ui/StatusBadge';
import { TopBar } from './ui/TopBar';
import { WorkflowChip } from './WorkflowsPanel';

interface WorkflowRunTimelineView {
  feed: WorkflowFeedRow[];
  beats: WorkflowBeat[];
  looseQuestions: WorkflowQuestion[];
  pausedAt: WorkflowBeat | null;
}

const SAID_PREVIEW_LIMIT: number = 280;

function stripMarkdownMarks(raw: string): string {
  return raw.replace(/\*\*|__|`/g, '');
}

function runBadgeTone(tone: WorkflowRunTone): BadgeTone {
  if (tone === 'input') return 'warning';
  if (tone === 'failed') return 'danger';
  if (tone === 'working') return 'info';
  if (tone === 'done') return 'success';
  return 'neutral';
}

function beatKindLabel(kind: WorkflowBeatKind): string {
  if (kind === 'agent') return '智能体';
  if (kind === 'ask') return '提问';
  if (kind === 'queue') return '排队';
  if (kind === 'sleep') return '休眠';
  if (kind === 'run') return '子工作流';
  if (kind === 'wait') return '等待';
  return '步骤';
}

function beatKindTone(kind: WorkflowBeatKind): BadgeTone {
  if (kind === 'agent' || kind === 'run') return 'info';
  if (kind === 'ask') return 'warning';
  return 'neutral';
}

function beatDotColor(beat: WorkflowBeat): Resource {
  if (beat.status === 'failed') return $r('app.color.danger');
  if (beat.status === 'running') {
    if (beat.kind === 'ask') return $r('app.color.warning');
    if (beat.kind === 'sleep' || beat.kind === 'wait' || beat.kind === 'queue') {
      return $r('app.color.muted');
    }
    return $r('app.color.primary');
  }
  return $r('app.color.success');
}

function referenceKindLabel(kind: string): string {
  if (kind === WORKFLOW_REFERENCE_KIND_PULL_REQUEST) return 'PR';
  if (kind === WORKFLOW_REFERENCE_KIND_ISSUE) return '议题';
  if (kind === WORKFLOW_REFERENCE_KIND_THREAD) return '会话';
  if (kind === WORKFLOW_REFERENCE_KIND_URL) return '链接';
  return kind || '对象';
}

function formatIsoDisplay(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  const date = new Date(ms);
  const pad = (v: number): string => v < 10 ? '0' + String(v) : String(v);
  return String(date.getMonth() + 1) + '/' + pad(date.getDate()) + ' ' +
    pad(date.getHours()) + ':' + pad(date.getMinutes());
}

function endedStatusLabel(status: string): string {
  if (status === 'stopped') return '已停止';
  if (status === 'skipped') return '已跳过';
  if (status === 'cancelled') return '已取消';
  return '已结束';
}

function extractFacts(lines: WorkflowResultLine[]): WorkflowAgentFact[] {
  const facts: WorkflowAgentFact[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.label !== null && line.label !== '') {
      facts.push({ label: line.label, value: line.value });
    }
  }
  return facts;
}

function extractPlainLines(lines: WorkflowResultLine[]): string[] {
  const plain: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].label === null) {
      plain.push(lines[i].value);
    }
  }
  return plain;
}

function questionDraftKey(envId: string, runId: string, name: string, askedAt: string): string {
  return envId + '\0' + runId + '\0' + name + '\0' + askedAt;
}

function formatWorkflowError(error: Object | undefined, fallback: string): string {
  if (error instanceof RpcFailure && error.errorMessage.trim() !== '') {
    return error.errorMessage.trim();
  }
  if (error instanceof Error && error.message.trim() !== '') {
    return error.message.trim();
  }
  return fallback;
}

@Component
struct WorkflowQuestionCard {
  @Prop @Watch('onQuestionChange') question: WorkflowQuestion = {
    runId: '',
    name: '',
    request: null,
    askedAt: '',
    thread: null
  };
  @Prop @Watch('onQuestionChange') questionKey: string = '';
  @Prop canOperate: boolean = false;
  @Prop inline: boolean = false;
  @Link nowMs: number;
  @Link questionDraftReasons: Map<string, string>;
  @Link questionDraftChoices: Map<string, string>;
  @Link questionSubmittingChoices: Map<string, string>;
  @Link questionSubmitErrors: Map<string, string>;
  @Link questionReasonExpanded: Map<string, boolean>;
  @Link @Watch('onParentStateChange') draftVersion: number;
  resolveThreadOpenMode: (threadId: string, remoteEnvironmentId: string) => 'direct' | 'linked' | 'unavailable' = () => 'unavailable';
  onOpenThread: (threadId: string, remoteEnvironmentId: string) => void = () => {};
  onOpenExternalLink: (url: string) => void = () => {};
  onDraftChange: (choice: string, reason: string) => void = () => {};
  onExpandReason: () => void = () => {};
  onClearSubmitError: () => void = () => {};
  onSubmitChoice: (choice: WorkflowQuestionChoice) => void = () => {};

  @State reasonText: string = '';

  private lastQuestionIdentity: string = '';

  private questionIdentity(): string {
    return this.questionKey + '\0' + this.question.runId + '\0' + this.question.name + '\0' + this.question.askedAt;
  }

  private parentDraftReason(): string {
    if (this.draftVersion < 0) return '';
    return this.questionDraftReasons.get(this.questionKey) ?? '';
  }

  private reasonTargetChoice(): string {
    if (this.draftVersion < 0) return '';
    return this.questionDraftChoices.get(this.questionKey) ?? '';
  }

  private busyChoice(): string {
    if (this.draftVersion < 0) return '';
    return this.questionSubmittingChoices.get(this.questionKey) ?? '';
  }

  private submitError(): string {
    if (this.draftVersion < 0) return '';
    return this.questionSubmitErrors.get(this.questionKey) ?? '';
  }

  private isReasonBoxVisible(): boolean {
    if (this.draftVersion < 0) return false;
    return this.questionReasonExpanded.get(this.questionKey) === true ||
      this.reasonTargetChoice() !== '' ||
      this.reasonText !== '';
  }

  aboutToAppear(): void {
    this.lastQuestionIdentity = this.questionIdentity();
    this.reasonText = this.parentDraftReason();
  }

  private onQuestionChange(): void {
    const nextIdentity = this.questionIdentity();
    if (nextIdentity !== this.lastQuestionIdentity) {
      this.lastQuestionIdentity = nextIdentity;
      this.reasonText = this.parentDraftReason();
    }
  }

  private onParentStateChange(): void {
    const nextReason = this.parentDraftReason();
    if (nextReason !== this.reasonText) {
      this.reasonText = nextReason;
    }
  }

  private view(): WorkflowQuestionView {
    return readWorkflowQuestion(this.question);
  }

  private inputId(): string {
    return 'wf_reason_' + this.question.runId + '_' + this.question.name + '_' + this.question.askedAt;
  }

  private focusReasonInput(): void {
    try {
      this.getUIContext().getFocusController().requestFocus(this.inputId());
    } catch (_) {}
  }

  private openExternal(rawUrl: string): void {
    const safeUrl = workflowSafeWebUrl(rawUrl);
    if (safeUrl !== null) {
      this.onOpenExternalLink(safeUrl);
    }
  }

  private threadMode(): 'direct' | 'linked' | 'unavailable' {
    const thread = this.question.thread;
    if (thread === null || !thread.threadId) return 'unavailable';
    return this.resolveThreadOpenMode(thread.threadId, thread.environmentId || '');
  }

  private handleTapChoice(choice: WorkflowQuestionChoice): void {
    if (!this.canOperate || this.busyChoice() !== '') return;
    this.onSubmitChoice(choice);
    if (choice.requireReason && this.reasonText.trim() === '') {
      this.focusReasonInput();
    }
  }

  private findChoice(value: string): WorkflowQuestionChoice | undefined {
    const list = this.view().choices;
    for (let i = 0; i < list.length; i += 1) {
      if (list[i].value === value) return list[i];
    }
    return undefined;
  }

  build() {
    Column({ space: Space.xs }) {
      if (!this.inline) {
        Row({ space: Space.xs }) {
          StatusBadge({ text: '待你处理', tone: 'warning' })
          if (this.question.askedAt) {
            Text('提问于 ' + relativeTime(this.question.askedAt, this.nowMs))
              .fontSize(FontSize.caption)
              .lineHeight(LineHeight.caption)
              .fontColor($r('app.color.muted'))
          }
        }
        .width('100%')
        .alignItems(VerticalAlign.Center)
      }

      Text(this.view().title)
        .fontSize(FontSize.body)
        .lineHeight(LineHeight.body)
        .fontWeight(Weight.semibold)
        .fontColor($r('app.color.ink'))
        .width('100%')

      if (this.view().body !== null) {
        Text(stripMarkdownMarks(this.view().body as string))
          .fontSize(FontSize.callout)
          .lineHeight(LineHeight.callout)
          .fontColor($r('app.color.ink'))
          .width('100%')
      }

      if (this.view().links.length > 0) {
        Flex({ wrap: FlexWrap.Wrap }) {
          ForEach(
            this.view().links,
            (link: WorkflowQuestionLink) => {
              Button({ type: ButtonType.Normal, stateEffect: true }) {
                Row({ space: 4 }) {
                  Image($r('app.media.ui_globe'))
                    .width(13)
                    .height(13)
                    .opacity(0.8)
                    .accessibilityLevel('no')
                  Text(link.label)
                    .fontSize(FontSize.caption)
                    .lineHeight(LineHeight.caption)
                    .fontWeight(Weight.medium)
                    .fontColor($r('app.color.primary_text'))
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                }
                .alignItems(VerticalAlign.Center)
              }
              .height(30)
              .padding({ left: 10, right: 10 })
              .margin({ right: Space.xs, bottom: Space.xs })
              .borderRadius(Radius.full)
              .backgroundColor($r('app.color.card'))
              .border({ width: Sizes.hairline, color: $r('app.color.border'), radius: Radius.full })
              .onClick(() => this.openExternal(link.url))
            },
            (link: WorkflowQuestionLink) => link.label + ':' + link.url
          )
        }
        .width('100%')
      }

      if (this.question.thread !== null && this.threadMode() !== 'unavailable') {
        Row() {
          AppButton({
            label: this.threadMode() === 'linked' ? '只读查看关联会话' : '查看关联会话',
            kind: 'secondary',
            compact: true,
            onTap: () => {
              const thread = this.question.thread;
              if (thread !== null) {
                this.onOpenThread(thread.threadId, thread.environmentId || '');
              }
            }
          })
        }
        .width('100%')
        .padding({ top: 2 })
      }

      Column({ space: Space.xs }) {
        ForEach(
          this.view().choices,
          (choice: WorkflowQuestionChoice, index: number) => {
            Column({ space: 4 }) {
              AppButton({
                label: choice.requireReason ? choice.value + '（需填原因）' : choice.value,
                kind: index === 0 ? 'primary' : 'secondary',
                fill: true,
                compact: true,
                loading: this.busyChoice() === choice.value,
                disabled: !this.canOperate || (this.busyChoice() !== '' && this.busyChoice() !== choice.value),
                onTap: () => {
                  this.handleTapChoice(choice);
                }
              })
              if (choice.description !== null) {
                Text(choice.description)
                  .fontSize(FontSize.caption)
                  .lineHeight(LineHeight.caption)
                  .fontColor($r('app.color.muted'))
                  .padding({ left: 2, right: 2 })
                  .width('100%')
              }
            }
            .width('100%')
            .alignItems(HorizontalAlign.Start)
          },
          (choice: WorkflowQuestionChoice, index: number) =>
            choice.value + ':' + String(index) + ':' + (choice.requireReason ? '1' : '0') + ':' +
              (this.busyChoice() === choice.value ? 'busy' : (this.busyChoice() !== '' ? 'locked' : 'idle')) +
              ':' + (this.canOperate ? 'op' : 'ro')
        )
      }
      .width('100%')
      .padding({ top: Space.xxs })

      if (this.isReasonBoxVisible()) {
        Column({ space: Space.xs }) {
          Text(
            this.reasonTargetChoice() !== ''
              ? '请填写选择「' + this.reasonTargetChoice() + '」的原因（必填）'
              : '补充说明（可选，会随所选答案一同提交）'
          )
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontWeight(Weight.medium)
            .fontColor(this.reasonTargetChoice() !== '' ? $r('app.color.warning') : $r('app.color.muted'))
            .width('100%')

          TextArea({
            placeholder: '输入原因或说明…',
            text: this.reasonText
          })
            .id(this.inputId())
            .defaultFocus(this.reasonTargetChoice() !== '')
            .width('100%')
            .constraintSize({ minHeight: 72 })
            .fontSize(FontSize.body)
            .fontColor($r('app.color.ink'))
            .placeholderColor($r('app.color.placeholder'))
            .backgroundColor($r('app.color.input_bg'))
            .border({ width: Sizes.hairline, color: $r('app.color.input_border'), radius: Radius.tool })
            .borderRadius(Radius.tool)
            .padding(Space.xs)
            .enabled(this.canOperate && this.busyChoice() === '')
            .onChange((val: string) => {
              this.reasonText = val;
              this.onDraftChange(this.reasonTargetChoice(), val);
              if (this.submitError() !== '' && val.trim() !== '') {
                this.onClearSubmitError();
              }
            })

          if (this.reasonTargetChoice() !== '') {
            Row({ space: Space.xs }) {
              AppButton({
                label: '提交「' + this.reasonTargetChoice() + '」',
                kind: 'confirm',
                compact: true,
                fill: true,
                loading: this.busyChoice() === this.reasonTargetChoice(),
                disabled: !this.canOperate || this.busyChoice() !== '' || this.reasonText.trim() === '',
                onTap: () => {
                  const target = this.findChoice(this.reasonTargetChoice());
                  if (target !== undefined) {
                    this.handleTapChoice(target);
                  }
                }
              })
            }
            .width('100%')
          }
        }
        .width('100%')
        .padding({ top: Space.xxs })
      } else if (this.canOperate) {
        Button({ type: ButtonType.Normal, stateEffect: true }) {
          Text('+ 添加补充原因（可选）')
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontColor($r('app.color.muted'))
        }
        .backgroundColor(Color.Transparent)
        .padding({ top: 4, bottom: 2, left: 0, right: Space.xs })
        .onClick(() => {
          this.onExpandReason();
        })
      }

      if (this.submitError() !== '') {
        Text(this.submitError())
          .fontSize(FontSize.caption)
          .lineHeight(LineHeight.caption)
          .fontColor($r('app.color.danger'))
          .width('100%')
          .padding(Space.xs)
          .backgroundColor($r('app.color.danger_bg'))
          .border({ width: Sizes.hairline, color: $r('app.color.danger_border'), radius: Radius.tool })
          .borderRadius(Radius.tool)
      }

      if (!this.canOperate) {
        Text('当前连接仅可查看，无权回答此提问。')
          .fontSize(FontSize.caption)
          .lineHeight(LineHeight.caption)
          .fontColor($r('app.color.muted'))
          .width('100%')
      }
    }
    .width('100%')
    .padding(Space.md)
    .backgroundColor($r('app.color.warning_bg'))
    .border({ width: Sizes.hairline, color: $r('app.color.warning_border'), radius: Radius.card })
    .borderRadius(Radius.card)
    .alignItems(HorizontalAlign.Start)
  }
}

@Component
export struct WorkflowRunPanel {
  connection: T3Client | undefined = undefined;
  @Prop @Watch('onTargetChange') localId: string = '';
  @Prop environmentId: string = '';
  @Prop environmentLabel: string = '';
  @Prop @Watch('onTargetChange') runId: string = '';
  @Prop snapshot: WorkflowRunsSnapshot | undefined = undefined;
  @Prop @Watch('onSnapshotChange') snapshotRevision: number = 0;
  @Prop sessionId: string = '';
  @Prop @Watch('onAccessChange') canRead: boolean = true;
  @Prop @Watch('onAccessChange') workflowsEnabled: boolean = true;
  @Prop @Watch('onAccessChange') canOperate: boolean = false;
  resolveThreadOpenMode: (threadId: string, remoteEnvironmentId: string) => 'direct' | 'linked' | 'unavailable' = () => 'unavailable';
  onBack: () => void = () => {};
  onOpenRun: (runId: string) => void = () => {};
  onSelectRun: ((runId: string) => void) | undefined = undefined;
  onOpenThread: (threadId: string, remoteEnvironmentId: string) => void = () => {};
  onOpenSubject: (subject: WorkflowRunSubject) => void = () => {};
  onOpenExternalLink: (url: string) => void = () => {};
  onRefreshList: () => void = () => {};
  onAccessDeniedOrDisabled: (
    localId: string,
    sourceClient: T3Client,
    clientGen: number,
    error: Object
  ) => void = () => {};

  @State @Watch('syncViewState') detail: WorkflowRunDetail | undefined = undefined;
  @State detailLoading: boolean = false;
  @State detailError: string = '';
  @State @Watch('syncViewState') accessRevoked: boolean = false;
  @State accessRevokedDisabled: boolean = false;
  @State activeNode: WorkflowRunNode | undefined = undefined;
  @State activeTimeline: WorkflowRunTimelineView | undefined = undefined;
  @State actionError: string = '';
  @State actionNotice: string = '';
  @State resuming: boolean = false;
  @State cancelling: boolean = false;
  @State cancelDialogOpen: boolean = false;
  @State cancelReason: string = '';
  @State cancelDialogError: string = '';
  @State expandedQuick: Record<string, boolean> = {};
  @State expandedSaid: Record<string, boolean> = {};
  @State questionDraftReasons: Map<string, string> = new Map();
  @State questionDraftChoices: Map<string, string> = new Map();
  @State questionSubmittingChoices: Map<string, string> = new Map();
  @State questionSubmitErrors: Map<string, string> = new Map();
  @State questionReasonExpanded: Map<string, boolean> = new Map();
  @State draftVersion: number = 0;
  @State nowMs: number = Date.now();

  private alive: boolean = false;
  private detailGeneration: number = 0;
  private detailInFlight: boolean = false;
  private detailInFlightTarget: string = '';
  private detailInFlightClient: T3Client | undefined = undefined;
  private detailInFlightClientGen: number = -1;
  private detailRefreshQueued: boolean = false;
  private lastDetailRefreshKey: string = '';
  private lastTargetKey: string = '';
  private actionSeq: number = 0;
  private acting: boolean = false;
  private questionSubmitSeqs: Map<string, number> = new Map();
  private clockTimer: number = -1;
  private snapshotObservedTargetRunId: string | undefined = undefined;
  private snapshotObservedQuestionKeys: Set<string> | undefined = undefined;
  private snapshotObservedQuestions: Map<string, WorkflowQuestion> | undefined = undefined;
  private snapshotPreservedUnlistedQuestions: Map<string, WorkflowQuestion> | undefined = undefined;
  private snapshotObservedRun: WorkflowRun | undefined = undefined;
  private snapshotClosedQuestionKeys: Set<string> | undefined = undefined;
  private snapshotVersionSeq: number | undefined = undefined;
  private detailObservedTargetRunId: string | undefined = undefined;
  private detailSnapshotSeq: number | undefined = undefined;

  private hasReadAccess(): boolean {
    return this.canRead &&
      this.workflowsEnabled &&
      this.connection !== undefined &&
      this.connection.ready &&
      this.connection.workflowsEnabled === true &&
      this.connection.canScope('orchestration:read') === true;
  }

  private hasOperateAccess(): boolean {
    return this.hasReadAccess() &&
      this.canOperate &&
      this.connection !== undefined &&
      this.connection.canScope('orchestration:operate') === true;
  }

  private accessRestrictionTitle(): string {
    if (this.accessRevoked) {
      return this.accessRevokedDisabled ? '工作流功能已关闭' : '无权查看工作流';
    }
    const client = this.connection;
    if (!client || !client.ready) return '环境未连接';
    if (!this.workflowsEnabled || client.workflowsEnabled !== true) return '工作流功能已关闭';
    if (!this.canRead || client.canScope('orchestration:read') === false) return '无权查看工作流';
    return '暂无法查看工作流详情';
  }

  private accessRestrictionMessage(): string {
    const client = this.connection;
    if (!client || !client.ready) {
      return '当前环境未连接，暂无法查看工作流运行详情。';
    }
    if (!this.workflowsEnabled || client.workflowsEnabled !== true) {
      return '当前环境已关闭工作流功能，已清除本地缓存的运行详情。';
    }
    if (!this.canRead || client.canScope('orchestration:read') === false) {
      return '当前连接没有查看工作流的权限，已清除本地缓存的运行详情。';
    }
    if (client.canScope('orchestration:read') !== true) {
      return '正在确认当前连接的工作流读取权限，暂无法显示运行详情。';
    }
    return '当前无法查看此工作流运行详情。';
  }

  private syncViewState(): void {
    const node = this.resolveRunNode();
    this.activeNode = node;
    this.activeTimeline = node !== undefined ? this.computeTimeline(node) : undefined;
  }

  private clearProtectedDetail(reason?: string): void {
    this.detailGeneration += 1;
    this.actionSeq += 1;
    this.invalidateQuestionSubmissions(true);
    this.detail = undefined;
    this.activeNode = undefined;
    this.activeTimeline = undefined;
    this.detailLoading = false;
    this.detailInFlight = false;
    this.detailInFlightTarget = '';
    this.detailInFlightClient = undefined;
    this.detailInFlightClientGen = -1;
    this.detailRefreshQueued = false;
    this.lastDetailRefreshKey = '';
    this.acting = false;
    this.resuming = false;
    this.cancelling = false;
    this.actionError = '';
    this.actionNotice = '';
    this.cancelDialogOpen = false;
    this.cancelReason = '';
    this.cancelDialogError = '';
    this.detailError = reason !== undefined && reason.trim() !== ''
      ? reason.trim()
      : this.accessRestrictionMessage();
    this.resetSnapshotQuestionTracking();
  }

  private currentTargetKey(): string {
    return this.localId + '\0' + this.runId;
  }

  private draftEnvId(): string {
    return this.environmentId || this.localId;
  }

  private draftKeyFor(question: WorkflowQuestion): string {
    return questionDraftKey(this.draftEnvId(), question.runId, question.name, question.askedAt);
  }

  private invalidateQuestionSubmissions(clearErrors: boolean): void {
    for (const key of Array.from(this.questionSubmitSeqs.keys())) {
      const current = this.questionSubmitSeqs.get(key) ?? 0;
      this.questionSubmitSeqs.set(key, current + 1);
    }
    let changed = false;
    if (this.questionSubmittingChoices.size > 0) {
      this.questionSubmittingChoices = new Map<string, string>();
      changed = true;
    }
    if (clearErrors && this.questionSubmitErrors.size > 0) {
      this.questionSubmitErrors = new Map<string, string>();
      changed = true;
    }
    if (changed) {
      this.draftVersion += 1;
    }
  }

  private updateQuestionDraft(envId: string, question: WorkflowQuestion, choice: string, reason: string): void {
    const key = questionDraftKey(envId, question.runId, question.name, question.askedAt);
    const prevReason = this.questionDraftReasons.get(key) ?? '';
    const prevChoice = this.questionDraftChoices.get(key) ?? '';
    if (prevReason === reason && prevChoice === choice) return;
    if (prevReason !== reason) {
      const nextReasons = new Map<string, string>(this.questionDraftReasons);
      if (reason === '') {
        nextReasons.delete(key);
      } else {
        nextReasons.set(key, reason);
      }
      this.questionDraftReasons = nextReasons;
    }
    if (prevChoice !== choice) {
      const nextChoices = new Map<string, string>(this.questionDraftChoices);
      if (choice === '') {
        nextChoices.delete(key);
      } else {
        nextChoices.set(key, choice);
      }
      this.questionDraftChoices = nextChoices;
    }
    this.draftVersion += 1;
  }

  private setQuestionReasonExpanded(envId: string, question: WorkflowQuestion, expanded: boolean): void {
    const key = questionDraftKey(envId, question.runId, question.name, question.askedAt);
    const prev = this.questionReasonExpanded.get(key) === true;
    if (prev === expanded) return;
    const nextExpanded = new Map<string, boolean>(this.questionReasonExpanded);
    if (expanded) {
      nextExpanded.set(key, true);
    } else {
      nextExpanded.delete(key);
    }
    this.questionReasonExpanded = nextExpanded;
    this.draftVersion += 1;
  }

  private clearQuestionSubmitError(envId: string, question: WorkflowQuestion): void {
    const key = questionDraftKey(envId, question.runId, question.name, question.askedAt);
    if (!this.questionSubmitErrors.has(key)) return;
    const nextErrors = new Map<string, string>(this.questionSubmitErrors);
    nextErrors.delete(key);
    this.questionSubmitErrors = nextErrors;
    this.draftVersion += 1;
  }

  private setQuestionSubmitError(key: string, message: string): void {
    const nextErrors = new Map<string, string>(this.questionSubmitErrors);
    if (message === '') {
      if (!nextErrors.has(key)) return;
      nextErrors.delete(key);
    } else {
      if (nextErrors.get(key) === message) return;
      nextErrors.set(key, message);
    }
    this.questionSubmitErrors = nextErrors;
    this.draftVersion += 1;
  }

  private ensureQuestionReasonVisible(key: string, targetChoice: string): void {
    let changed = false;
    if (this.questionReasonExpanded.get(key) !== true) {
      const nextExpanded = new Map<string, boolean>(this.questionReasonExpanded);
      nextExpanded.set(key, true);
      this.questionReasonExpanded = nextExpanded;
      changed = true;
    }
    if (targetChoice !== '' && this.questionDraftChoices.get(key) !== targetChoice) {
      const nextChoices = new Map<string, string>(this.questionDraftChoices);
      nextChoices.set(key, targetChoice);
      this.questionDraftChoices = nextChoices;
      changed = true;
    }
    if (changed) {
      this.draftVersion += 1;
    }
  }

  private releaseQuestionSubmitting(key: string): void {
    if (!this.questionSubmittingChoices.has(key)) return;
    const nextSubmitting = new Map<string, string>(this.questionSubmittingChoices);
    nextSubmitting.delete(key);
    this.questionSubmittingChoices = nextSubmitting;
    this.draftVersion += 1;
  }

  private clearQuestionState(key: string): void {
    const hasReason = this.questionDraftReasons.has(key);
    const hasChoice = this.questionDraftChoices.has(key);
    const hasExpanded = this.questionReasonExpanded.has(key);
    const hasError = this.questionSubmitErrors.has(key);
    if (!hasReason && !hasChoice && !hasExpanded && !hasError) return;
    if (hasReason) {
      const nextReasons = new Map<string, string>(this.questionDraftReasons);
      nextReasons.delete(key);
      this.questionDraftReasons = nextReasons;
    }
    if (hasChoice) {
      const nextChoices = new Map<string, string>(this.questionDraftChoices);
      nextChoices.delete(key);
      this.questionDraftChoices = nextChoices;
    }
    if (hasExpanded) {
      const nextExpanded = new Map<string, boolean>(this.questionReasonExpanded);
      nextExpanded.delete(key);
      this.questionReasonExpanded = nextExpanded;
    }
    if (hasError) {
      const nextErrors = new Map<string, string>(this.questionSubmitErrors);
      nextErrors.delete(key);
      this.questionSubmitErrors = nextErrors;
    }
    this.draftVersion += 1;
  }

  private isRunListedInSnapshot(snap: WorkflowRunsSnapshot | undefined, targetRunId: string): boolean {
    if (snap === undefined || targetRunId === '') return false;
    for (let i = 0; i < snap.runs.length; i += 1) {
      if (snap.runs[i].runId === targetRunId) return true;
    }
    return false;
  }

  private findRunInSnapshot(snap: WorkflowRunsSnapshot | undefined, targetRunId: string): WorkflowRun | undefined {
    if (snap === undefined || targetRunId === '') return undefined;
    for (let i = 0; i < snap.runs.length; i += 1) {
      if (snap.runs[i].runId === targetRunId) return snap.runs[i];
    }
    return undefined;
  }

  private resetSnapshotQuestionTracking(): void {
    this.snapshotObservedTargetRunId = undefined;
    this.snapshotObservedQuestionKeys = undefined;
    this.snapshotObservedQuestions = undefined;
    this.snapshotPreservedUnlistedQuestions = undefined;
    this.snapshotObservedRun = undefined;
    this.snapshotClosedQuestionKeys = undefined;
    this.detailObservedTargetRunId = undefined;
    this.detailSnapshotSeq = undefined;
  }

  private recordSnapshotQuestionTransitions(): void {
    const targetRunId = this.runId;
    if (targetRunId === '') {
      this.resetSnapshotQuestionTracking();
      return;
    }
    const snap = this.snapshot;
    const listedRun = this.findRunInSnapshot(snap, targetRunId);
    const runInSnapshot = listedRun !== undefined;
    const currentKeys = new Set<string>();
    const currentQuestions = new Map<string, WorkflowQuestion>();
    if (snap !== undefined) {
      for (let i = 0; i < snap.questions.length; i += 1) {
        const sq = snap.questions[i];
        if (sq.runId === targetRunId) {
          const key = workflowQuestionKey(sq.runId, sq.name);
          currentKeys.add(key);
          currentQuestions.set(key, sq);
        }
      }
    }
    if (this.snapshotObservedTargetRunId !== targetRunId) {
      this.snapshotObservedTargetRunId = targetRunId;
      this.snapshotObservedQuestionKeys = currentKeys;
      this.snapshotObservedQuestions = currentQuestions;
      this.snapshotPreservedUnlistedQuestions = new Map<string, WorkflowQuestion>();
      this.snapshotObservedRun = listedRun;
      this.snapshotClosedQuestionKeys = new Set<string>();
      return;
    }
    if (snap === undefined) return;
    if (this.snapshotObservedQuestionKeys === undefined) {
      this.snapshotObservedQuestionKeys = new Set<string>();
    }
    if (this.snapshotObservedQuestions === undefined) {
      this.snapshotObservedQuestions = new Map<string, WorkflowQuestion>();
    }
    if (this.snapshotPreservedUnlistedQuestions === undefined) {
      this.snapshotPreservedUnlistedQuestions = new Map<string, WorkflowQuestion>();
    }
    if (this.snapshotClosedQuestionKeys === undefined) {
      this.snapshotClosedQuestionKeys = new Set<string>();
    }

    if (runInSnapshot) {
      // The run is still present in the authoritative bounded snapshot.runs list.
      // Any previously-open question that disappeared from snapshot.questions is genuinely closed.
      this.snapshotObservedRun = listedRun;
      for (const prevKey of Array.from(this.snapshotObservedQuestionKeys)) {
        if (!currentKeys.has(prevKey)) {
          this.snapshotClosedQuestionKeys.add(prevKey);
        }
      }
      for (const curKey of Array.from(currentKeys)) {
        this.snapshotClosedQuestionKeys.delete(curKey);
      }
      this.snapshotPreservedUnlistedQuestions.clear();
      this.snapshotObservedQuestionKeys = currentKeys;
      this.snapshotObservedQuestions = currentQuestions;
      return;
    }

    // The run is NOT in snapshot.runs (evicted from the bounded 500-run list or deep-linked unlisted run).
    // Disappearance from snapshot.questions NEVER proves a question closed — never mark closed here!
    if (snap.unlisted !== undefined && snap.unlisted.questions === 0) {
      // Server explicitly confirmed zero unlisted questions exist anywhere.
      this.snapshotPreservedUnlistedQuestions.clear();
      for (const curKey of Array.from(currentKeys)) {
        this.snapshotClosedQuestionKeys.delete(curKey);
      }
      this.snapshotObservedQuestionKeys = currentKeys;
      this.snapshotObservedQuestions = currentQuestions;
      return;
    }

    // Preserve previously-observed open questions (and their drafts) until authoritative detail confirms.
    for (const prevEntry of Array.from(this.snapshotObservedQuestions.entries())) {
      const prevKey = prevEntry[0];
      const prevQuestion = prevEntry[1];
      if (!currentKeys.has(prevKey) && !this.snapshotClosedQuestionKeys.has(prevKey)) {
        this.snapshotPreservedUnlistedQuestions.set(prevKey, prevQuestion);
      }
    }
    for (const curEntry of Array.from(currentQuestions.entries())) {
      const curKey = curEntry[0];
      const curQuestion = curEntry[1];
      this.snapshotClosedQuestionKeys.delete(curKey);
      this.snapshotPreservedUnlistedQuestions.delete(curKey);
      this.snapshotObservedQuestionKeys.add(curKey);
      this.snapshotObservedQuestions.set(curKey, curQuestion);
    }
  }

  private authoritativeQuestionsForRun(targetRunId: string): WorkflowQuestion[] {
    if (targetRunId === '') return [];
    const snap = this.snapshot;
    const detailMatches = this.detail !== undefined && this.detail.run.runId === targetRunId;
    const detailRun = detailMatches && this.detail !== undefined ? this.detail.run : undefined;
    const detailQuestions: WorkflowQuestion[] =
      detailMatches && this.detail !== undefined && Array.isArray(this.detail.questions)
        ? this.detail.questions
        : [];

    let liveRun: WorkflowRun | undefined = undefined;
    const merged: WorkflowQuestion[] = [];
    const seenKeys = new Set<string>();
    if (snap !== undefined) {
      for (let i = 0; i < snap.runs.length; i += 1) {
        if (snap.runs[i].runId === targetRunId) {
          liveRun = snap.runs[i];
          break;
        }
      }
      for (let i = 0; i < snap.questions.length; i += 1) {
        const sq = snap.questions[i];
        if (sq.runId !== targetRunId) continue;
        const key = workflowQuestionKey(sq.runId, sq.name);
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          merged.push(sq);
        }
      }
    }

    // Unified rule for merging detail.questions (shared by display and draft pruning):
    // - Listed runs (liveRun !== undefined): snapshot.questions is already complete for all
    //   listed runs. Never use global snapshot.unlisted.questions > 0 (from other runs) to
    //   resurrect questions closed on this listed run. Only supplement from detail when
    //   detail is strictly newer than the listed run and the run is still open.
    // - Unlisted runs (liveRun === undefined): supplement from detail when snapshot is absent,
    //   snapshot explicitly indicates unlisted questions exist, or unlisted metadata is omitted
    //   (older server / pre-snapshot deep link) while the run has not ended.
    let allowDetailQuestions = false;
    if (detailRun !== undefined && detailQuestions.length > 0) {
      if (liveRun !== undefined) {
        allowDetailQuestions = detailRun.updatedAt > liveRun.updatedAt && detailRun.endedAt === null;
      } else if (snap === undefined) {
        allowDetailQuestions = true;
      } else if (snap.unlisted !== undefined) {
        allowDetailQuestions = snap.unlisted.questions > 0;
      } else {
        allowDetailQuestions = detailRun.endedAt === null;
      }
    }

    const closedKeys =
      this.snapshotObservedTargetRunId === targetRunId ? this.snapshotClosedQuestionKeys : undefined;
    if (allowDetailQuestions) {
      for (let i = 0; i < detailQuestions.length; i += 1) {
        const dq = detailQuestions[i];
        if (dq.runId !== targetRunId) continue;
        const key = workflowQuestionKey(dq.runId, dq.name);
        if (closedKeys !== undefined && closedKeys.has(key)) continue;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          merged.push(dq);
        }
      }
    }

    // When a listed run was evicted from snapshot.runs, preserve its previously-observed open
    // questions until a fresh workflows.getRunDetail targeting this snapshot (or explicit
    // unlisted.questions === 0 / listed reappearance) confirms closure.
    const detailFreshForSnapshot =
      detailMatches &&
      this.detailObservedTargetRunId === targetRunId &&
      (this.detailSnapshotSeq ?? -1) >= (this.snapshotVersionSeq ?? 0);
    let allowPreservedUnlisted = false;
    if (
      liveRun === undefined &&
      !detailFreshForSnapshot &&
      this.snapshotObservedTargetRunId === targetRunId &&
      this.snapshotPreservedUnlistedQuestions !== undefined &&
      this.snapshotPreservedUnlistedQuestions.size > 0
    ) {
      if (snap === undefined) {
        allowPreservedUnlisted = true;
      } else if (snap.unlisted !== undefined) {
        allowPreservedUnlisted = snap.unlisted.questions > 0;
      } else {
        allowPreservedUnlisted = detailRun === undefined || detailRun.endedAt === null;
      }
    }
    if (allowPreservedUnlisted && this.snapshotPreservedUnlistedQuestions !== undefined) {
      for (const pq of Array.from(this.snapshotPreservedUnlistedQuestions.values())) {
        if (pq.runId !== targetRunId) continue;
        const key = workflowQuestionKey(pq.runId, pq.name);
        if (closedKeys !== undefined && closedKeys.has(key)) continue;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          merged.push(pq);
        }
      }
    }

    return merged;
  }

  private pruneClosedQuestionDrafts(): void {
    const snap = this.snapshot;
    const targetRunId = this.runId;
    if (targetRunId === '') return;
    const detailMatches = this.detail !== undefined && this.detail.run.runId === targetRunId;
    const runInSnapshot = this.isRunListedInSnapshot(snap, targetRunId);
    if (!runInSnapshot && !detailMatches) return;
    // When the run is NOT in the bounded snapshot.runs list, only prune drafts once either:
    // (1) the snapshot explicitly guarantees zero unlisted questions exist, or
    // (2) authoritative detail for this run was fetched at or after the latest snapshot version.
    if (!runInSnapshot) {
      const zeroUnlistedQuestions =
        snap !== undefined && snap.unlisted !== undefined && snap.unlisted.questions === 0;
      const detailFreshForSnapshot =
        detailMatches &&
        this.detailObservedTargetRunId === targetRunId &&
        (this.detailSnapshotSeq ?? -1) >= (this.snapshotVersionSeq ?? 0);
      if (!zeroUnlistedQuestions && !detailFreshForSnapshot) {
        return;
      }
    }
    const envId = this.draftEnvId();
    const prefix = envId + '\0' + targetRunId + '\0';
    const openKeys = new Set<string>();
    const authoritative = this.authoritativeQuestionsForRun(targetRunId);
    for (let i = 0; i < authoritative.length; i += 1) {
      const q = authoritative[i];
      openKeys.add(questionDraftKey(envId, q.runId, q.name, q.askedAt));
    }
    let changed = false;
    let nextReasons: Map<string, string> | undefined = undefined;
    for (const key of Array.from(this.questionDraftReasons.keys())) {
      if (key.startsWith(prefix) && !openKeys.has(key)) {
        if (nextReasons === undefined) {
          nextReasons = new Map<string, string>(this.questionDraftReasons);
        }
        nextReasons.delete(key);
        changed = true;
      }
    }
    let nextChoices: Map<string, string> | undefined = undefined;
    for (const key of Array.from(this.questionDraftChoices.keys())) {
      if (key.startsWith(prefix) && !openKeys.has(key)) {
        if (nextChoices === undefined) {
          nextChoices = new Map<string, string>(this.questionDraftChoices);
        }
        nextChoices.delete(key);
        changed = true;
      }
    }
    let nextExpanded: Map<string, boolean> | undefined = undefined;
    for (const key of Array.from(this.questionReasonExpanded.keys())) {
      if (key.startsWith(prefix) && !openKeys.has(key)) {
        if (nextExpanded === undefined) {
          nextExpanded = new Map<string, boolean>(this.questionReasonExpanded);
        }
        nextExpanded.delete(key);
        changed = true;
      }
    }
    let nextErrors: Map<string, string> | undefined = undefined;
    for (const key of Array.from(this.questionSubmitErrors.keys())) {
      if (key.startsWith(prefix) && !openKeys.has(key)) {
        if (nextErrors === undefined) {
          nextErrors = new Map<string, string>(this.questionSubmitErrors);
        }
        nextErrors.delete(key);
        changed = true;
      }
    }
    for (const key of Array.from(this.questionSubmitSeqs.keys())) {
      if (key.startsWith(prefix) && !openKeys.has(key) && !this.questionSubmittingChoices.has(key)) {
        this.questionSubmitSeqs.delete(key);
      }
    }
    if (nextReasons !== undefined) {
      this.questionDraftReasons = nextReasons;
    }
    if (nextChoices !== undefined) {
      this.questionDraftChoices = nextChoices;
    }
    if (nextExpanded !== undefined) {
      this.questionReasonExpanded = nextExpanded;
    }
    if (nextErrors !== undefined) {
      this.questionSubmitErrors = nextErrors;
    }
    if (changed) {
      this.draftVersion += 1;
    }
  }

  private async submitQuestionAnswer(question: WorkflowQuestion, choice: WorkflowQuestionChoice): Promise<void> {
    if (!this.alive || !this.hasOperateAccess()) return;
    const targetRunId = this.runId;
    const targetLocalId = this.localId;
    if (question.runId === '' || question.runId !== targetRunId) return;
    const key = this.draftKeyFor(question);
    if (this.questionSubmittingChoices.has(key)) return;
    const reason = this.questionDraftReasons.get(key) ?? '';
    const trimmedReason = reason.trim();
    if (choice.requireReason && trimmedReason.length === 0) {
      this.ensureQuestionReasonVisible(key, choice.value);
      this.setQuestionSubmitError(key, '选择「' + choice.value + '」必须填写原因后再提交。');
      return;
    }
    const client = this.connection;
    if (!client || !client.ready) {
      this.setQuestionSubmitError(key, '当前环境未连接，无法提交回答，已保留你的输入。');
      return;
    }
    if (client.workflowsEnabled !== true) {
      this.setQuestionSubmitError(key, '当前环境已关闭工作流功能，无法提交回答。');
      return;
    }
    if (client.canScope('orchestration:read') !== true || client.canScope('orchestration:operate') !== true) {
      this.setQuestionSubmitError(key, '当前连接没有操作工作流的权限，无法提交回答。');
      return;
    }
    const seq = (this.questionSubmitSeqs.get(key) ?? 0) + 1;
    const clientGen = client.generationValue();
    this.questionSubmitSeqs.set(key, seq);
    const nextSubmitting = new Map<string, string>(this.questionSubmittingChoices);
    nextSubmitting.set(key, choice.value);
    this.questionSubmittingChoices = nextSubmitting;
    if (this.questionSubmitErrors.has(key)) {
      const nextErrors = new Map<string, string>(this.questionSubmitErrors);
      nextErrors.delete(key);
      this.questionSubmitErrors = nextErrors;
    }
    this.draftVersion += 1;
    try {
      await client.answerWorkflowQuestion(
        question.runId,
        question.name,
        choice.value,
        trimmedReason.length > 0 ? trimmedReason : undefined
      );
      if (!this.alive || this.questionSubmitSeqs.get(key) !== seq) {
        return;
      }
      if (this.connection !== client || client.generationValue() !== clientGen) {
        return;
      }
      if (!this.hasReadAccess()) {
        if (this.localId === targetLocalId) {
          this.clearProtectedDetail();
        }
        return;
      }
      this.clearQuestionState(key);
      this.onRefreshList();
      if (this.runId === targetRunId && this.localId === targetLocalId) {
        void this.loadDetail(true);
      }
    } catch (err) {
      const errObj = err as Object;
      const msg = formatWorkflowError(errObj, '提交回答失败，请重试');
      const authError = isWorkflowAuthorizationError(errObj);
      const disabledError = isWorkflowDisabledError(errObj);
      if (authError || disabledError) {
        if (client.generationValue() === clientGen) {
          if (authError && client.ready) {
            void client.refreshSessionAccess();
          }
          if (disabledError && client.ready && typeof client.refreshPeerAccess === 'function') {
            void client.refreshPeerAccess().catch(() => {});
          }
          this.onAccessDeniedOrDisabled(targetLocalId, client, clientGen, errObj);
          if (this.alive && this.localId === targetLocalId && this.connection === client) {
            this.accessRevoked = true;
            this.accessRevokedDisabled = disabledError && !authError;
            this.clearProtectedDetail(
              this.accessRevokedDisabled
                ? '当前环境已关闭工作流功能，已清除本地缓存的运行详情。'
                : msg
            );
          }
        }
        return;
      }
      if (!this.alive || this.questionSubmitSeqs.get(key) !== seq) {
        return;
      }
      const sameClient = this.connection === client && client.generationValue() === clientGen;
      if (!sameClient) {
        return;
      }
      if (!this.hasReadAccess()) {
        if (this.localId === targetLocalId) {
          this.clearProtectedDetail(msg);
        }
        return;
      }
      this.setQuestionSubmitError(key, msg);
      if (choice.requireReason || trimmedReason.length > 0) {
        this.ensureQuestionReasonVisible(key, choice.requireReason ? choice.value : '');
      }
    } finally {
      if (this.alive && this.questionSubmitSeqs.get(key) === seq) {
        this.releaseQuestionSubmitting(key);
      }
    }
  }

  aboutToAppear(): void {
    this.alive = true;
    this.nowMs = Date.now();
    this.lastTargetKey = this.currentTargetKey();
    this.clockTimer = setInterval(() => {
      if (this.alive) {
        this.nowMs = Date.now();
        this.syncViewState();
      }
    }, 60000) as number;
    if (!this.hasReadAccess()) {
      this.clearProtectedDetail();
      return;
    }
    this.recordSnapshotQuestionTransitions();
    this.syncViewState();
    if (this.runId !== '') {
      void this.loadDetail(true);
    }
  }

  aboutToDisappear(): void {
    this.alive = false;
    this.detailGeneration += 1;
    this.actionSeq += 1;
    this.invalidateQuestionSubmissions(true);
    this.detailInFlight = false;
    this.detailInFlightTarget = '';
    this.detailInFlightClient = undefined;
    this.detailInFlightClientGen = -1;
    this.detailRefreshQueued = false;
    this.acting = false;
    this.resuming = false;
    this.cancelling = false;
    this.actionError = '';
    this.actionNotice = '';
    this.cancelDialogOpen = false;
    this.cancelReason = '';
    this.cancelDialogError = '';
    if (this.clockTimer !== -1) {
      clearInterval(this.clockTimer);
      this.clockTimer = -1;
    }
  }

  private onAccessChange(): void {
    if (!this.alive) return;
    if (!this.hasReadAccess()) {
      this.accessRevoked = false;
      this.accessRevokedDisabled = false;
      this.clearProtectedDetail();
      return;
    }
    if (!this.hasOperateAccess() && this.cancelDialogOpen) {
      this.cancelDialogOpen = false;
      this.cancelReason = '';
      this.cancelDialogError = '';
    }
    if (this.accessRevoked) {
      this.accessRevoked = false;
      this.accessRevokedDisabled = false;
      this.detailError = '';
    }
    this.syncViewState();
    if (this.runId !== '' && this.detail === undefined && !this.detailInFlight) {
      this.detailError = '';
      void this.loadDetail(true);
    }
  }

  private onTargetChange(): void {
    const nextTarget = this.currentTargetKey();
    if (nextTarget === this.lastTargetKey) return;
    this.lastTargetKey = nextTarget;
    this.detailGeneration += 1;
    this.actionSeq += 1;
    this.detail = undefined;
    this.activeNode = undefined;
    this.activeTimeline = undefined;
    this.detailLoading = false;
    this.detailInFlight = false;
    this.detailInFlightTarget = '';
    this.detailInFlightClient = undefined;
    this.detailInFlightClientGen = -1;
    this.detailRefreshQueued = false;
    this.lastDetailRefreshKey = '';
    this.detailError = '';
    this.accessRevoked = false;
    this.accessRevokedDisabled = false;
    this.actionError = '';
    this.actionNotice = '';
    this.resuming = false;
    this.cancelling = false;
    this.acting = false;
    this.cancelDialogOpen = false;
    this.cancelReason = '';
    this.cancelDialogError = '';
    this.expandedQuick = {};
    this.expandedSaid = {};
    this.resetSnapshotQuestionTracking();
    if (!this.alive) return;
    if (!this.hasReadAccess()) {
      this.clearProtectedDetail();
      return;
    }
    this.recordSnapshotQuestionTransitions();
    this.syncViewState();
    if (this.runId !== '') {
      void this.loadDetail(true);
    }
  }

  private onSnapshotChange(): void {
    if (!this.alive) return;
    this.nowMs = Date.now();
    if (!this.hasReadAccess()) {
      this.clearProtectedDetail();
      return;
    }
    this.snapshotVersionSeq = (this.snapshotVersionSeq ?? 0) + 1;
    this.recordSnapshotQuestionTransitions();
    this.pruneClosedQuestionDrafts();
    this.syncViewState();
    const targetRunId = this.runId;
    if (targetRunId === '' || this.accessRevoked) return;
    const targetKey = this.currentTargetKey();
    const key = workflowRunRefreshKey(this.snapshot, targetRunId);
    if (key === this.lastDetailRefreshKey) return;
    const client = this.connection;
    if (this.detailInFlight &&
      this.detailInFlightTarget === targetKey &&
      client !== undefined &&
      this.detailInFlightClient === client &&
      this.detailInFlightClientGen === client.generationValue()) {
      this.detailRefreshQueued = true;
      return;
    }
    void this.loadDetail(false, key);
  }

  private async loadDetail(force: boolean, precomputedKey?: string): Promise<void> {
    const targetRunId = this.runId;
    if (!this.alive || targetRunId === '') return;
    if (!this.hasReadAccess()) {
      this.clearProtectedDetail();
      return;
    }
    const client = this.connection;
    if (!client || !client.ready) {
      this.clearProtectedDetail();
      return;
    }
    const targetLocalId = this.localId;
    const targetKey = this.currentTargetKey();
    const clientGen = client.generationValue();
    const key = precomputedKey !== undefined
      ? precomputedKey
      : workflowRunRefreshKey(this.snapshot, targetRunId);

    if (this.detailInFlight) {
      if (this.detailInFlightTarget === targetKey &&
        this.detailInFlightClient === client &&
        this.detailInFlightClientGen === clientGen) {
        if (force || key !== this.lastDetailRefreshKey) {
          this.detailRefreshQueued = true;
        }
        return;
      }
      this.detailGeneration += 1;
      this.detailInFlight = false;
      this.detailInFlightTarget = '';
      this.detailInFlightClient = undefined;
      this.detailInFlightClientGen = -1;
      this.detailRefreshQueued = false;
    }

    if (!force && key === this.lastDetailRefreshKey && this.detail !== undefined) {
      return;
    }

    this.lastDetailRefreshKey = key;
    this.detailInFlight = true;
    this.detailInFlightTarget = targetKey;
    this.detailInFlightClient = client;
    this.detailInFlightClientGen = clientGen;
    this.detailRefreshQueued = false;
    const gen = this.detailGeneration;
    const startSnapVersion = this.snapshotVersionSeq ?? 0;
    this.detailLoading = true;
    this.detailError = '';
    try {
      const raw = await client.workflowRunDetail(targetRunId);
      if (!this.alive || gen !== this.detailGeneration || this.currentTargetKey() !== targetKey) {
        return;
      }
      if (this.connection !== client || client.generationValue() !== clientGen) {
        return;
      }
      if (!this.hasReadAccess()) {
        this.clearProtectedDetail();
        return;
      }
      const parsed = parseWorkflowRunDetail(raw);
      if (parsed.run.runId !== targetRunId) {
        throw new Error('返回的工作流运行与当前页面不匹配');
      }
      this.accessRevoked = false;
      this.accessRevokedDisabled = false;
      if (this.snapshotObservedTargetRunId !== targetRunId) {
        this.recordSnapshotQuestionTransitions();
      }
      this.detail = parsed;
      this.detailError = '';
      this.detailObservedTargetRunId = targetRunId;
      this.detailSnapshotSeq = startSnapVersion;
      if ((this.snapshotVersionSeq ?? 0) === startSnapVersion &&
        this.snapshotObservedTargetRunId === targetRunId) {
        if (this.snapshotClosedQuestionKeys !== undefined) {
          this.snapshotClosedQuestionKeys.clear();
        }
        if (this.snapshotPreservedUnlistedQuestions !== undefined) {
          this.snapshotPreservedUnlistedQuestions.clear();
        }
        if (!this.isRunListedInSnapshot(this.snapshot, targetRunId)) {
          const detailKeys = new Set<string>();
          const detailMap = new Map<string, WorkflowQuestion>();
          for (let i = 0; i < parsed.questions.length; i += 1) {
            const dq = parsed.questions[i];
            if (dq.runId === targetRunId) {
              const key = workflowQuestionKey(dq.runId, dq.name);
              detailKeys.add(key);
              detailMap.set(key, dq);
            }
          }
          this.snapshotObservedQuestionKeys = detailKeys;
          this.snapshotObservedQuestions = detailMap;
        }
      }
      this.pruneClosedQuestionDrafts();
      this.syncViewState();
    } catch (reason) {
      const errObj = reason as Object;
      const msg = formatWorkflowError(errObj, '加载工作流详情失败');
      const authError = isWorkflowAuthorizationError(errObj);
      const disabledError = isWorkflowDisabledError(errObj);
      if (authError || disabledError) {
        if (client.generationValue() === clientGen) {
          if (authError && client.ready) {
            void client.refreshSessionAccess();
          }
          if (disabledError && client.ready && typeof client.refreshPeerAccess === 'function') {
            void client.refreshPeerAccess().catch(() => {});
          }
          this.onAccessDeniedOrDisabled(targetLocalId, client, clientGen, errObj);
          if (this.alive && this.localId === targetLocalId && this.connection === client) {
            this.accessRevoked = true;
            this.accessRevokedDisabled = disabledError && !authError;
            this.clearProtectedDetail(
              this.accessRevokedDisabled
                ? '当前环境已关闭工作流功能，已清除本地缓存的运行详情。'
                : msg
            );
          }
        }
        return;
      }
      if (!this.alive || gen !== this.detailGeneration || this.currentTargetKey() !== targetKey) {
        return;
      }
      if (this.connection !== client || client.generationValue() !== clientGen) {
        return;
      }
      if (!this.hasReadAccess()) {
        this.clearProtectedDetail(msg);
        return;
      }
      this.detailError = msg;
    } finally {
      if (gen === this.detailGeneration) {
        this.detailInFlight = false;
        this.detailInFlightTarget = '';
        this.detailInFlightClient = undefined;
        this.detailInFlightClientGen = -1;
        const shouldFollowUp = this.detailRefreshQueued;
        this.detailRefreshQueued = false;
        if (this.alive) {
          this.detailLoading = false;
        }
        if (shouldFollowUp && this.alive && !this.accessRevoked && this.hasReadAccess() &&
          this.currentTargetKey() === targetKey) {
          void this.loadDetail(true);
        }
      }
    }
  }

  private resolveRunNode(): WorkflowRunNode | undefined {
    if (!this.hasReadAccess() || this.accessRevoked) return undefined;
    const targetRunId = this.runId;
    if (targetRunId === '') return undefined;
    const detailMatches = this.detail !== undefined && this.detail.run.runId === targetRunId;
    const detailChildren: WorkflowRun[] = detailMatches && this.detail !== undefined && Array.isArray(this.detail.children)
      ? this.detail.children
      : [];
    const authoritativeQuestions = this.authoritativeQuestionsForRun(targetRunId);

    if (this.snapshot !== undefined) {
      const groups = groupWorkflowRuns(this.snapshot.workflows, this.snapshot.runs, this.snapshot.questions);
      const allNodes = allWorkflowRunNodes(groups);
      for (let i = 0; i < allNodes.length; i += 1) {
        const candidate = allNodes[i];
        if (candidate.run.runId === targetRunId) {
          if (detailMatches && this.detail !== undefined) {
            const detailRun = this.detail.run;
            const liveRun = candidate.run;
            const chosenRun = detailRun.updatedAt > liveRun.updatedAt ? detailRun : liveRun;
            const childById = new Map<string, WorkflowRunNode>();
            for (let c = 0; c < detailChildren.length; c += 1) {
              const childRun = detailChildren[c];
              childById.set(childRun.runId, { run: childRun, children: [], questions: [] });
            }
            for (let c = 0; c < candidate.children.length; c += 1) {
              childById.set(candidate.children[c].run.runId, candidate.children[c]);
            }
            const mergedChildren = Array.from(childById.values()).sort((left: WorkflowRunNode, right: WorkflowRunNode): number =>
              left.run.startedAt.localeCompare(right.run.startedAt)
            );
            return {
              run: chosenRun,
              children: mergedChildren,
              questions: authoritativeQuestions
            };
          }
          return {
            run: candidate.run,
            children: candidate.children,
            questions: authoritativeQuestions
          };
        }
      }
    }
    if (detailMatches && this.detail !== undefined) {
      const childById = new Map<string, WorkflowRunNode>();
      for (let i = 0; i < detailChildren.length; i += 1) {
        const childRun = detailChildren[i];
        childById.set(childRun.runId, { run: childRun, children: [], questions: [] });
      }
      if (this.snapshot !== undefined) {
        for (let i = 0; i < this.snapshot.runs.length; i += 1) {
          const item = this.snapshot.runs[i];
          if (item.parentRunId === targetRunId) {
            const childQuestions: WorkflowQuestion[] = [];
            for (let q = 0; q < this.snapshot.questions.length; q += 1) {
              if (this.snapshot.questions[q].runId === item.runId) {
                childQuestions.push(this.snapshot.questions[q]);
              }
            }
            childById.set(item.runId, { run: item, children: [], questions: childQuestions });
          }
        }
      }
      const children = Array.from(childById.values()).sort((left: WorkflowRunNode, right: WorkflowRunNode): number =>
        left.run.startedAt.localeCompare(right.run.startedAt)
      );
      return {
        run: this.detail.run,
        children,
        questions: authoritativeQuestions
      };
    }
    if (
      this.snapshotObservedTargetRunId === targetRunId &&
      this.snapshotObservedRun !== undefined &&
      this.snapshotObservedRun.runId === targetRunId &&
      this.snapshot !== undefined &&
      this.snapshot.unlisted !== undefined &&
      this.snapshot.unlisted.runs > 0
    ) {
      return {
        run: this.snapshotObservedRun,
        children: [],
        questions: authoritativeQuestions
      };
    }
    return undefined;
  }

  private computeTimeline(node: WorkflowRunNode): WorkflowRunTimelineView | undefined {
    if (this.detail === undefined || this.detail.run.runId !== node.run.runId) {
      return undefined;
    }
    const childRuns: WorkflowRun[] = [];
    for (let i = 0; i < node.children.length; i += 1) {
      childRuns.push(node.children[i].run);
    }
    const parsedUpdated = Date.parse(node.run.updatedAt);
    const nowRef = Number.isFinite(parsedUpdated) ? parsedUpdated : this.nowMs;
    const timeline = buildWorkflowTimeline(
      {
        runId: node.run.runId,
        startedAt: node.run.startedAt,
        endedAt: node.run.endedAt
      },
      this.detail.steps,
      childRuns,
      nowRef
    );
    const feed = buildWorkflowFeed(timeline);
    const beats: WorkflowBeat[] = [];
    for (let i = 0; i < feed.length; i += 1) {
      const row = feed[i];
      if (row.kind === 'quick') continue;
      if (row.kind === 'together') {
        for (let j = 0; j < row.beats.length; j += 1) {
          beats.push(row.beats[j]);
        }
      } else {
        beats.push(row);
      }
    }
    const matchedKeys = new Set<string>();
    for (let i = 0; i < beats.length; i += 1) {
      const q = this.questionForBeat(beats[i], node);
      if (q !== null) {
        matchedKeys.add(workflowQuestionKey(q.runId, q.name));
      }
    }
    const looseQuestions: WorkflowQuestion[] = [];
    for (let i = 0; i < node.questions.length; i += 1) {
      const q = node.questions[i];
      if (!matchedKeys.has(workflowQuestionKey(q.runId, q.name))) {
        looseQuestions.push(q);
      }
    }
    const pausedAt = workflowPausedBeat(feed, node.run.status);
    return { feed, beats, looseQuestions, pausedAt };
  }

  private questionForBeat(beat: WorkflowBeat, node: WorkflowRunNode): WorkflowQuestion | null {
    if (beat.kind !== 'ask' || beat.status !== 'running') return null;
    for (let i = 0; i < node.questions.length; i += 1) {
      if (node.questions[i].name === beat.name) {
        return node.questions[i];
      }
    }
    return null;
  }

  private toggleQuick(key: string): void {
    const next: Record<string, boolean> = {};
    const keys = Object.keys(this.expandedQuick);
    for (let i = 0; i < keys.length; i += 1) {
      next[keys[i]] = this.expandedQuick[keys[i]];
    }
    next[key] = this.expandedQuick[key] !== true;
    this.expandedQuick = next;
  }

  private toggleSaid(key: string): void {
    const next: Record<string, boolean> = {};
    const keys = Object.keys(this.expandedSaid);
    for (let i = 0; i < keys.length; i += 1) {
      next[keys[i]] = this.expandedSaid[keys[i]];
    }
    next[key] = this.expandedSaid[key] !== true;
    this.expandedSaid = next;
  }

  private async resumeRun(runId: string): Promise<void> {
    if (this.acting || !this.hasOperateAccess()) return;
    const client = this.connection;
    if (!client || !client.ready) {
      this.actionError = '当前环境尚未连接，无法恢复运行。';
      return;
    }
    const targetRunId = this.runId;
    const targetLocalId = this.localId;
    if (runId === '' || runId !== targetRunId) return;
    const seq = ++this.actionSeq;
    const clientGen = client.generationValue();
    this.acting = true;
    this.resuming = true;
    this.actionError = '';
    this.actionNotice = '';
    try {
      await client.resumeWorkflowRun(runId);
      if (!this.alive || seq !== this.actionSeq || this.runId !== targetRunId || this.localId !== targetLocalId) {
        return;
      }
      if (this.connection !== client || client.generationValue() !== clientGen) return;
      if (!this.hasReadAccess()) {
        this.clearProtectedDetail();
        return;
      }
      this.actionNotice = '已发送恢复运行请求。';
      this.onRefreshList();
      void this.loadDetail(true);
    } catch (reason) {
      const errObj = reason as Object;
      const msg = formatWorkflowError(errObj, '恢复运行失败');
      const authError = isWorkflowAuthorizationError(errObj);
      const disabledError = isWorkflowDisabledError(errObj);
      if (authError || disabledError) {
        if (client.generationValue() === clientGen) {
          if (authError && client.ready) {
            void client.refreshSessionAccess();
          }
          if (disabledError && client.ready && typeof client.refreshPeerAccess === 'function') {
            void client.refreshPeerAccess().catch(() => {});
          }
          this.onAccessDeniedOrDisabled(targetLocalId, client, clientGen, errObj);
          if (this.alive && this.localId === targetLocalId && this.connection === client) {
            this.accessRevoked = true;
            this.accessRevokedDisabled = disabledError && !authError;
            this.clearProtectedDetail(
              this.accessRevokedDisabled
                ? '当前环境已关闭工作流功能，已清除本地缓存的运行详情。'
                : msg
            );
          }
        }
        return;
      }
      if (!this.alive || seq !== this.actionSeq || this.runId !== targetRunId || this.localId !== targetLocalId) {
        return;
      }
      if (this.connection !== client || client.generationValue() !== clientGen) return;
      if (!this.hasReadAccess()) {
        this.clearProtectedDetail(msg);
        return;
      }
      this.actionError = msg;
    } finally {
      if (this.alive && seq === this.actionSeq && this.runId === targetRunId && this.localId === targetLocalId) {
        this.acting = false;
        this.resuming = false;
      }
    }
  }

  private openCancelDialog(): void {
    if (!this.hasOperateAccess() || this.cancelling || this.resuming) return;
    this.cancelDialogError = '';
    this.cancelDialogOpen = true;
  }

  private async cancelRun(runId: string): Promise<void> {
    if (this.acting || !this.hasOperateAccess()) return;
    const client = this.connection;
    if (!client || !client.ready) {
      this.cancelDialogError = '当前环境尚未连接，无法取消运行。';
      return;
    }
    const targetRunId = this.runId;
    const targetLocalId = this.localId;
    if (runId === '' || runId !== targetRunId) return;
    const seq = ++this.actionSeq;
    const clientGen = client.generationValue();
    const trimmedReason = this.cancelReason.trim();
    this.acting = true;
    this.cancelling = true;
    this.cancelDialogError = '';
    this.actionError = '';
    this.actionNotice = '';
    try {
      await client.cancelWorkflowRun(runId, trimmedReason !== '' ? trimmedReason : undefined);
      if (!this.alive || seq !== this.actionSeq || this.runId !== targetRunId || this.localId !== targetLocalId) {
        return;
      }
      if (this.connection !== client || client.generationValue() !== clientGen) return;
      if (!this.hasReadAccess()) {
        this.clearProtectedDetail();
        return;
      }
      this.cancelDialogOpen = false;
      this.cancelReason = '';
      this.actionNotice = '已取消该工作流运行。';
      this.onRefreshList();
      void this.loadDetail(true);
    } catch (reason) {
      const errObj = reason as Object;
      const msg = formatWorkflowError(errObj, '取消运行失败');
      const authError = isWorkflowAuthorizationError(errObj);
      const disabledError = isWorkflowDisabledError(errObj);
      if (authError || disabledError) {
        if (client.generationValue() === clientGen) {
          if (authError && client.ready) {
            void client.refreshSessionAccess();
          }
          if (disabledError && client.ready && typeof client.refreshPeerAccess === 'function') {
            void client.refreshPeerAccess().catch(() => {});
          }
          this.onAccessDeniedOrDisabled(targetLocalId, client, clientGen, errObj);
          if (this.alive && this.localId === targetLocalId && this.connection === client) {
            this.accessRevoked = true;
            this.accessRevokedDisabled = disabledError && !authError;
            this.clearProtectedDetail(
              this.accessRevokedDisabled
                ? '当前环境已关闭工作流功能，已清除本地缓存的运行详情。'
                : msg
            );
          }
        }
        return;
      }
      if (!this.alive || seq !== this.actionSeq || this.runId !== targetRunId || this.localId !== targetLocalId) {
        return;
      }
      if (this.connection !== client || client.generationValue() !== clientGen) return;
      if (!this.hasReadAccess()) {
        this.clearProtectedDetail(msg);
        return;
      }
      this.cancelDialogError = msg;
    } finally {
      if (this.alive && seq === this.actionSeq && this.runId === targetRunId && this.localId === targetLocalId) {
        this.acting = false;
        this.cancelling = false;
      }
    }
  }

  private shouldShowRunResult(node: WorkflowRunNode, beats: WorkflowBeat[]): boolean {
    if (node.run.endedAt === null || node.run.status !== 'completed') return false;
    const resultLines = workflowResultLines(node.run.result);
    if (resultLines.length === 0) return false;
    let lastAsk: WorkflowBeat | undefined = undefined;
    for (let i = beats.length - 1; i >= 0; i -= 1) {
      if (beats[i].kind === 'ask' && beats[i].status === 'completed') {
        lastAsk = beats[i];
        break;
      }
    }
    const answered = lastAsk !== undefined ? workflowAnswer(lastAsk.result) : null;
    if (resultLines.length === 1 && answered !== null && resultLines[0].value === answered.choice) {
      return false;
    }
    return true;
  }

  private findChildNode(node: WorkflowRunNode, childRunId: string): WorkflowRunNode | undefined {
    for (let i = 0; i < node.children.length; i += 1) {
      if (node.children[i].run.runId === childRunId) return node.children[i];
    }
    return undefined;
  }

  private selectChildRun(runId: string): void {
    if (this.onSelectRun !== undefined) {
      this.onSelectRun(runId);
    } else {
      this.onOpenRun(runId);
    }
  }

  private stateOf(node: WorkflowRunNode): WorkflowRunStateView {
    return workflowRunState(node);
  }

  private quickTitle(quick: WorkflowQuickSteps): string {
    if (quick.steps.length === 0) return '快速步骤';
    if (quick.steps.length === 1) return quick.steps[0].name;
    if (quick.steps.length === 2) return quick.steps[0].name + ' · ' + quick.steps[1].name;
    return quick.steps[0].name + ' 等 ' + String(quick.steps.length) + ' 个快速步骤';
  }

  private togetherTone(row: WorkflowTogether): BadgeTone {
    let hasRunning = false;
    let hasFailed = false;
    for (let i = 0; i < row.beats.length; i += 1) {
      const b = row.beats[i];
      if (b.status === 'running' && b.kind === 'ask') return 'warning';
      if (b.status === 'running') hasRunning = true;
      if (b.status === 'failed') hasFailed = true;
    }
    if (hasRunning) return 'info';
    if (hasFailed) return 'danger';
    return 'success';
  }

  private togetherDurationText(row: WorkflowTogether): string {
    if (row.beats.length === 0) return '';
    let minStart = row.beats[0].startMs;
    let maxEnd = row.beats[0].endMs;
    for (let i = 0; i < row.beats.length; i += 1) {
      if (row.beats[i].status === 'running') return '并行进行中';
      if (row.beats[i].startMs < minStart) minStart = row.beats[i].startMs;
      if (row.beats[i].endMs > maxEnd) maxEnd = row.beats[i].endMs;
    }
    return workflowStepTime(Math.max(0, maxEnd - minStart));
  }

  @Builder
  factsList(facts: WorkflowAgentFact[]) {
    if (facts.length > 0) {
      Flex({ wrap: FlexWrap.Wrap }) {
        ForEach(
          facts,
          (fact: WorkflowAgentFact, index: number) => {
            Row({ space: 4 }) {
              Text(fact.label)
                .fontSize(FontSize.caption)
                .lineHeight(LineHeight.caption)
                .fontColor($r('app.color.muted'))
                .maxLines(1)
              Text(fact.value)
                .fontSize(FontSize.caption)
                .lineHeight(LineHeight.caption)
                .fontWeight(Weight.medium)
                .fontColor($r('app.color.ink'))
                .maxLines(2)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
            }
            .padding({ left: 8, right: 8, top: 3, bottom: 3 })
            .margin({ right: 6, bottom: 6 })
            .borderRadius(Radius.badge)
            .backgroundColor($r('app.color.control'))
            .alignItems(VerticalAlign.Center)
          },
          (fact: WorkflowAgentFact, index: number) => fact.label + ':' + fact.value + ':' + String(index)
        )
      }
      .width('100%')
    }
  }

  @Builder
  resultLinesView(lines: WorkflowResultLine[]) {
    if (lines.length > 0) {
      Column({ space: Space.xxs }) {
        this.factsList(extractFacts(lines))
        ForEach(
          extractPlainLines(lines),
          (line: string, index: number) => {
            Text(line)
              .fontSize(FontSize.callout)
              .lineHeight(LineHeight.callout)
              .fontColor($r('app.color.ink'))
              .width('100%')
          },
          (line: string, index: number) => String(index) + ':' + line.slice(0, 64)
        )
      }
      .width('100%')
      .alignItems(HorizontalAlign.Start)
    }
  }

  @Builder
  pauseCard() {
    if (this.activeNode !== undefined) {
      Column({ space: Space.xs }) {
        Row({ space: Space.xs }) {
          StatusBadge({ text: '已暂停', tone: 'danger' })
          if (this.activeNode.run.pauses > 1) {
            Text('累计暂停 ' + String(this.activeNode.run.pauses) + ' 次')
              .fontSize(FontSize.caption)
              .lineHeight(LineHeight.caption)
              .fontColor($r('app.color.muted'))
          }
        }
        .width('100%')
        .alignItems(VerticalAlign.Center)

        Text(this.activeNode.run.detail !== null && this.activeNode.run.detail.trim() !== ''
          ? this.activeNode.run.detail
          : '某个步骤执行失败，运行已暂停。')
          .fontSize(FontSize.callout)
          .lineHeight(LineHeight.callout)
          .fontColor($r('app.color.ink'))
          .width('100%')

        Text(
          this.activeNode.run.retired
            ? '该工作流版本已下线，无法继续恢复，需重新注册对应版本。'
            : this.activeNode.run.resumesAt !== null
              ? '将于 ' + formatIsoDisplay(this.activeNode.run.resumesAt) + ' 自动重试，也可以现在立即恢复。'
              : '当前等待你确认后恢复运行。'
        )
          .fontSize(FontSize.caption)
          .lineHeight(LineHeight.caption)
          .fontColor($r('app.color.muted'))
          .width('100%')

        AppButton({
          label: '立即恢复',
          kind: 'primary',
          fill: true,
          compact: true,
          loading: this.resuming,
          disabled: this.resuming || this.cancelling || !this.hasOperateAccess() || this.activeNode.run.retired,
          onTap: () => {
            if (this.activeNode !== undefined) {
              void this.resumeRun(this.activeNode.run.runId);
            }
          }
        })

        if (!this.hasOperateAccess()) {
          Text('当前连接仅可查看，无权恢复运行。')
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontColor($r('app.color.muted'))
            .width('100%')
        }
      }
      .width('100%')
      .padding(Space.md)
      .backgroundColor($r('app.color.danger_bg'))
      .border({ width: Sizes.hairline, color: $r('app.color.danger_border'), radius: Radius.card })
      .borderRadius(Radius.card)
      .alignItems(HorizontalAlign.Start)
    }
  }

  @Builder
  quickStepsCard(quick: WorkflowQuickSteps, rowIndex: number) {
    Column({ space: Space.xs }) {
      Row({ space: Space.xs }) {
        Row()
          .width(8)
          .height(8)
          .borderRadius(Radius.full)
          .backgroundColor($r('app.color.success'))
          .flexShrink(0)
        Text(this.quickTitle(quick))
          .fontSize(FontSize.callout)
          .lineHeight(LineHeight.callout)
          .fontWeight(Weight.medium)
          .fontColor($r('app.color.ink'))
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .layoutWeight(1)
        Text(workflowStepTime(Math.max(0, quick.endMs - quick.startMs)))
          .fontSize(FontSize.caption)
          .lineHeight(LineHeight.caption)
          .fontColor($r('app.color.muted'))
          .flexShrink(0)
        Image($r('app.media.ui_chevron_down'))
          .width(14)
          .height(14)
          .opacity(0.65)
          .rotate({ angle: this.expandedQuick[this.quickKey(quick, rowIndex)] === true ? 0 : -90 })
          .accessibilityLevel('no')
      }
      .width('100%')
      .constraintSize({ minHeight: 40 })
      .padding({ left: Space.sm, right: Space.sm, top: Space.xs, bottom: Space.xs })
      .alignItems(VerticalAlign.Center)
      .onClick(() => this.toggleQuick(this.quickKey(quick, rowIndex)))

      if (this.expandedQuick[this.quickKey(quick, rowIndex)] === true) {
        Column({ space: Space.xs }) {
          ForEach(
            quick.steps,
            (step: WorkflowStep, stepIndex: number) => {
              Column({ space: 4 }) {
                Row({ space: Space.xs }) {
                  Text(step.name)
                    .fontSize(FontSize.callout)
                    .lineHeight(LineHeight.callout)
                    .fontWeight(Weight.medium)
                    .fontColor($r('app.color.ink'))
                    .layoutWeight(1)
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                  if (step.endedAt !== null) {
                    Text(this.stepDurationLabel(step))
                      .fontSize(FontSize.caption)
                      .lineHeight(LineHeight.caption)
                      .fontColor($r('app.color.muted'))
                  }
                }
                .width('100%')
                if (step.detail !== null && step.detail.trim() !== '') {
                  Text(step.detail)
                    .fontSize(FontSize.caption)
                    .lineHeight(LineHeight.caption)
                    .fontColor($r('app.color.muted'))
                    .width('100%')
                }
                this.resultLinesView(workflowResultLines(step.result))
              }
              .width('100%')
              .padding({ left: Space.sm, right: Space.sm, top: Space.xs, bottom: Space.xs })
              .border({
                width: { top: Sizes.hairline },
                color: { top: $r('app.color.separator') }
              })
              .alignItems(HorizontalAlign.Start)
            },
            (step: WorkflowStep, stepIndex: number) => step.name + ':' + String(stepIndex) + ':' + step.startedAt
          )
        }
        .width('100%')
      }
    }
    .width('100%')
    .backgroundColor($r('app.color.card'))
    .border({ width: Sizes.hairline, color: $r('app.color.border'), radius: Radius.card })
    .borderRadius(Radius.card)
    .clip(true)
  }

  private quickKey(quick: WorkflowQuickSteps, rowIndex: number): string {
    const first = quick.steps.length > 0 ? quick.steps[0].name : 'q';
    return first + ':' + String(quick.startMs) + ':' + String(rowIndex);
  }

  private stepDurationLabel(step: WorkflowStep): string {
    const start = Date.parse(step.startedAt);
    const end = step.endedAt !== null ? Date.parse(step.endedAt) : start;
    if (!Number.isFinite(start) || !Number.isFinite(end)) return '';
    return workflowStepTime(Math.max(0, end - start));
  }

  @Builder
  agentBeatBody(beat: WorkflowBeat, beatKey: string) {
    Column({ space: Space.xs }) {
      if (this.agentSaidText(beat) !== null) {
        this.agentSaidBlock(this.agentSaidText(beat) as string, beatKey)
      }
      this.factsList(workflowAgentSummary({ result: beat.result, said: beat.said }).facts)
      if (beat.thread !== null) {
        this.agentThreadAction(beat.thread.threadId, beat.thread.environmentId || '')
      }
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }

  private agentSaidText(beat: WorkflowBeat): string | null {
    return workflowAgentSummary({ result: beat.result, said: beat.said }).said;
  }

  @Builder
  agentSaidBlock(said: string, beatKey: string) {
    Column({ space: 4 }) {
      Text(
        this.expandedSaid[beatKey] === true || workflowSaidStart(said, SAID_PREVIEW_LIMIT) === null
          ? stripMarkdownMarks(said)
          : stripMarkdownMarks(workflowSaidStart(said, SAID_PREVIEW_LIMIT) as string)
      )
        .fontSize(FontSize.callout)
        .lineHeight(LineHeight.callout)
        .fontColor($r('app.color.ink'))
        .width('100%')

      if (workflowSaidStart(said, SAID_PREVIEW_LIMIT) !== null) {
        Button({ type: ButtonType.Normal, stateEffect: true }) {
          Text(this.expandedSaid[beatKey] === true ? '收起' : '展开全文')
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontWeight(Weight.medium)
            .fontColor($r('app.color.primary_text'))
        }
        .backgroundColor(Color.Transparent)
        .padding({ top: 2, bottom: 2, left: 0, right: Space.xs })
        .onClick(() => this.toggleSaid(beatKey))
      }
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  agentThreadAction(threadId: string, remoteEnvId: string) {
    if (this.resolveThreadOpenMode(threadId, remoteEnvId) === 'direct') {
      AppButton({
        label: '查看智能体会话',
        kind: 'secondary',
        compact: true,
        onTap: () => this.onOpenThread(threadId, remoteEnvId)
      })
    } else if (this.resolveThreadOpenMode(threadId, remoteEnvId) === 'linked') {
      AppButton({
        label: '只读查看远端会话',
        kind: 'secondary',
        compact: true,
        onTap: () => this.onOpenThread(threadId, remoteEnvId)
      })
    } else {
      Text('该智能体会话当前无法在此设备直接打开')
        .fontSize(FontSize.caption)
        .lineHeight(LineHeight.caption)
        .fontColor($r('app.color.muted'))
    }
  }

  @Builder
  completedAskBody(beat: WorkflowBeat) {
    if (workflowAnswer(beat.result) !== null) {
      this.answerSummary(workflowAnswer(beat.result) as WorkflowAnswerView)
    } else if (workflowWithdrawal(beat.result) !== null) {
      this.withdrawalSummary(workflowWithdrawal(beat.result) as WorkflowWithdrawalView)
    } else {
      Text('无人回答该提问')
        .fontSize(FontSize.callout)
        .lineHeight(LineHeight.callout)
        .fontColor($r('app.color.muted'))
        .width('100%')
    }
  }

  @Builder
  answerSummary(ans: WorkflowAnswerView) {
    Column({ space: 4 }) {
      Text(ans.reason !== null ? '已选择：' + ans.choice + '（' + ans.reason + '）' : '已选择：' + ans.choice)
        .fontSize(FontSize.callout)
        .lineHeight(LineHeight.callout)
        .fontWeight(Weight.medium)
        .fontColor($r('app.color.ink'))
        .width('100%')

      Text(this.answerMetaLine(ans))
        .fontSize(FontSize.caption)
        .lineHeight(LineHeight.caption)
        .fontColor($r('app.color.muted'))
        .width('100%')
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }

  private answerMetaLine(ans: WorkflowAnswerView): string {
    const who = isOwnWorkflowAnswer(ans, this.sessionId)
      ? '由你回答'
      : (ans.answeredBy !== null ? '由 ' + ans.answeredBy + ' 回答' : '已回答');
    if (ans.answeredAt !== null) {
      const rel = relativeTime(ans.answeredAt, this.nowMs);
      if (rel !== '') return who + ' · ' + rel;
    }
    return who;
  }

  @Builder
  withdrawalSummary(wd: WorkflowWithdrawalView) {
    Text(
      wd.reason !== null
        ? '提问已撤回（撤回方：' + wd.by + '，原因：' + wd.reason + '）'
        : '提问已撤回（撤回方：' + wd.by + '）'
    )
      .fontSize(FontSize.callout)
      .lineHeight(LineHeight.callout)
      .fontColor($r('app.color.muted'))
      .width('100%')
  }

  @Builder
  childRunBody(node: WorkflowRunNode, childRun: WorkflowRun) {
    Column({ space: Space.xs }) {
      Text(childRun.title)
        .fontSize(FontSize.callout)
        .lineHeight(LineHeight.callout)
        .fontWeight(Weight.medium)
        .fontColor($r('app.color.ink'))
        .maxLines(2)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .width('100%')
      if (this.findChildNode(node, childRun.runId) !== undefined) {
        Text(workflowRunNow(this.findChildNode(node, childRun.runId) as WorkflowRunNode))
          .fontSize(FontSize.caption)
          .lineHeight(LineHeight.caption)
          .fontColor($r('app.color.muted'))
          .width('100%')
      }
      AppButton({
        label: '查看子工作流',
        kind: 'secondary',
        compact: true,
        onTap: () => this.selectChildRun(childRun.runId)
      })
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  renderQuestionCard(q: WorkflowQuestion, inline: boolean) {
    WorkflowQuestionCard({
      question: q,
      questionKey: this.draftKeyFor(q),
      canOperate: this.hasOperateAccess(),
      inline,
      nowMs: this.nowMs,
      questionDraftReasons: this.questionDraftReasons,
      questionDraftChoices: this.questionDraftChoices,
      questionSubmittingChoices: this.questionSubmittingChoices,
      questionSubmitErrors: this.questionSubmitErrors,
      questionReasonExpanded: this.questionReasonExpanded,
      draftVersion: this.draftVersion,
      resolveThreadOpenMode: (threadId: string, remoteEnvId: string) =>
        this.resolveThreadOpenMode(threadId, remoteEnvId),
      onOpenThread: (threadId: string, remoteEnvId: string) =>
        this.onOpenThread(threadId, remoteEnvId),
      onOpenExternalLink: (url: string) => this.onOpenExternalLink(url),
      onDraftChange: (choice: string, reason: string) => {
        this.updateQuestionDraft(this.draftEnvId(), q, choice, reason);
      },
      onExpandReason: () => {
        this.setQuestionReasonExpanded(this.draftEnvId(), q, true);
      },
      onClearSubmitError: () => {
        this.clearQuestionSubmitError(this.draftEnvId(), q);
      },
      onSubmitChoice: (choice: WorkflowQuestionChoice) => {
        void this.submitQuestionAnswer(q, choice);
      }
    })
  }

  @Builder
  beatCard(beat: WorkflowBeat, node: WorkflowRunNode, pausedAt: WorkflowBeat | null, keyPrefix: string) {
    Column({ space: Space.xs }) {
      Column({ space: Space.xs }) {
        Row({ space: Space.xs }) {
          Row()
            .width(8)
            .height(8)
            .borderRadius(Radius.full)
            .backgroundColor(beatDotColor(beat))
            .flexShrink(0)
          Text(beat.name)
            .fontSize(FontSize.body)
            .lineHeight(LineHeight.body)
            .fontWeight(Weight.medium)
            .fontColor($r('app.color.ink'))
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .layoutWeight(1)
          StatusBadge({
            text: beatKindLabel(beat.kind),
            tone: beatKindTone(beat.kind)
          })
        }
        .width('100%')
        .alignItems(VerticalAlign.Center)

        Row({ space: Space.xs }) {
          Text(
            beat.status === 'running'
              ? '开始于 ' + relativeTime(new Date(beat.startMs).toISOString(), this.nowMs)
              : '耗时 ' + workflowStepTime(Math.max(0, beat.endMs - beat.startMs))
          )
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontColor($r('app.color.muted'))
          if (beat.attempts > 1) {
            StatusBadge({ text: '第 ' + String(beat.attempts) + ' 次尝试', tone: 'neutral' })
          }
          Blank()
          Text(
            beat.status === 'running'
              ? (beat.kind === 'ask' ? '待处理' : '进行中')
              : beat.status === 'failed'
                ? '失败'
                : '已完成'
          )
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontWeight(Weight.medium)
            .fontColor(
              beat.status === 'failed'
                ? $r('app.color.danger')
                : beat.status === 'running'
                  ? (beat.kind === 'ask' ? $r('app.color.warning') : $r('app.color.primary_text'))
                  : $r('app.color.muted')
            )
        }
        .width('100%')
        .alignItems(VerticalAlign.Center)

        if (beat.kind === 'queue') {
          Text(beat.status === 'running'
            ? workflowQueueAheadText(beat.ahead)
            : (beat.detail !== null && beat.detail.trim() !== '' ? beat.detail : '已完成排队'))
            .fontSize(FontSize.callout)
            .lineHeight(LineHeight.callout)
            .fontColor($r('app.color.muted'))
            .width('100%')
        } else if (beat.kind === 'agent') {
          this.agentBeatBody(beat, keyPrefix + ':' + beat.name)
        } else if (beat.kind === 'run' && beat.childRun !== null) {
          this.childRunBody(node, beat.childRun)
        } else if (beat.kind === 'ask') {
          if (beat.status !== 'running') {
            this.completedAskBody(beat)
          } else if (this.questionForBeat(beat, node) === null) {
            Text('正在等待提问内容同步…')
              .fontSize(FontSize.callout)
              .lineHeight(LineHeight.callout)
              .fontColor($r('app.color.muted'))
              .width('100%')
          }
        } else if (beat.kind === 'sleep' || beat.kind === 'wait') {
          if (beat.detail !== null && beat.detail.trim() !== '') {
            Text(beat.detail)
              .fontSize(FontSize.callout)
              .lineHeight(LineHeight.callout)
              .fontColor($r('app.color.muted'))
              .width('100%')
          }
        } else {
          this.resultLinesView(workflowResultLines(beat.result))
        }

        if (beat.status === 'failed' && beat.detail !== null && beat.detail.trim() !== '') {
          Text(beat.detail)
            .fontSize(FontSize.callout)
            .lineHeight(LineHeight.callout)
            .fontColor($r('app.color.danger'))
            .width('100%')
            .padding(Space.xs)
            .backgroundColor($r('app.color.danger_bg'))
            .border({ width: Sizes.hairline, color: $r('app.color.danger_border'), radius: Radius.tool })
            .borderRadius(Radius.tool)
        }
      }
      .width('100%')
      .padding(Space.sm)
      .backgroundColor($r('app.color.card'))
      .border({ width: Sizes.hairline, color: $r('app.color.border'), radius: Radius.card })
      .borderRadius(Radius.card)
      .alignItems(HorizontalAlign.Start)

      if (this.questionForBeat(beat, node) !== null) {
        this.renderQuestionCard(this.questionForBeat(beat, node) as WorkflowQuestion, true)
      }

      if (this.isPausedBeat(pausedAt, beat)) {
        this.pauseCard()
      }
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  togetherGroup(group: WorkflowTogether, node: WorkflowRunNode, pausedAt: WorkflowBeat | null, rowIndex: number) {
    Column({ space: Space.xs }) {
      Row({ space: Space.xs }) {
        StatusBadge({ text: '并行 · ' + String(group.beats.length) + ' 个步骤', tone: this.togetherTone(group) })
        Blank()
        Text(this.togetherDurationText(group))
          .fontSize(FontSize.caption)
          .lineHeight(LineHeight.caption)
          .fontColor($r('app.color.muted'))
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      Column({ space: Space.xs }) {
        ForEach(
          group.beats,
          (beat: WorkflowBeat, beatIndex: number) => {
            this.beatCard(beat, node, pausedAt, 'par_' + String(rowIndex) + '_' + String(beatIndex))
          },
          (beat: WorkflowBeat, beatIndex: number) =>
            this.beatItemKey(node, 'par_' + String(rowIndex) + '_' + String(beatIndex), beat, pausedAt)
        )
      }
      .width('100%')
      .padding({ left: Space.sm })
      .border({
        width: { left: 2 },
        color: { left: $r('app.color.border') }
      })
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  runSummaryHeader() {
    if (this.activeNode !== undefined) {
      Column({ space: Space.xs }) {
        Row({ space: Space.xs }) {
          Text(this.activeNode.run.title)
            .fontSize(FontSize.headline)
            .lineHeight(LineHeight.headline)
            .fontWeight(Weight.bold)
            .fontColor($r('app.color.ink'))
            .layoutWeight(1)
          StatusBadge({
            text: this.stateOf(this.activeNode).word,
            tone: runBadgeTone(this.stateOf(this.activeNode).tone)
          })
        }
        .width('100%')
        .alignItems(VerticalAlign.Top)

        Row({ space: Space.xs }) {
          WorkflowChip({ name: this.activeNode.run.workflow })
          Text(this.activeNode.run.workflow + ' · 启动于 ' + relativeTime(this.activeNode.run.startedAt, this.nowMs))
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontColor($r('app.color.muted'))
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .layoutWeight(1)
        }
        .width('100%')
        .alignItems(VerticalAlign.Center)

        if (this.environmentLabel !== '') {
          Row({ space: 4 }) {
            Image($r('app.media.ui_env_desktop'))
              .width(12)
              .height(12)
              .opacity(0.65)
              .accessibilityLevel('no')
            Text(this.environmentLabel)
              .fontSize(FontSize.caption)
              .lineHeight(LineHeight.caption)
              .fontColor($r('app.color.muted'))
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
          }
          .alignItems(VerticalAlign.Center)
        }

        if (this.activeNode.run.subject !== undefined) {
          this.headerSubjectLink()
        }

        if (this.activeNode.run.progress !== undefined &&
          workflowRunProgressSummary(this.activeNode.run.progress) !== '') {
          Text(workflowRunProgressSummary(this.activeNode.run.progress))
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontColor(this.activeNode.run.progress.failed > 0 ? $r('app.color.danger') : $r('app.color.muted'))
            .width('100%')
        }
      }
      .width('100%')
      .padding(Space.md)
      .backgroundColor($r('app.color.card'))
      .borderRadius(Radius.card)
      .alignItems(HorizontalAlign.Start)
    }
  }

  @Builder
  headerSubjectLink() {
    if (this.activeNode !== undefined && this.activeNode.run.subject !== undefined) {
      Button({ type: ButtonType.Normal, stateEffect: true }) {
        Row({ space: 4 }) {
          Text(workflowSubjectLine(this.activeNode.run.subject))
            .fontSize(FontSize.callout)
            .lineHeight(LineHeight.callout)
            .fontWeight(Weight.medium)
            .fontColor($r('app.color.primary_text'))
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .constraintSize({ maxWidth: '92%' })
            .flexShrink(1)
          Image($r('app.media.ui_chevron_right'))
            .width(12)
            .height(12)
            .opacity(0.7)
            .flexShrink(0)
            .accessibilityLevel('no')
        }
        .constraintSize({ maxWidth: '100%' })
        .alignItems(VerticalAlign.Center)
      }
      .constraintSize({ maxWidth: '100%' })
      .clip(true)
      .backgroundColor($r('app.color.info_bg'))
      .borderRadius(Radius.badge)
      .padding({ left: Space.xs, right: Space.xs, top: 4, bottom: 4 })
      .onClick(() => {
        if (this.activeNode !== undefined && this.activeNode.run.subject !== undefined) {
          this.onOpenSubject(this.activeNode.run.subject);
        }
      })
    }
  }

  @Builder
  childrenCard() {
    if (this.activeNode !== undefined && this.activeNode.children.length > 0) {
      GroupCard({ title: '子工作流' }) {
        ForEach(
          this.activeNode.children,
          (child: WorkflowRunNode, index: number) => {
            Row({ space: Space.xs }) {
              WorkflowChip({ name: child.run.workflow })
              Column({ space: 2 }) {
                Row({ space: Space.xs }) {
                  Text(child.run.title)
                    .fontSize(FontSize.callout)
                    .lineHeight(LineHeight.callout)
                    .fontWeight(Weight.medium)
                    .fontColor($r('app.color.ink'))
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                    .layoutWeight(1)
                  StatusBadge({
                    text: this.stateOf(child).word,
                    tone: runBadgeTone(this.stateOf(child).tone)
                  })
                }
                .width('100%')
                .alignItems(VerticalAlign.Center)

                Text(
                  child.run.progress !== undefined && workflowRunProgressSummary(child.run.progress) !== ''
                    ? workflowRunProgressSummary(child.run.progress)
                    : workflowRunNow(child)
                )
                  .fontSize(FontSize.caption)
                  .lineHeight(LineHeight.caption)
                  .fontColor($r('app.color.muted'))
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                  .width('100%')
              }
              .layoutWeight(1)
              .alignItems(HorizontalAlign.Start)

              Image($r('app.media.ui_chevron_right'))
                .width(Sizes.chevron)
                .height(Sizes.chevron)
                .opacity(0.6)
                .accessibilityLevel('no')
            }
            .width('100%')
            .constraintSize({ minHeight: Sizes.formRowMin })
            .padding({ left: Space.md, right: Space.md, top: Space.xs, bottom: Space.xs })
            .border({
              width: { top: index === 0 ? 0 : Sizes.hairline },
              color: { top: $r('app.color.separator') }
            })
            .alignItems(VerticalAlign.Center)
            .onClick(() => this.selectChildRun(child.run.runId))
          },
          (child: WorkflowRunNode, index: number) =>
            child.run.runId + ':' + child.run.status + ':' + child.run.updatedAt + ':' +
              String(child.questions.length) + ':' + String(index)
        )
      }
    }
  }

  @Builder
  referencesCard() {
    if (this.detail !== undefined && this.detail.references.length > 0) {
      GroupCard({ title: '关联对象' }) {
        ForEach(
          this.detail.references,
          (ref: WorkflowRunReference, index: number) => {
            Row({ space: Space.xs }) {
              StatusBadge({ text: referenceKindLabel(ref.kind), tone: 'neutral' })
              Column({ space: 2 }) {
                Text(workflowSubjectLine(ref))
                  .fontSize(FontSize.callout)
                  .lineHeight(LineHeight.callout)
                  .fontWeight(Weight.medium)
                  .fontColor($r('app.color.ink'))
                  .maxLines(2)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                  .width('100%')
                if (this.referenceMetaLine(ref) !== '') {
                  Text(this.referenceMetaLine(ref))
                    .fontSize(FontSize.caption)
                    .lineHeight(LineHeight.caption)
                    .fontColor($r('app.color.muted'))
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                    .width('100%')
                }
              }
              .layoutWeight(1)
              .alignItems(HorizontalAlign.Start)
              Image($r('app.media.ui_chevron_right'))
                .width(Sizes.chevron)
                .height(Sizes.chevron)
                .opacity(0.6)
                .accessibilityLevel('no')
            }
            .width('100%')
            .constraintSize({ minHeight: Sizes.formRowMin })
            .padding({ left: Space.md, right: Space.md, top: Space.xs, bottom: Space.xs })
            .border({
              width: { top: index === 0 ? 0 : Sizes.hairline },
              color: { top: $r('app.color.separator') }
            })
            .alignItems(VerticalAlign.Center)
            .onClick(() => this.onOpenSubject(ref))
          },
          (ref: WorkflowRunReference, index: number) => this.referenceItemKey(ref, index)
        )
      }
    }
  }

  private referenceItemKey(ref: WorkflowRunReference, index: number): string {
    try {
      return JSON.stringify([
        index,
        ref.kind,
        ref.key,
        ref.title,
        ref.state,
        ref.origin,
        ref.steps,
        ref.url,
        ref.address
      ]);
    } catch (_) {
      return JSON.stringify([
        index,
        ref.kind,
        ref.key,
        ref.title,
        ref.state,
        ref.origin,
        ref.steps,
        ref.url
      ]);
    }
  }

  private referenceMetaLine(ref: WorkflowRunReference): string {
    const parts: string[] = [];
    if (ref.state !== null && ref.state.trim() !== '') {
      parts.push(ref.state.trim());
    }
    if (ref.origin === 'trigger') {
      parts.push('触发对象');
    } else if (ref.steps.length > 0) {
      parts.push('步骤：' + ref.steps.join('、'));
    }
    return parts.join(' · ');
  }

  @Builder
  runResultCard() {
    if (this.activeNode !== undefined && this.activeTimeline !== undefined &&
      this.shouldShowRunResult(this.activeNode, this.activeTimeline.beats)) {
      GroupCard({ title: '运行结果' }) {
        Column({ space: Space.xs }) {
          ForEach(
            [this.activeNode.run.runId + ':' + this.activeNode.run.updatedAt],
            (_key: string) => {
              this.resultLinesView(workflowResultLines(this.activeNode!.run.result))
            },
            (key: string) => key
          )
        }
        .width('100%')
        .padding(Space.md)
        .alignItems(HorizontalAlign.Start)
      }
    }
  }

  @Builder
  runTimelineSection() {
    if (this.activeNode !== undefined) {
      Column({ space: Space.sm }) {
        if (this.activeTimeline === undefined) {
          if (this.detailError !== '') {
            Column({ space: Space.xs }) {
              Text(this.detailError)
                .fontSize(FontSize.callout)
                .lineHeight(LineHeight.callout)
                .fontColor($r('app.color.danger'))
                .width('100%')
              Row() {
                AppButton({
                  label: '重试加载步骤',
                  kind: 'secondary',
                  compact: true,
                  onTap: () => {
                    void this.loadDetail(true);
                  }
                })
              }
              .width('100%')
            }
            .width('100%')
            .padding(Space.sm)
            .backgroundColor($r('app.color.danger_bg'))
            .border({ width: Sizes.hairline, color: $r('app.color.danger_border'), radius: Radius.card })
            .borderRadius(Radius.card)
          } else {
            Row({ space: Space.xs }) {
              LoadingProgress()
                .width(18)
                .height(18)
                .color($r('app.color.muted'))
              Text('正在加载步骤时间线…')
                .fontSize(FontSize.callout)
                .lineHeight(LineHeight.callout)
                .fontColor($r('app.color.muted'))
            }
            .width('100%')
            .padding(Space.md)
            .backgroundColor($r('app.color.card'))
            .borderRadius(Radius.card)
            .alignItems(VerticalAlign.Center)
          }

          if (this.activeNode.run.status === 'paused') {
            this.pauseCard()
          }

          ForEach(
            this.activeNode.questions,
            (q: WorkflowQuestion) => {
              this.renderQuestionCard(q, false)
            },
            (q: WorkflowQuestion) =>
              this.draftKeyFor(q) + ':' + (this.hasOperateAccess() ? 'op' : 'ro')
          )

          this.childrenCard()
        } else {
          if (this.detailError !== '') {
            Text('刷新步骤失败：' + this.detailError)
              .fontSize(FontSize.caption)
              .lineHeight(LineHeight.caption)
              .fontColor($r('app.color.danger'))
              .width('100%')
          }

          ForEach(
            this.activeTimeline.feed,
            (row: WorkflowFeedRow, rowIndex: number) => {
              if (row.kind === 'quick') {
                this.quickStepsCard(row as WorkflowQuickSteps, rowIndex)
              } else if (row.kind === 'together') {
                this.togetherGroup(
                  row as WorkflowTogether,
                  this.activeNode!,
                  this.activeTimeline!.pausedAt,
                  rowIndex
                )
              } else {
                this.beatCard(
                  row as WorkflowBeat,
                  this.activeNode!,
                  this.activeTimeline!.pausedAt,
                  'row_' + String(rowIndex)
                )
              }
            },
            (row: WorkflowFeedRow, rowIndex: number) =>
              this.feedRowKey(this.activeNode!, row, rowIndex, this.activeTimeline!.pausedAt)
          )

          ForEach(
            this.activeTimeline.looseQuestions,
            (q: WorkflowQuestion) => {
              this.renderQuestionCard(q, false)
            },
            (q: WorkflowQuestion) =>
              'loose:' + this.draftKeyFor(q) + ':' + (this.hasOperateAccess() ? 'op' : 'ro')
          )

          if (this.activeNode.run.status === 'paused' && this.activeTimeline.pausedAt === null) {
            this.pauseCard()
          }

          if (this.activeTimeline.feed.length === 0 && this.activeTimeline.looseQuestions.length === 0 &&
            this.activeNode.run.status !== 'paused' && this.activeNode.run.endedAt === null) {
            Text('该工作流刚刚启动，尚无已记录的步骤。')
              .fontSize(FontSize.callout)
              .lineHeight(LineHeight.callout)
              .fontColor($r('app.color.muted'))
              .width('100%')
              .padding(Space.md)
              .backgroundColor($r('app.color.card'))
              .borderRadius(Radius.card)
          }

          if (this.activeNode.run.endedAt !== null && this.activeNode.run.status !== 'completed') {
            Row({ space: Space.xs }) {
              StatusBadge({ text: endedStatusLabel(this.activeNode.run.status), tone: 'neutral' })
              if (this.activeNode.run.detail !== null && this.activeNode.run.detail.trim() !== '') {
                Text(this.activeNode.run.detail)
                  .fontSize(FontSize.callout)
                  .lineHeight(LineHeight.callout)
                  .fontColor($r('app.color.muted'))
                  .layoutWeight(1)
              }
            }
            .width('100%')
            .padding(Space.sm)
            .backgroundColor($r('app.color.card'))
            .borderRadius(Radius.card)
            .alignItems(VerticalAlign.Center)
          }

          this.runResultCard()
          this.childrenCard()
          this.referencesCard()
        }
      }
      .width('100%')
      .alignItems(HorizontalAlign.Start)
    }
  }

  private isPausedBeat(pausedAt: WorkflowBeat | null, beat: WorkflowBeat): boolean {
    return pausedAt !== null && pausedAt.name === beat.name && pausedAt.startMs === beat.startMs;
  }

  private beatItemKey(
    node: WorkflowRunNode,
    prefix: string,
    beat: WorkflowBeat,
    pausedAt: WorkflowBeat | null
  ): string {
    const targetRunId = node.run.runId;
    const pausedFlag = this.isPausedBeat(pausedAt, beat) ? ':paused' : '';
    if (beat.kind === 'ask' && beat.status === 'running') {
      const q = this.questionForBeat(beat, node);
      const askTag = q !== null ? q.askedAt : 'pending';
      return targetRunId + ':' + prefix + ':' + beat.name + ':ask:running:' + askTag + ':' +
        this.draftEnvId() + ':' + (this.hasOperateAccess() ? 'op' : 'ro') + pausedFlag;
    }
    if (beat.kind === 'ask') {
      const ans = workflowAnswer(beat.result);
      const wd = workflowWithdrawal(beat.result);
      const ansTag = ans !== null
        ? 'ans:' + ans.choice + ':' + (ans.answeredBy ?? '') + ':' + (ans.answeredAt ?? '')
        : (wd !== null ? 'wd:' + wd.by : 'none');
      return targetRunId + ':' + prefix + ':' + beat.name + ':ask:' + beat.status + ':' +
        ansTag + ':' + this.sessionId + ':' + String(beat.endMs) + pausedFlag;
    }
    if (beat.kind === 'run' && beat.childRun !== null) {
      const child = this.findChildNode(node, beat.childRun.runId);
      const childQ = child !== undefined ? String(child.questions.length) : '0';
      return targetRunId + ':' + prefix + ':' + beat.name + ':run:' + beat.status + ':' +
        beat.childRun.runId + ':' + beat.childRun.status + ':' + beat.childRun.updatedAt + ':' +
        childQ + pausedFlag;
    }
    const saidExpanded = this.expandedSaid[prefix + ':' + beat.name] === true ? '1' : '0';
    if (beat.status === 'running') {
      const saidLen = beat.said !== null ? String(beat.said.length) : '0';
      const threadTag = beat.thread !== null ? beat.thread.threadId : '';
      const aheadTag = beat.ahead !== undefined ? String(beat.ahead) : '';
      return targetRunId + ':' + prefix + ':' + beat.name + ':running:' +
        String(beat.attempts) + ':' + saidLen + ':' + threadTag + ':' + aheadTag + ':' +
        saidExpanded + pausedFlag;
    }
    return targetRunId + ':' + prefix + ':' + beat.name + ':' + beat.status + ':' +
      String(beat.attempts) + ':' + String(beat.endMs) + ':' + saidExpanded + pausedFlag;
  }

  private feedRowKey(
    node: WorkflowRunNode,
    row: WorkflowFeedRow,
    rowIndex: number,
    pausedAt: WorkflowBeat | null
  ): string {
    const targetRunId = node.run.runId;
    if (row.kind === 'quick') {
      const q = row as WorkflowQuickSteps;
      const expanded = this.expandedQuick[this.quickKey(q, rowIndex)] === true ? '1' : '0';
      return targetRunId + ':quick:' + String(rowIndex) + ':' + String(q.steps.length) + ':' +
        String(q.endMs) + ':' + expanded;
    }
    if (row.kind === 'together') {
      const t = row as WorkflowTogether;
      const parts: string[] = [];
      for (let i = 0; i < t.beats.length; i += 1) {
        parts.push(this.beatItemKey(node, 'par_' + String(rowIndex) + '_' + String(i), t.beats[i], pausedAt));
      }
      return targetRunId + ':together:' + String(rowIndex) + ':' + parts.join('|');
    }
    return this.beatItemKey(node, 'row_' + String(rowIndex), row as WorkflowBeat, pausedAt);
  }

  @Builder
  cancelConfirmModal() {
    Stack({ alignContent: Alignment.Center }) {
      Column()
        .width('100%')
        .height('100%')
        .backgroundColor($r('app.color.backdrop'))
        .onClick(() => {
          if (!this.cancelling) {
            this.cancelDialogOpen = false;
          }
        })

      Column({ space: Space.sm }) {
        Text('取消此工作流运行？')
          .fontSize(FontSize.headline)
          .lineHeight(LineHeight.headline)
          .fontWeight(Weight.semibold)
          .fontColor($r('app.color.ink'))
          .width('100%')

        Text('运行中的智能体将停止，取消后此运行无法恢复。')
          .fontSize(FontSize.callout)
          .lineHeight(LineHeight.callout)
          .fontColor($r('app.color.muted'))
          .width('100%')

        TextInput({
          placeholder: '取消原因（可选）',
          text: this.cancelReason
        })
          .width('100%')
          .height(42)
          .fontSize(FontSize.body)
          .fontColor($r('app.color.ink'))
          .placeholderColor($r('app.color.placeholder'))
          .backgroundColor($r('app.color.input_bg'))
          .border({ width: Sizes.hairline, color: $r('app.color.input_border'), radius: Radius.tool })
          .borderRadius(Radius.tool)
          .padding({ left: Space.sm, right: Space.sm })
          .enabled(!this.cancelling)
          .onChange((val: string) => {
            this.cancelReason = val;
          })

        if (this.cancelDialogError !== '') {
          Text(this.cancelDialogError)
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontColor($r('app.color.danger'))
            .width('100%')
        }

        Row({ space: Space.xs }) {
          Column() {
            AppButton({
              label: '继续运行',
              kind: 'secondary',
              fill: true,
              compact: true,
              disabled: this.cancelling,
              onTap: () => {
                this.cancelDialogOpen = false;
              }
            })
          }
          .layoutWeight(1)

          Column() {
            AppButton({
              label: '确认取消',
              kind: 'danger',
              fill: true,
              compact: true,
              loading: this.cancelling,
              disabled: this.cancelling || !this.hasOperateAccess(),
              onTap: () => {
                void this.cancelRun(this.runId);
              }
            })
          }
          .layoutWeight(1)
        }
        .width('100%')
        .padding({ top: Space.xxs })
      }
      .width('88%')
      .constraintSize({ maxWidth: 400 })
      .padding(Space.md)
      .backgroundColor($r('app.color.card'))
      .border({ width: Sizes.hairline, color: $r('app.color.border'), radius: Radius.card })
      .borderRadius(Radius.card)
      .alignItems(HorizontalAlign.Start)
    }
    .width('100%')
    .height('100%')
  }

  @Builder
  restrictedBody() {
    Column({ space: 0 }) {
      TopBar({
        title: '工作流详情',
        subtitle: this.environmentLabel,
        showBack: true,
        backLabel: '返回',
        onBack: () => this.onBack()
      })

      Column({ space: Space.md }) {
        Column({ space: Space.md }) {
          Row() {
            Image($r('app.media.proj_icon_workflow'))
              .width(24)
              .height(24)
              .objectFit(ImageFit.Contain)
              .accessibilityLevel('no')
          }
          .width(48)
          .height(48)
          .borderRadius(Radius.card)
          .backgroundColor($r('app.color.control'))
          .justifyContent(FlexAlign.Center)
          .alignItems(VerticalAlign.Center)

          Column({ space: Space.xs }) {
            Text(this.accessRestrictionTitle())
              .fontSize(FontSize.headline)
              .lineHeight(LineHeight.headline)
              .fontWeight(Weight.bold)
              .fontColor($r('app.color.ink'))
              .textAlign(TextAlign.Center)
            Text(this.detailError !== '' ? this.detailError : this.accessRestrictionMessage())
              .fontSize(FontSize.callout)
              .lineHeight(LineHeight.callout)
              .fontColor($r('app.color.muted'))
              .textAlign(TextAlign.Center)
          }
          .width('100%')
          .alignItems(HorizontalAlign.Center)

          AppButton({
            label: '返回',
            kind: 'primary',
            compact: true,
            onTap: () => this.onBack()
          })
        }
        .width('100%')
        .padding({ left: Space.lg, right: Space.lg, top: Space.xl, bottom: Space.xl })
        .backgroundColor($r('app.color.card'))
        .borderRadius(Radius.card)
        .alignItems(HorizontalAlign.Center)
      }
      .width('100%')
      .layoutWeight(1)
      .padding(Space.page)
      .justifyContent(FlexAlign.Center)
      .alignItems(HorizontalAlign.Center)
    }
    .width('100%')
    .height('100%')
  }

  @Builder
  mainBody() {
    Column({ space: 0 }) {
      TopBar({
        title: this.activeNode !== undefined ? this.activeNode.run.workflow : '工作流详情',
        subtitle: this.environmentLabel,
        showBack: true,
        backLabel: '返回',
        onBack: () => this.onBack()
      }) {
        if (this.activeNode !== undefined && this.activeNode.run.endedAt === null && this.hasOperateAccess()) {
          AppButton({
            label: '取消运行',
            kind: 'text',
            compact: true,
            disabled: this.cancelling || this.resuming,
            onTap: () => this.openCancelDialog()
          })
        }
        AppButton({
          label: '刷新',
          kind: 'text',
          compact: true,
          disabled: this.detailLoading,
          onTap: () => {
            this.onRefreshList();
            void this.loadDetail(true);
          }
        })
      }

      if (this.activeNode === undefined) {
        Column({ space: Space.sm }) {
          if (this.detailLoading) {
            LoadingProgress()
              .width(24)
              .height(24)
              .color($r('app.color.muted'))
            Text('正在加载工作流运行…')
              .fontSize(FontSize.callout)
              .lineHeight(LineHeight.callout)
              .fontColor($r('app.color.muted'))
          } else {
            Text(this.detailError !== '' ? '无法加载工作流运行' : '未在列表中找到此运行')
              .fontSize(FontSize.headline)
              .lineHeight(LineHeight.headline)
              .fontWeight(Weight.semibold)
              .fontColor($r('app.color.ink'))
            Text(this.detailError !== '' ? this.detailError : '该运行可能已超出服务端保留的历史范围。')
              .fontSize(FontSize.callout)
              .lineHeight(LineHeight.callout)
              .fontColor($r('app.color.muted'))
              .textAlign(TextAlign.Center)
            AppButton({
              label: '重新加载',
              kind: 'secondary',
              compact: true,
              onTap: () => {
                this.onRefreshList();
                void this.loadDetail(true);
              }
            })
          }
        }
        .width('100%')
        .layoutWeight(1)
        .padding(Space.lg)
        .justifyContent(FlexAlign.Center)
        .alignItems(HorizontalAlign.Center)
      } else {
        Scroll() {
          Column({ space: Space.sm }) {
            this.runSummaryHeader()

            if (this.actionError !== '') {
              Text(this.actionError)
                .fontSize(FontSize.callout)
                .lineHeight(LineHeight.callout)
                .fontColor($r('app.color.danger'))
                .width('100%')
                .padding(Space.sm)
                .backgroundColor($r('app.color.danger_bg'))
                .border({ width: Sizes.hairline, color: $r('app.color.danger_border'), radius: Radius.tool })
                .borderRadius(Radius.tool)
            }

            if (this.actionNotice !== '') {
              Text(this.actionNotice)
                .fontSize(FontSize.callout)
                .lineHeight(LineHeight.callout)
                .fontColor($r('app.color.primary_text'))
                .width('100%')
                .padding(Space.sm)
                .backgroundColor($r('app.color.info_bg'))
                .borderRadius(Radius.tool)
            }

            this.runTimelineSection()

            if (this.activeNode.run.endedAt === null && this.hasOperateAccess()) {
              Row() {
                AppButton({
                  label: '取消运行',
                  kind: 'danger',
                  fill: true,
                  compact: true,
                  disabled: this.cancelling || this.resuming,
                  onTap: () => this.openCancelDialog()
                })
              }
              .width('100%')
              .padding({ top: Space.xs })
            }
          }
          .width('100%')
          .alignItems(HorizontalAlign.Start)
          .padding({ left: Space.page, right: Space.page, top: Space.xs, bottom: Space.xl })
        }
        .width('100%')
        .layoutWeight(1)
        .scrollBar(BarState.Off)
        .align(Alignment.TopStart)
        .clipContent(ContentClipMode.SAFE_AREA)
        .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.BOTTOM])
      }
    }
    .width('100%')
    .height('100%')
    .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.BOTTOM])
  }

  build() {
    Stack({ alignContent: Alignment.TopStart }) {
      if (!this.hasReadAccess() || this.accessRevoked) {
        this.restrictedBody()
      } else {
        this.mainBody()
        if (this.cancelDialogOpen && this.hasOperateAccess() && this.runId !== '') {
          this.cancelConfirmModal()
        }
      }
    }
    .width('100%')
    .height('100%')
    .backgroundColor($r('app.color.group'))
    .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
    .foregroundColor($r('app.color.ink'))
    .opacity(1)
  }
}
