import { client, T3Client } from '../services/T3Client';
import {
  ActionCard,
  ApprovalChoice,
  ApprovalPushHookRow,
  ApprovalTextPart,
  ApprovalTextScan,
  PUSH_HOOKS_APPROVAL_QUESTION,
  Question,
  QuestionDisplay,
  QuestionOption,
  SecretField,
  answerSelected,
  approvalTextParts,
  effectiveQuestionMinSelections,
  inputAnswers,
  isQuestionAnswerValid,
  pushHooksApprovalRows,
  questionDisplays,
  questionSelectionCount,
  redactUrlForStatus,
  secretRequestErrorMessage,
  secretValuesFromMap
} from '../protocol/Core';
import { AttachmentPicker } from '../services/AttachmentPicker';
import { DraftAttachment } from '../protocol/R4';
import { common } from '@kit.AbilityKit';
import { FontSize, LineHeight, Opacity, Radius, Sizes, Space, Weight } from '../common/Theme';
import { AppButton } from './ui/AppButton';
import { StatusBadge } from './ui/StatusBadge';

@Component
export struct RequestCard {
  connection: T3Client = client;
  @StorageLink('t3Foreground') @Watch('clearPrivateInput') foreground: boolean = true;
  private clearPrivateInput(): void {
    if (!this.foreground) {
      this.secretValue = '';
      this.secretValues = new Map();
      this.secretVisible = false;
      this.fieldVisible = new Map();
      this.answers = new Map();
      this.customAnswers = new Map();
      this.optionOriginQuestions = new Set();
    }
  }
  @Prop card: ActionCard;
  @Prop @Watch('onSecretReferencePermissionChanged') canUseSecretReferences: boolean = false;
  @State secretValue: string = '';
  @State secretValues: Map<string, string> = new Map();
  @State secretVisible: boolean = false;
  @State fieldVisible: Map<string, boolean> = new Map();
  @State answers: Map<string, Object> = new Map();
  @State customAnswers: Map<string, string> = new Map();
  @State busy: boolean = false;
  @State status: string = '';
  @State submitted: boolean = false;
  @State referenceMode: boolean = false;
  @State referenceProvider: string = '';
  @State referencePath: string = '';
  @State attachments: Map<string, DraftAttachment[]> = new Map();
  @State uploadBusy: string = '';
  private picker: AttachmentPicker | undefined = undefined;
  private headScroller: Scroller = new Scroller();
  private tailScroller: Scroller = new Scroller();
  private tailScrolledCardId: string = '';
  private alive: boolean = false;
  private syncedQuestionsSig: string = '';
  private optionOriginQuestions: Set<string> = new Set();

  aboutToDisappear(): void {
    this.alive = false;
    this.secretValue = '';
    this.secretValues = new Map();
    this.secretVisible = false;
    this.fieldVisible = new Map();
    this.answers = new Map();
    this.customAnswers = new Map();
    this.optionOriginQuestions = new Set();
    this.tailScrolledCardId = '';
    this.syncedQuestionsSig = '';
  }
  aboutToAppear(): void {
    this.alive = true;
    this.reconcileQuestionAnswers();
    this.syncedQuestionsSig = this.questionSchemaSignature();
  }

  private currentQuestionDisplays(): QuestionDisplay[] {
    const sig = this.questionSchemaSignature();
    if (sig !== this.syncedQuestionsSig) {
      this.syncedQuestionsSig = sig;
      Promise.resolve().then(() => {
        if (this.alive) {
          this.reconcileQuestionAnswers();
        }
      });
    }
    return questionDisplays(this.card.questions);
  }

  private choose(q: Question, value: string): void {
    this.reconcileQuestionAnswers();
    const allowed = this.allowedOptionValuesOf(q);
    if (allowed.length === 0 || !allowed.includes(value)) {
      return;
    }
    this.markOptionOriginQuestion(q.id);
    const combineCustomWithMulti = q.multi && effectiveQuestionMinSelections(q) > 1;
    if (!combineCustomWithMulti) {
      if (q.custom === false) {
        if (this.customAnswers.has(q.id)) {
          this.customAnswers.delete(q.id);
          this.customAnswers = new Map(this.customAnswers);
        }
      } else if (q.initial) {
        this.customAnswers.set(q.id, '');
        this.customAnswers = new Map(this.customAnswers);
      } else if (this.customAnswers.has(q.id)) {
        this.customAnswers.delete(q.id);
        this.customAnswers = new Map(this.customAnswers);
      }
    }
    if (q.multi) {
      const values = this.sanitizedOptionSelectionsOf(q);
      if (values.includes(value)) {
        const nextValues = values.filter((v: string) => v !== value);
        if (nextValues.length > 0) this.answers.set(q.id, nextValues);
        else this.answers.delete(q.id);
      } else {
        const max = this.questionMaxSelectionsOf(q);
        const currentCount = this.questionSelectionCountOf(q);
        if (max > 0 && currentCount >= max) {
          this.status = '最多选择 ' + max + ' 项';
          return;
        }
        this.answers.set(q.id, values.concat(value));
      }
    } else {
      this.answers.set(q.id, value);
    }
    this.answers = new Map(this.answers);
    if (!this.submitted && this.status) {
      this.status = '';
    }
  }

  private selected(q: Question, value: string): boolean {
    const sanitized = this.sanitizedAnswerValueOf(q);
    if (q.multi && effectiveQuestionMinSelections(q) > 1) {
      return answerSelected(sanitized, value);
    }
    const custom = this.customText(q);
    return !custom.trim() && answerSelected(sanitized, value);
  }

  private customText(q: Question): string {
    return this.effectiveCustomTextOf(q);
  }

  private hasCustomText(q: Question): boolean {
    return this.customText(q).trim().length > 0;
  }

  private hasSelectedOption(q: Question): boolean {
    return this.sanitizedOptionSelectionsOf(q).length > 0;
  }

  private questionValid(q: Question): boolean {
    const sanitized = this.sanitizedAnswerValueOf(q);
    const custom = this.customText(q);
    const attachCount = q.custom === false ? 0 : this.questionAttachments(q.id).length;
    const count = questionSelectionCount(q, sanitized, custom, attachCount);
    const max = this.questionMaxSelectionsOf(q);
    if (max > 0 && count > max) return false;
    return isQuestionAnswerValid(q, sanitized, custom, attachCount);
  }

  private questionAnswered(q: Question): boolean {
    const sanitized = this.sanitizedAnswerValueOf(q);
    const custom = this.customText(q);
    const attachCount = q.custom === false ? 0 : this.questionAttachments(q.id).length;
    const count = questionSelectionCount(q, sanitized, custom, attachCount);
    return count > 0 && this.questionValid(q);
  }

  private questionMinHint(q: Question): string {
    const sanitized = this.sanitizedAnswerValueOf(q);
    const custom = this.customText(q);
    const attachCount = q.custom === false ? 0 : this.questionAttachments(q.id).length;
    const count = questionSelectionCount(q, sanitized, custom, attachCount);
    const max = this.questionMaxSelectionsOf(q);
    if (max > 0 && count > max) {
      return '最多选择 ' + max + ' 项（已选 ' + count + '/' + max + '）';
    }
    if (!q.multi) return '';
    const min = effectiveQuestionMinSelections(q);
    if (min <= 1) return '';
    if (count >= min) return '';
    return '至少选择 ' + min + ' 项' + (count > 0 ? '（已选 ' + count + '/' + min + '）' : '');
  }

  private requiredProgress(): number[] {
    let total = 0;
    let answered = 0;
    for (const q of this.card.questions) {
      if (q.required) {
        total++;
        if (this.questionAnswered(q)) answered++;
      }
    }
    return [answered, total];
  }

  private allRequiredAnswered(): boolean {
    const counts = this.requiredProgress();
    if (counts[0] < counts[1]) return false;
    for (const q of this.card.questions) {
      if (!this.questionValid(q)) return false;
    }
    return true;
  }

  private progressBadgeText(displays: QuestionDisplay[]): string {
    const counts = this.requiredProgress();
    if (counts[1] > 0) {
      return counts[0] >= counts[1] ? '已全部回答' : counts[0] + '/' + counts[1] + ' 已答';
    }
    const primaryCount = displays.filter((item: QuestionDisplay) => !item.companion).length;
    return primaryCount > 0 ? '共 ' + primaryCount + ' 项' : '';
  }

  private statusColorOf(): ResourceColor {
    if (this.submitted) return $r('app.color.success');
    return $r('app.color.danger');
  }

  @Builder
  private approvalBodyParts(parts: ApprovalTextPart[], fontSize: number, lineHeight: string,
    color: ResourceColor, weight: number) {
    Text() {
      ForEach(parts, (part: ApprovalTextPart, idx: number) => {
        Span(part.text)
          .fontColor(part.named ? $r('app.color.warning') : color)
          .fontWeight(part.named ? Weight.semibold : weight)
      }, (part: ApprovalTextPart, idx: number) => idx + ':' + (part.named ? 'n' : 'p') + ':' + part.text.length)
    }
    .fontSize(fontSize)
    .lineHeight(lineHeight)
    .fontWeight(weight)
    .fontColor(color)
    .width('100%')
  }

  @Builder
  private approvalMonoParts(parts: ApprovalTextPart[]) {
    Text() {
      ForEach(parts, (part: ApprovalTextPart, idx: number) => {
        Span(part.text)
          .fontColor(part.named ? $r('app.color.warning') : $r('app.color.ink'))
      }, (part: ApprovalTextPart, idx: number) => idx + ':' + (part.named ? 'n' : 'p') + ':' + part.text.length)
    }
    .fontSize(FontSize.mono)
    .lineHeight(LineHeight.mono)
    .fontFamily('monospace')
    .fontColor($r('app.color.ink'))
    .wordBreak(WordBreak.BREAK_ALL)
    .copyOption(CopyOptions.LocalDevice)
    .width('100%')
  }

  @Builder
  private approvalDetailBlock(scan: ApprovalTextScan) {
    if (scan.hiddenLength > 0) {
      Scroll(this.headScroller) {
        this.approvalMonoParts(scan.parts)
      }
      .width('100%')
      .constraintSize({ maxHeight: 160 })
      .scrollable(ScrollDirection.Vertical)
      .align(Alignment.TopStart)
      .padding(Space.xs)
      .backgroundColor($r('app.color.card'))
      .borderRadius(Radius.tool)
      .border({ width: Sizes.hairline, color: $r('app.color.border_subtle') })
      .nestedScroll({
        scrollForward: NestedScrollMode.SELF_FIRST,
        scrollBackward: NestedScrollMode.SELF_FIRST
      })
      Text('… 中间已隐藏 ' + scan.hiddenLength + ' 个字符（UTF-16 单元），末尾内容如下：')
        .fontSize(FontSize.caption)
        .lineHeight(LineHeight.caption)
        .fontWeight(Weight.medium)
        .fontColor($r('app.color.warning'))
        .width('100%')
      if (scan.tail.length > 0) {
        Scroll(this.tailScroller) {
          this.approvalMonoParts(scan.tail)
        }
        .width('100%')
        .constraintSize({ maxHeight: 160 })
        .scrollable(ScrollDirection.Vertical)
        .align(Alignment.TopStart)
        .padding(Space.xs)
        .backgroundColor($r('app.color.card'))
        .borderRadius(Radius.tool)
        .border({ width: Sizes.hairline, color: $r('app.color.border_subtle') })
        .nestedScroll({
          scrollForward: NestedScrollMode.SELF_FIRST,
          scrollBackward: NestedScrollMode.SELF_FIRST
        })
        .onAreaChange((_oldArea: Area, _newArea: Area) => {
          if (this.tailScrolledCardId !== this.card.id) {
            this.tailScrolledCardId = this.card.id;
            this.tailScroller.scrollEdge(Edge.Bottom);
          }
        })
      }
    } else {
      Scroll(this.headScroller) {
        this.approvalMonoParts(scan.parts)
      }
      .width('100%')
      .constraintSize({ maxHeight: 240 })
      .scrollable(ScrollDirection.Vertical)
      .align(Alignment.TopStart)
      .padding(Space.xs)
      .backgroundColor($r('app.color.card'))
      .borderRadius(Radius.tool)
      .border({ width: Sizes.hairline, color: $r('app.color.border_subtle') })
      .nestedScroll({
        scrollForward: NestedScrollMode.SELF_FIRST,
        scrollBackward: NestedScrollMode.SELF_FIRST
      })
    }
  }

  @Builder
  private approvalPushHookCode(scan: ApprovalTextScan) {
    if (scan.hiddenLength > 0) {
      Column({ space: Space.xxs }) {
        Scroll() {
          this.approvalMonoParts(scan.parts)
        }
        .width('100%')
        .constraintSize({ maxHeight: 120 })
        .scrollable(ScrollDirection.Vertical)
        .align(Alignment.TopStart)
        .nestedScroll({
          scrollForward: NestedScrollMode.SELF_FIRST,
          scrollBackward: NestedScrollMode.SELF_FIRST
        })
        Text('… 中间已隐藏 ' + scan.hiddenLength + ' 个字符（UTF-16 单元），末尾内容如下：')
          .fontSize(FontSize.caption)
          .lineHeight(LineHeight.caption)
          .fontWeight(Weight.medium)
          .fontColor($r('app.color.warning'))
          .width('100%')
        if (scan.tail.length > 0) {
          Scroll() {
            this.approvalMonoParts(scan.tail)
          }
          .width('100%')
          .constraintSize({ maxHeight: 120 })
          .scrollable(ScrollDirection.Vertical)
          .align(Alignment.TopStart)
          .nestedScroll({
            scrollForward: NestedScrollMode.SELF_FIRST,
            scrollBackward: NestedScrollMode.SELF_FIRST
          })
        }
      }
      .width('100%')
      .padding(Space.xs)
      .backgroundColor($r('app.color.card'))
      .borderRadius(Radius.tool)
      .border({ width: Sizes.hairline, color: $r('app.color.border_subtle') })
    } else {
      Scroll() {
        this.approvalMonoParts(scan.parts)
      }
      .width('100%')
      .constraintSize({ maxHeight: 160 })
      .scrollable(ScrollDirection.Vertical)
      .align(Alignment.TopStart)
      .padding(Space.xs)
      .backgroundColor($r('app.color.card'))
      .borderRadius(Radius.tool)
      .border({ width: Sizes.hairline, color: $r('app.color.border_subtle') })
      .nestedScroll({
        scrollForward: NestedScrollMode.SELF_FIRST,
        scrollBackward: NestedScrollMode.SELF_FIRST
      })
    }
  }

  @Builder
  private approvalPushHookRow(row: ApprovalPushHookRow) {
    Column({ space: 4 }) {
      Text(row.label)
        .fontSize(FontSize.caption)
        .lineHeight(LineHeight.caption)
        .fontWeight(Weight.medium)
        .fontColor($r('app.color.muted'))
        .width('100%')
      if (row.name !== undefined && row.name.length > 0) {
        this.approvalBodyParts(approvalTextParts(row.name).parts, FontSize.callout, LineHeight.callout,
          $r('app.color.ink'), Weight.medium)
      }
      this.approvalPushHookCode(approvalTextParts(row.code))
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }

  private finalAnswers(): Record<string, Object> {
    const result: Record<string, Object> = {};
    if (!this.card || !Array.isArray(this.card.questions)) return result;
    for (const q of this.card.questions) {
      const allowCustom = q.custom !== false;
      const effectiveCustom = this.effectiveCustomTextOf(q);
      const trimmedCustom = allowCustom ? effectiveCustom.trim() : '';
      const selected = this.sanitizedOptionSelectionsOf(q);
      if (q.multi) {
        const min = this.questionMinSelectionsOf(q);
        if (min > 1 && selected.length > 0) {
          const combined = selected.slice();
          if (trimmedCustom.length > 0 && !combined.includes(trimmedCustom)) {
            combined.push(trimmedCustom);
          }
          result[q.id] = combined;
        } else if (trimmedCustom.length > 0) {
          result[q.id] = effectiveCustom;
        } else if (selected.length > 0) {
          result[q.id] = selected;
        }
      } else if (trimmedCustom.length > 0) {
        result[q.id] = effectiveCustom;
      } else if (selected.length > 0) {
        result[q.id] = selected[0];
      }
    }
    return result;
  }

  private allowedOptionValuesOf(q: Question): string[] {
    const allowed: string[] = [];
    const seen = new Set<string>();
    const pushValue = (value: string): void => {
      if (value.trim().length > 0 && !seen.has(value)) {
        seen.add(value);
        allowed.push(value);
      }
    };
    if (Array.isArray(q.optionItems) && q.optionItems.length > 0) {
      for (let i = 0; i < q.optionItems.length; i += 1) {
        const opt = q.optionItems[i];
        if (typeof opt.value === 'string') {
          pushValue(opt.value);
        } else if (typeof opt.label === 'string') {
          pushValue(opt.label);
        }
      }
      return allowed;
    }
    if (Array.isArray(q.values) && q.values.length > 0) {
      for (let i = 0; i < q.values.length; i += 1) {
        const val = q.values[i];
        if (typeof val === 'string') {
          pushValue(val);
        }
      }
      return allowed;
    }
    if (Array.isArray(q.options) && q.options.length > 0) {
      for (let i = 0; i < q.options.length; i += 1) {
        const val = q.options[i];
        if (typeof val === 'string') {
          pushValue(val);
        }
      }
      return allowed;
    }
    return allowed;
  }

  private questionSchemaSignature(): string {
    if (!this.card || !Array.isArray(this.card.questions)) return '';
    const parts: string[] = [this.card.id || ''];
    for (let i = 0; i < this.card.questions.length; i += 1) {
      const q = this.card.questions[i];
      const allowed = this.allowedOptionValuesOf(q);
      parts.push(JSON.stringify([
        q.id,
        q.multi === true,
        q.required !== false,
        q.custom !== false,
        this.questionMinSelectionsOf(q),
        this.questionMaxSelectionsOf(q),
        q.initial || '',
        allowed
      ]));
    }
    return parts.join('\0');
  }

  private effectiveCustomTextOf(q: Question): string {
    if (q.custom === false) return '';
    const rawCustom = this.customAnswers ? this.customAnswers.get(q.id) : undefined;
    if (rawCustom !== undefined) return rawCustom;
    return typeof q.initial === 'string' ? q.initial : '';
  }

  private questionDeclaresOptionsSchema(q: Question): boolean {
    return Array.isArray(q.optionItems) || Array.isArray(q.options) || Array.isArray(q.values);
  }

  private isOptionOriginQuestion(qId: string): boolean {
    return this.optionOriginQuestions !== undefined && this.optionOriginQuestions.has(qId);
  }

  private markOptionOriginQuestion(qId: string): void {
    if (this.optionOriginQuestions === undefined) {
      this.optionOriginQuestions = new Set<string>();
    }
    this.optionOriginQuestions.add(qId);
  }

  private sanitizedOptionSelectionsOf(q: Question): string[] {
    const rawAnswer = this.answers ? this.answers.get(q.id) : undefined;
    if (rawAnswer === undefined) return [];
    const allowed = this.allowedOptionValuesOf(q);
    const hasOptions = allowed.length > 0;
    const declaresOptionsSchema = this.questionDeclaresOptionsSchema(q);
    // Preset option selections in `this.answers` must NEVER be promoted into free-form custom
    // answers when a question's options are removed (options: []), even if custom input is allowed.
    // Manual custom answers live exclusively in `this.customAnswers` / `q.initial`.
    // Only legacy untyped stubs with no options schema at all and no prior option origin keep
    // free-form `this.answers` values for backward compatibility.
    const allowLegacyFreeformStub =
      !declaresOptionsSchema && !this.isOptionOriginQuestion(q.id) && q.custom !== false;
    if (!hasOptions && !allowLegacyFreeformStub) {
      return [];
    }
    const allowedSet = new Set<string>(allowed);
    const candidates: string[] = [];
    if (Array.isArray(rawAnswer)) {
      for (const entry of rawAnswer as Object[]) {
        if (typeof entry === 'string') {
          candidates.push(entry);
        }
      }
    } else if (typeof rawAnswer === 'string') {
      candidates.push(rawAnswer);
    }
    const valid: string[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < candidates.length; i += 1) {
      const entry = candidates[i];
      const trimmed = entry.trim();
      if (trimmed.length === 0) continue;
      if (hasOptions) {
        if (!allowedSet.has(entry)) continue;
        if (!seen.has(entry)) {
          seen.add(entry);
          valid.push(entry);
        }
      } else {
        if (!seen.has(trimmed)) {
          seen.add(trimmed);
          valid.push(entry);
        }
      }
    }
    if (!q.multi && valid.length > 1) {
      return [valid[0]];
    }
    return valid;
  }

  private sanitizedAnswerValueOf(q: Question): Object | undefined {
    const selected = this.sanitizedOptionSelectionsOf(q);
    if (selected.length === 0) return undefined;
    return q.multi ? selected : selected[0];
  }

  private sameAnswerEntry(prev: Object | undefined, next: Object | undefined): boolean {
    if (prev === next) return true;
    if (Array.isArray(prev) && Array.isArray(next)) {
      const a = prev as Object[];
      const b = next as Object[];
      if (a.length !== b.length) return false;
      for (let i = 0; i < a.length; i += 1) {
        if (a[i] !== b[i]) return false;
      }
      return true;
    }
    return false;
  }

  private hasNonBlankAnswerEntries(raw: Object | undefined): string[] {
    const out: string[] = [];
    if (Array.isArray(raw)) {
      for (const entry of raw as Object[]) {
        if (typeof entry === 'string' && entry.trim().length > 0) {
          out.push(entry);
        }
      }
    } else if (typeof raw === 'string' && raw.trim().length > 0) {
      out.push(raw);
    }
    return out;
  }

  private reconcileQuestionAnswersWithReport(): boolean {
    if (!this.card || !Array.isArray(this.card.questions)) return false;
    const prevAnswers = this.answers ? this.answers : new Map<string, Object>();
    const prevCustom = this.customAnswers ? this.customAnswers : new Map<string, string>();
    const nextAnswers = new Map<string, Object>();
    const nextCustom = new Map<string, string>();
    let answersChanged = false;
    let customChanged = false;
    let strippedInvalid = false;

    const currentIds = new Set<string>();
    for (let i = 0; i < this.card.questions.length; i += 1) {
      const q = this.card.questions[i];
      currentIds.add(q.id);
      if (this.allowedOptionValuesOf(q).length > 0) {
        this.markOptionOriginQuestion(q.id);
      }
      const prevRaw = prevAnswers.get(q.id);
      const nonBlankPrev = this.hasNonBlankAnswerEntries(prevRaw);
      const validSelections = this.sanitizedOptionSelectionsOf(q);
      const nextValue: Object | undefined =
        validSelections.length === 0 ? undefined : (q.multi ? validSelections : validSelections[0]);
      if (nextValue !== undefined) {
        nextAnswers.set(q.id, nextValue);
      }
      if (!this.sameAnswerEntry(prevRaw, nextValue)) {
        answersChanged = true;
      }
      if (nonBlankPrev.length > 0) {
        const customSupersedesOptions =
          q.custom !== false &&
          !(q.multi && this.questionMinSelectionsOf(q) > 1) &&
          this.effectiveCustomTextOf(q).trim().length > 0;
        if (!customSupersedesOptions) {
          const validSet = new Set<string>(validSelections);
          for (let j = 0; j < nonBlankPrev.length; j += 1) {
            if (!validSet.has(nonBlankPrev[j])) {
              strippedInvalid = true;
              break;
            }
          }
        }
      }

      if (q.custom === false) {
        if (prevCustom.has(q.id)) {
          const prevText = prevCustom.get(q.id) || '';
          if (prevText.trim().length > 0) {
            strippedInvalid = true;
          }
          customChanged = true;
        }
      } else {
        if (prevCustom.has(q.id)) {
          nextCustom.set(q.id, prevCustom.get(q.id) as string);
        } else if (typeof q.initial === 'string' && q.initial.length > 0) {
          nextCustom.set(q.id, q.initial);
          customChanged = true;
        }
      }
    }

    for (const key of Array.from(prevAnswers.keys())) {
      if (!currentIds.has(key)) {
        answersChanged = true;
      }
    }
    for (const key of Array.from(prevCustom.keys())) {
      if (!currentIds.has(key)) {
        customChanged = true;
      }
    }
    if (this.optionOriginQuestions !== undefined) {
      for (const key of Array.from(this.optionOriginQuestions)) {
        if (!currentIds.has(key)) {
          this.optionOriginQuestions.delete(key);
        }
      }
    }

    if (this.attachments && this.attachments.size > 0) {
      let attachmentsChanged = false;
      const nextAttachments = new Map<string, DraftAttachment[]>();
      const allowCustomById = new Map<string, boolean>();
      for (let i = 0; i < this.card.questions.length; i += 1) {
        allowCustomById.set(this.card.questions[i].id, this.card.questions[i].custom !== false);
      }
      this.attachments.forEach((rows: DraftAttachment[], qId: string) => {
        if (!currentIds.has(qId) || allowCustomById.get(qId) === false) {
          if (rows.length > 0 && currentIds.has(qId)) {
            strippedInvalid = true;
          }
          attachmentsChanged = true;
        } else {
          nextAttachments.set(qId, rows);
        }
      });
      if (attachmentsChanged) {
        this.attachments = nextAttachments;
      }
    }

    if (answersChanged) {
      this.answers = nextAnswers;
    }
    if (customChanged) {
      this.customAnswers = nextCustom;
    }
    return strippedInvalid;
  }

  private reconcileQuestionAnswers(): boolean {
    return this.reconcileQuestionAnswersWithReport();
  }

  private questionMinSelectionsOf(q: Question): number {
    const raw = q.minSelections;
    if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0) {
      return raw;
    }
    return q.multi && q.required ? 1 : 0;
  }

  private questionMaxSelectionsOf(q: Question): number {
    const rawObj = (q as Object) as Record<string, Object>;
    const raw = rawObj['maxSelections'];
    if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw > 0) {
      return raw as number;
    }
    return 0;
  }

  private questionSelectionCountOf(q: Question): number {
    const selected = this.sanitizedOptionSelectionsOf(q);
    let count = 0;
    const seen = new Set<string>();
    for (let i = 0; i < selected.length; i += 1) {
      const trimmed = selected[i].trim();
      if (trimmed.length > 0 && !seen.has(trimmed)) {
        seen.add(trimmed);
        count += 1;
      }
    }
    const allowCustom = q.custom !== false;
    const trimmedCustom = allowCustom ? this.effectiveCustomTextOf(q).trim() : '';
    if (trimmedCustom.length > 0 && !seen.has(trimmedCustom)) {
      count += 1;
    } else if (allowCustom && count === 0 && this.questionAttachments(q.id).length > 0) {
      count += 1;
    }
    return count;
  }

  private validateQuestionAnswer(q: Question): string {
    const count = this.questionSelectionCountOf(q);
    const max = this.questionMaxSelectionsOf(q);
    if (q.multi) {
      const min = this.questionMinSelectionsOf(q);
      if (q.required) {
        const requiredMin = min > 0 ? min : 1;
        if (count < requiredMin) {
          return requiredMin > 1 ? '请至少选择 ' + requiredMin + ' 项' : '请回答所有必填问题';
        }
      } else if (count > 0 && count < min) {
        return '请至少选择 ' + min + ' 项';
      }
      if (max > 0 && count > max) {
        return '最多选择 ' + max + ' 项';
      }
    } else {
      if (q.required && count < 1) {
        return '请回答所有必填问题';
      }
      if (max > 0 && count > max) {
        return '最多选择 ' + max + ' 项';
      }
    }
    return '';
  }

  private hasSecretFields(): boolean {
    return this.card.secretFields !== undefined && this.card.secretFields.length > 0;
  }

  private secretFieldText(name: string): string {
    if (!this.secretValues) return '';
    const value = this.secretValues.get(name);
    return value !== undefined ? value : '';
  }

  private setSecretFieldText(name: string, value: string): void {
    const next = this.secretValues ? new Map(this.secretValues) : new Map<string, string>();
    next.set(name, value);
    this.secretValues = next;
  }

  private isFieldVisible(name: string): boolean {
    if (!this.fieldVisible) return false;
    return this.fieldVisible.get(name) === true;
  }

  private setFieldVisible(name: string, visible: boolean): void {
    const next = this.fieldVisible ? new Map(this.fieldVisible) : new Map<string, boolean>();
    next.set(name, visible);
    this.fieldVisible = next;
  }

  private allSecretFieldsFilled(): boolean {
    if (!this.hasSecretFields()) return this.secretValue.trim().length > 0;
    let filledCount = 0;
    for (const field of this.card.secretFields) {
      const filled = this.secretFieldText(field.name).trim().length > 0;
      if (filled) filledCount += 1;
      else if (field.optional !== true) return false;
    }
    return filledCount > 0;
  }

  private finalSecretValues(): Record<string, string> {
    if (!this.hasSecretFields()) return {};
    const map = this.secretValues ? this.secretValues : new Map<string, string>();
    return secretValuesFromMap(this.card.secretFields, map);
  }

  private secretDeliveryNote(): string {
    if (this.card.secretFields !== undefined && this.card.secretFields.length > 1) {
      return '这些值只会保存在私密文件中，仅所有者可读，供智能体命令在 24 小时内使用。';
    }
    return '该值只会保存在一个私密文件中，仅所有者可读，供智能体命令在 24 小时内使用。';
  }

  private secretReferenceAllowed(): boolean {
    if (!this.card.secretReference || this.hasSecretFields() || !this.canUseSecretReferences) return false;
    if (!this.connection || !this.connection.config || this.connection.config.secretRequestReferences !== true) return false;
    return this.connection.canScope('providers:manage') === true;
  }

  private onSecretReferencePermissionChanged(): void {
    if (!this.secretReferenceAllowed()) {
      this.referenceMode = false;
    }
  }

  private async submit(decision: string): Promise<void> {
    if (this.busy || this.submitted) return;
    const hasFields = this.hasSecretFields();
    if (this.card.kind === 'secret' && decision !== 'decline' && this.referenceMode && !hasFields) {
      if (!this.secretReferenceAllowed()) {
        this.referenceMode = false;
        this.status = '当前连接没有管理秘密引用的权限，请直接输入敏感值';
        return;
      }
      this.busy = true;
      try {
        await this.connection.secretReference(this.card.id, this.referenceProvider, this.referencePath);
        this.secretValue = '';
        this.secretValues = new Map();
        this.secretVisible = false;
        this.fieldVisible = new Map();
        this.submitted = true;
        this.status = '已提交，等待服务端更新';
      } catch (error) {
        this.status = secretRequestErrorMessage(error as Object);
      } finally {
        this.busy = false;
      }
      return;
    }
    if (this.card.kind === 'secret' && decision !== 'decline' && hasFields && !this.allSecretFieldsFilled()) {
      this.status = '请填写所有必填敏感字段，并至少填写一项';
      return;
    }
    this.busy = true;
    const value = this.secretValue;
    const multiValues = this.finalSecretValues();
    this.secretValue = '';
    this.secretValues = new Map();
    this.secretVisible = false;
    this.fieldVisible = new Map();
    try {
      if (this.card.kind === 'secret') {
        if (decision === 'decline') await this.connection.secret(this.card.id, '', true);
        else if (hasFields) await this.connection.secretValues(this.card.id, multiValues);
        else await this.connection.secret(this.card.id, value, false);
        this.submitted = true;
      }
      else {
        let answers: Record<string, Object> = {};
        if (this.card.kind === 'input') {
          const strippedInvalid = this.reconcileQuestionAnswersWithReport();
          for (const q of this.card.questions) {
            const err = this.validateQuestionAnswer(q);
            if (err.length > 0) {
              throw new Error(err);
            }
          }
          if (strippedInvalid) {
            throw new Error('选项已更新，已移除失效选项，请确认后重新提交');
          }
          answers = this.finalAnswers();
        } else {
          answers = inputAnswers(this.answers);
        }
        const attachmentAnswers: Record<string, Object[]> = {};
        for (const q of this.card.questions) {
          if (q.custom === false) continue;
          const map = this.attachments;
          const rows = map && map.get ? (map.get(q.id) || []) : [];
          if (rows.length) attachmentAnswers[q.id] = rows.slice();
        }
        await this.connection.respond(this.card.requestId, decision, answers, attachmentAnswers);
        this.answers = new Map();
        this.customAnswers = new Map();
        this.submitted = true;
      }
      this.status = '已提交，等待服务端更新';
    } catch (error) {
      this.status = this.card.kind === 'secret' ? secretRequestErrorMessage(error as Object) : (error as Error).message;
    }
    finally { this.busy = false; }
  }

  private async addQuestionAttachment(q: Question): Promise<void> {
    if (this.uploadBusy || this.busy) return;
    if (!this.picker) this.picker = new AttachmentPicker(this.connection);
    this.uploadBusy = q.id;
    try {
      const before = this.connection.attachments.slice();
      await this.picker.choose();
      const added = this.connection.attachments.filter((item: DraftAttachment) =>
        !before.some((old: DraftAttachment) => old.id === item.id));
      if (added.length) this.attachments.set(q.id, this.questionAttachments(q.id).concat(added));
      this.attachments = new Map(this.attachments);
      this.connection.attachments = before; this.connection.attachment = before[0];
    } catch (error) { this.status = '问题附件上传失败：' + (error as Error).message; }
    finally { this.uploadBusy = ''; }
  }

  private removeQuestionAttachment(questionId: string, id: string): void {
    this.attachments.set(questionId, this.questionAttachments(questionId).filter((item: DraftAttachment) => item.id !== id));
    this.attachments = new Map(this.attachments);
  }
  private questionAttachments(questionId: string): DraftAttachment[] {
    if (!this.attachments) return [];
    const rows = this.attachments.get(questionId);
    return rows === undefined ? [] : rows;
  }

  private async dismiss(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try { await this.connection.dismissInput(this.card.requestId); this.submitted = true; this.status = '问题已关闭'; }
    catch (error) { this.status = (error as Error).message; }
    finally { this.busy = false; }
  }

  private async openSecretUrl(): Promise<void> {
    if (!/^https?:\/\/[^/]+/i.test(this.card.secretUrl) || /\s/.test(this.card.secretUrl)) {
      this.status = '请求页面地址无效';
      return;
    }
    try {
      const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
      await context.startAbility({ action: 'ohos.want.action.viewData', uri: this.card.secretUrl,
        entities: ['entity.system.browsable'] });
    } catch (_) {
      const origin = redactUrlForStatus(this.card.secretUrl);
      this.status = origin ? '无法打开请求页面（' + origin + '）' : '无法打开请求页面';
    }
  }
  private secretProviders(): string[] {
    const settings = this.connection.serverSettings;
    if (!settings || settings.secretProviders === undefined || settings.secretProviders === null) return [];
    const row = settings.secretProviders as Record<string, Object>;
    return Object.keys(row);
  }

  build() {
    Column({ space: Space.sm }) {
      if (this.card.kind === 'input') {
        Row({ space: Space.xs }) {
          Text('需要你的回答')
            .fontSize(FontSize.callout)
            .lineHeight(LineHeight.callout)
            .fontWeight(Weight.semibold)
            .fontColor($r('app.color.muted'))
            .layoutWeight(1)
          if (this.progressBadgeText(this.currentQuestionDisplays()).length > 0) {
            StatusBadge({
              text: this.progressBadgeText(this.currentQuestionDisplays()),
              tone: this.requiredProgress()[1] > 0
                ? (this.allRequiredAnswered() ? 'success' : 'info')
                : 'neutral'
            })
          }
        }
        .width('100%')
        .alignItems(VerticalAlign.Center)
        if (this.card.label && this.card.label !== '需要你的回答') {
          Text(this.card.label)
            .fontSize(FontSize.callout)
            .lineHeight(LineHeight.callout)
            .fontColor($r('app.color.muted'))
            .width('100%')
        }
        Divider().color($r('app.color.separator')).strokeWidth(Sizes.hairline)
      } else if (this.card.kind === 'approval') {
        Text('需要审批')
          .fontSize(FontSize.callout)
          .fontWeight(Weight.semibold)
          .fontColor($r('app.color.warning'))
          .width('100%')
        if (this.card.pushHooks !== undefined) {
          Text(PUSH_HOOKS_APPROVAL_QUESTION)
            .fontSize(FontSize.body)
            .lineHeight(LineHeight.body)
            .fontColor($r('app.color.ink'))
            .fontWeight(Weight.medium)
            .width('100%')
        } else {
          this.approvalBodyParts(
            approvalTextParts(this.card.appName || this.card.requestKind || '需要你的批准').parts,
            FontSize.body,
            LineHeight.body,
            $r('app.color.ink'),
            Weight.medium
          )
        }
      } else {
        Text('安全输入')
          .fontSize(FontSize.callout)
          .fontWeight(Weight.semibold)
          .fontColor($r('app.color.muted'))
          .width('100%')
        Text(this.card.label)
          .fontSize(FontSize.body)
          .lineHeight(LineHeight.body)
          .fontColor($r('app.color.ink'))
          .fontWeight(Weight.medium)
          .width('100%')
      }
      if (this.card.kind === 'secret') {
        if (!this.card.enabled) {
          Text('等待在原会话中回答').fontSize(FontSize.callout).fontColor($r('app.color.muted')).width('100%')
        } else {
          Text('敏感值仅发往专用接口，不进入聊天、草稿或剪贴板。').fontSize(FontSize.caption).lineHeight(LineHeight.caption)
            .fontColor($r('app.color.muted')).width('100%')
          if (this.card.detail && this.card.detail !== this.card.label) {
            Text(this.card.detail).fontSize(FontSize.callout).lineHeight(LineHeight.callout).width('100%')
          }
          if (this.card.secretDelivery === 'file') {
            Text(this.secretDeliveryNote()).fontSize(FontSize.caption).lineHeight(LineHeight.caption)
              .fontColor($r('app.color.muted')).width('100%')
          }
          if (this.card.secretUrl) {
            AppButton({ label: '打开请求页面', kind: 'text', compact: true, onTap: () => { void this.openSecretUrl(); } })
          }
          if (this.secretReferenceAllowed()) {
            Row({ space: Space.xs }) {
              AppButton({ label: this.referenceMode ? '使用引用' : '直接输入', kind: 'text', compact: true,
                onTap: () => { this.referenceMode = !this.referenceMode; } })
            }.width('100%')
          }
          if (this.referenceMode && this.secretReferenceAllowed()) {
            if (this.secretProviders().length) {
              Text('来源').fontSize(FontSize.caption).fontColor($r('app.color.muted')).width('100%')
              Flex({ wrap: FlexWrap.Wrap }) {
                ForEach(this.secretProviders(), (name: string) => {
                  Button(name, { type: ButtonType.Normal }).constraintSize({ minHeight: 38 }).fontSize(FontSize.callout)
                    .fontWeight(this.referenceProvider === name ? Weight.semibold : Weight.medium)
                    .margin({ right: Space.xs, bottom: Space.xs })
                    .backgroundColor(this.referenceProvider === name ? $r('app.color.info_bg') : $r('app.color.control'))
                    .fontColor(this.referenceProvider === name ? $r('app.color.primary_text') : $r('app.color.ink'))
                    .border({ width: Sizes.hairline, color: this.referenceProvider === name ? $r('app.color.primary') : Color.Transparent, radius: Radius.button })
                    .borderRadius(Radius.button)
                    .onClick(() => this.referenceProvider = name)
                })
              }.width('100%')
            } else {
              Text('服务端没有可用的秘密来源，请直接输入或先配置来源。').fontSize(FontSize.caption).fontColor($r('app.color.muted'))
            }
            TextInput({ placeholder: '引用路径（不会发送秘密值本身）', text: this.referencePath })
              .enableAutoFill(false).fontSize(FontSize.body).constraintSize({ minHeight: 44 })
              .backgroundColor($r('app.color.input_bg')).border({ width: 1, color: $r('app.color.input_border') })
              .borderRadius(Radius.button).onChange((value: string) => this.referencePath = value)
            AppButton({ label: '使用引用提交', kind: 'primary', compact: true, fill: true,
              disabled: this.busy || this.submitted || !this.referenceProvider.trim() || !this.referencePath.trim(),
              onTap: () => { void this.submit(''); } })
          } else if (this.hasSecretFields()) {
            Column({ space: Space.xs }) {
              ForEach(this.card.secretFields, (field: SecretField) => {
                Column({ space: 4 }) {
                  Text(field.optional === true ? field.label + '（可选）' : field.label)
                    .fontSize(FontSize.caption)
                    .lineHeight(LineHeight.caption)
                    .fontWeight(Weight.medium)
                    .fontColor($r('app.color.muted'))
                    .width('100%')
                  if (field.secret) {
                    TextInput({ placeholder: field.placeholder, text: this.secretFieldText(field.name) })
                      .type(InputType.Password)
                      .showPasswordIcon(true)
                      .showPassword(this.isFieldVisible(field.name))
                      .onSecurityStateChange((visible: boolean) => this.setFieldVisible(field.name, visible))
                      .enableAutoFill(false)
                      .enabled(!this.busy && !this.submitted)
                      .fontSize(FontSize.body).constraintSize({ minHeight: 44 })
                      .backgroundColor($r('app.color.input_bg')).border({ width: 1, color: $r('app.color.input_border') })
                      .borderRadius(Radius.button)
                      .onChange((value: string) => this.setSecretFieldText(field.name, value))
                  } else {
                    TextInput({ placeholder: field.placeholder, text: this.secretFieldText(field.name) })
                      .type(InputType.Normal)
                      .enableAutoFill(false)
                      .enabled(!this.busy && !this.submitted)
                      .fontSize(FontSize.body).constraintSize({ minHeight: 44 })
                      .backgroundColor($r('app.color.input_bg')).border({ width: 1, color: $r('app.color.input_border') })
                      .borderRadius(Radius.button)
                      .onChange((value: string) => this.setSecretFieldText(field.name, value))
                  }
                }
                .width('100%')
                .alignItems(HorizontalAlign.Start)
              }, (field: SecretField) => this.card.id + ':' + field.name)
            }
            .width('100%')
            AppButton({ label: '安全提交', kind: 'primary', compact: true, fill: true,
              disabled: this.busy || this.submitted || !this.allSecretFieldsFilled(),
              onTap: () => { void this.submit(''); } })
          } else {
            TextInput({ placeholder: this.card.secretPlaceholder || '敏感输入', text: this.secretValue })
              .type(InputType.Password)
              .showPasswordIcon(true)
              .showPassword(this.secretVisible)
              .onSecurityStateChange((visible: boolean) => { this.secretVisible = visible; })
              .enableAutoFill(false)
              .enabled(!this.busy && !this.submitted)
              .fontSize(FontSize.body).constraintSize({ minHeight: 44 })
              .backgroundColor($r('app.color.input_bg')).border({ width: 1, color: $r('app.color.input_border') })
              .borderRadius(Radius.button).onChange((value: string) => this.secretValue = value)
            AppButton({ label: '安全提交', kind: 'primary', compact: true, fill: true,
              disabled: this.busy || this.submitted || this.secretValue.trim().length === 0,
              onTap: () => { void this.submit(''); } })
          }
          AppButton({ label: '拒绝提供', kind: 'secondary', compact: true, fill: true,
            disabled: this.busy || this.submitted,
            onTap: () => { void this.submit('decline'); } })
        }
      } else if (this.card.kind === 'approval') {
        if (this.card.pushHooks !== undefined) {
          Column({ space: Space.xs }) {
            ForEach(pushHooksApprovalRows(this.card.pushHooks), (row: ApprovalPushHookRow) => {
              this.approvalPushHookRow(row)
            }, (row: ApprovalPushHookRow, idx: number) => this.card.id + ':hook:' + idx + ':' + row.label)
          }
          .width('100%')
          .alignItems(HorizontalAlign.Start)
        } else if (this.card.detail) {
          this.approvalDetailBlock(approvalTextParts(this.card.detail))
        }
        if (this.card.reason) {
          this.approvalBodyParts(
            approvalTextParts(this.card.reason).parts,
            FontSize.callout,
            LineHeight.callout,
            $r('app.color.warning'),
            Weight.regular
          )
        }
        if (this.card.fullAccessOverride) {
          this.approvalBodyParts(
            approvalTextParts(this.card.fullAccessOverride).parts,
            FontSize.caption,
            LineHeight.caption,
            $r('app.color.warning'),
            Weight.regular
          )
        }
        if (this.card.approvalOptions.length) {
          ForEach(this.card.approvalOptions, (option: ApprovalChoice, idx: number) => {
            Column({ space: 4 }) {
              this.approvalBodyParts(
                approvalTextParts(option.label).parts,
                FontSize.body,
                LineHeight.body,
                option.decision === 'accept' ? $r('app.color.primary_text') : $r('app.color.ink'),
                option.decision === 'accept' ? Weight.semibold : Weight.medium
              )
              if (option.warning) {
                this.approvalBodyParts(
                  approvalTextParts(option.warning).parts,
                  FontSize.caption,
                  LineHeight.caption,
                  $r('app.color.warning'),
                  Weight.regular
                )
              }
            }
            .width('100%')
            .constraintSize({ minHeight: Sizes.buttonHeightCompact })
            .padding({ left: Space.md, right: Space.md, top: 9, bottom: 9 })
            .alignItems(HorizontalAlign.Start)
            .justifyContent(FlexAlign.Center)
            .borderRadius(Radius.button)
            .backgroundColor(option.decision === 'accept' ? $r('app.color.info_bg') : $r('app.color.control'))
            .border({
              width: option.decision === 'accept' ? 1.5 : Sizes.hairline,
              color: option.decision === 'accept' ? $r('app.color.primary') : $r('app.color.border_subtle')
            })
            .enabled(this.card.enabled && this.card.responseType === 'live' && !this.busy && !this.submitted)
            .opacity(!this.card.enabled || this.card.responseType !== 'live' || this.busy || this.submitted ? Opacity.disabled : 1)
            .accessibilityGroup(true)
            .accessibilityText(option.label + (option.warning ? '，' + option.warning : ''))
            .onClick(() => {
              if (!this.card.enabled || this.card.responseType !== 'live' || this.busy || this.submitted) return;
              void this.submit(option.decision);
            })
          }, (option: ApprovalChoice, idx: number) => this.card.id + ':opt:' + idx + ':' + option.decision)
        } else {
          Row({ space: Space.xs }) {
            Column() {
              AppButton({ label: '拒绝本次', kind: 'secondary', compact: true, fill: true,
                disabled: !this.card.enabled || this.card.responseType !== 'live' || this.busy || this.submitted,
                onTap: () => { void this.submit('decline'); } })
            }.layoutWeight(1)
            Column() {
              AppButton({ label: '允许本次', kind: 'confirm', compact: true, fill: true,
                disabled: !this.card.enabled || this.card.responseType !== 'live' || this.busy || this.submitted,
                onTap: () => { void this.submit('accept'); } })
            }.layoutWeight(1)
          }.width('100%')
          AppButton({ label: '允许本会话', kind: 'text', fill: true,
            disabled: !this.card.enabled || this.card.responseType !== 'live' || this.busy || this.submitted,
            onTap: () => { void this.submit('acceptForSession'); } })
        }
      } else {
        ForEach(this.currentQuestionDisplays(), (display: QuestionDisplay) => {
          Column({ space: Space.xs }) {
            if (!display.companion && display.ordinal > 1) {
              Divider()
                .color($r('app.color.separator'))
                .strokeWidth(Sizes.hairline)
                .margin({ top: Space.xs, bottom: Space.xs })
            }
            if (display.companion) {
              Row({ space: Space.xs }) {
                Text(this.hasCustomText(display.question) ? '补充说明（已填写）' : display.title)
                  .fontSize(FontSize.caption)
                  .lineHeight(LineHeight.caption)
                  .fontWeight(Weight.medium)
                  .fontColor(this.hasCustomText(display.question) ? $r('app.color.primary_text') : $r('app.color.muted'))
                  .layoutWeight(1)
                Row({ space: 4 }) {
                  Image($r('app.media.ui_plus'))
                    .width(12)
                    .height(12)
                    .opacity(0.75)
                    .accessibilityLevel('no')
                  Text(this.uploadBusy === display.question.id ? '上传中…' : '附件')
                    .fontSize(FontSize.caption)
                    .lineHeight(LineHeight.caption)
                    .fontWeight(Weight.medium)
                    .fontColor($r('app.color.muted'))
                }
                .padding({ left: Space.xs, right: Space.xs, top: 4, bottom: 4 })
                .borderRadius(Radius.badge)
                .backgroundColor($r('app.color.control'))
                .enabled(!this.busy && !this.submitted && this.uploadBusy !== display.question.id)
                .opacity(this.busy || this.submitted || this.uploadBusy === display.question.id ? Opacity.disabled : 1)
                .accessibilityText('添加补充说明附件')
                .onClick(() => { void this.addQuestionAttachment(display.question); })
              }
              .width('100%')
              .alignItems(VerticalAlign.Center)
              .margin({ top: Space.xxs })
            } else {
              if (display.eyebrow.length > 0) {
                Text(display.eyebrow)
                  .fontSize(FontSize.caption)
                  .lineHeight(LineHeight.caption)
                  .fontWeight(Weight.medium)
                  .fontColor($r('app.color.muted'))
                  .width('100%')
              }
              Row({ space: Space.xs }) {
                Text((display.primaryTotal > 1 ? display.ordinal + '. ' : '') + display.title)
                  .fontSize(FontSize.body)
                  .lineHeight(LineHeight.body)
                  .fontWeight(Weight.semibold)
                  .fontColor($r('app.color.ink'))
                  .layoutWeight(1)
                Row({ space: Space.xxs }) {
                  if (display.question.multi) {
                    StatusBadge({
                      text: effectiveQuestionMinSelections(display.question) > 1
                        ? '多选 · 至少选择 ' + effectiveQuestionMinSelections(display.question) + ' 项'
                        : '多选',
                      tone: this.questionMinHint(display.question).length > 0 && !this.questionValid(display.question)
                        ? 'warning'
                        : 'neutral'
                    })
                  }
                  if (this.questionAnswered(display.question)) {
                    StatusBadge({
                      text: this.hasCustomText(display.question) ? '已填' : '已选',
                      tone: 'success'
                    })
                  } else if (display.question.required) {
                    StatusBadge({ text: '必填', tone: 'warning' })
                  } else {
                    StatusBadge({ text: '可选', tone: 'neutral' })
                  }
                }
                .flexShrink(0)
                .margin({ top: 2 })
              }
              .width('100%')
              .alignItems(VerticalAlign.Top)
              if (this.questionMinHint(display.question).length > 0) {
                Text(this.questionMinHint(display.question))
                  .fontSize(FontSize.caption)
                  .lineHeight(LineHeight.caption)
                  .fontColor($r('app.color.warning'))
                  .width('100%')
              }
            }
            if (display.question.optionItems.length > 0) {
              Column({ space: Space.xs }) {
                ForEach(display.question.optionItems, (opt: QuestionOption, idx: number) => {
                  Column({ space: Space.xxs }) {
                    Row({ space: Space.sm }) {
                      Stack({ alignContent: Alignment.Center }) {
                        if (this.selected(display.question, opt.value)) {
                          Text('✓')
                            .fontSize(FontSize.badge)
                            .fontWeight(Weight.bold)
                            .fontColor($r('app.color.on_primary_fill'))
                            .accessibilityLevel('no')
                        }
                      }
                      .width(18)
                      .height(18)
                      .margin({ top: 2 })
                      .flexShrink(0)
                      .borderRadius(display.question.multi ? 5 : Radius.full)
                      .backgroundColor(this.selected(display.question, opt.value) ? $r('app.color.primary') : Color.Transparent)
                      .border({
                        width: this.selected(display.question, opt.value) ? 0 : 1.5,
                        color: $r('app.color.chevron')
                      })
                      Column({ space: 4 }) {
                        Text(opt.label)
                          .fontSize(FontSize.body)
                          .lineHeight(LineHeight.body)
                          .fontWeight(this.selected(display.question, opt.value) ? Weight.medium : Weight.regular)
                          .fontColor(this.selected(display.question, opt.value) ? $r('app.color.primary_text') : $r('app.color.ink'))
                          .width('100%')
                        if (opt.description.length > 0) {
                          Text(opt.description)
                            .fontSize(FontSize.callout)
                            .lineHeight(LineHeight.callout)
                            .fontColor($r('app.color.muted'))
                            .width('100%')
                        }
                        if (opt.recommended) {
                          Text('推荐')
                            .fontSize(FontSize.badge)
                            .lineHeight(LineHeight.badge)
                            .fontWeight(Weight.medium)
                            .fontColor($r('app.color.primary_text'))
                            .backgroundColor(this.selected(display.question, opt.value) ? $r('app.color.card') : $r('app.color.info_bg'))
                            .borderRadius(Radius.badge)
                            .padding({ left: 6, right: 6, top: 2, bottom: 2 })
                            .margin({ top: 2 })
                        }
                      }
                      .layoutWeight(1)
                      .alignItems(HorizontalAlign.Start)
                    }
                    .width('100%')
                    .constraintSize({ minHeight: 46 })
                    .padding({ left: Space.sm, right: Space.sm, top: 11, bottom: 11 })
                    .alignItems(VerticalAlign.Top)
                    .backgroundColor(this.selected(display.question, opt.value) ? $r('app.color.info_bg') : $r('app.color.control'))
                    .borderRadius(Radius.button)
                    .border({
                      width: this.selected(display.question, opt.value) ? 1.5 : Sizes.hairline,
                      color: this.selected(display.question, opt.value) ? $r('app.color.primary') : $r('app.color.border_subtle')
                    })
                    .enabled(!this.busy && !this.submitted)
                    .opacity(this.busy || this.submitted ? Opacity.disabled : 1)
                    .accessibilityGroup(true)
                    .accessibilityText(opt.label + (opt.recommended ? '，推荐' : '') + (opt.description ? '，' + opt.description : '') + (this.selected(display.question, opt.value) ? '，已选中' : '，未选中'))
                    .onClick(() => this.choose(display.question, opt.value))
                    if (opt.preview.length > 0) {
                      Text(opt.preview)
                        .fontSize(FontSize.mono)
                        .lineHeight(LineHeight.mono)
                        .fontFamily('monospace')
                        .fontColor($r('app.color.ink'))
                        .width('100%')
                        .padding(Space.xs)
                        .backgroundColor($r('app.color.control'))
                        .borderRadius(Radius.tool)
                    }
                  }
                  .width('100%')
                }, (opt: QuestionOption, idx: number) => display.question.id + ':' + idx + ':' + opt.value)
              }
              .width('100%')
            }
            if (display.question.custom) {
              if (!display.companion) {
                Row({ space: Space.xs }) {
                  Text(display.question.optionItems.length > 0 ? '自定义回答' : '输入回答')
                    .fontSize(FontSize.caption)
                    .lineHeight(LineHeight.caption)
                    .fontWeight(Weight.medium)
                    .fontColor($r('app.color.muted'))
                    .layoutWeight(1)
                  Row({ space: 4 }) {
                    Image($r('app.media.ui_plus'))
                      .width(12)
                      .height(12)
                      .opacity(0.75)
                      .accessibilityLevel('no')
                    Text(this.uploadBusy === display.question.id ? '上传中…' : '附件')
                      .fontSize(FontSize.caption)
                      .lineHeight(LineHeight.caption)
                      .fontWeight(Weight.medium)
                      .fontColor($r('app.color.muted'))
                  }
                  .padding({ left: Space.xs, right: Space.xs, top: 4, bottom: 4 })
                  .borderRadius(Radius.badge)
                  .backgroundColor($r('app.color.control'))
                  .enabled(!this.busy && !this.submitted && this.uploadBusy !== display.question.id)
                  .opacity(this.busy || this.submitted || this.uploadBusy === display.question.id ? Opacity.disabled : 1)
                  .accessibilityText('添加问题附件')
                  .onClick(() => { void this.addQuestionAttachment(display.question); })
                }
                .width('100%')
                .alignItems(VerticalAlign.Center)
                .margin({ top: display.question.optionItems.length > 0 ? Space.xxs : 0 })
              }
              TextArea({ placeholder: display.placeholder, text: this.customText(display.question) })
                .width('100%')
                .enterKeyType(EnterKeyType.NEW_LINE)
                .constraintSize({ minHeight: 44, maxHeight: 120 })
                .barState(BarState.Auto)
                .fontSize(FontSize.body)
                .lineHeight(LineHeight.body)
                .fontColor($r('app.color.ink'))
                .placeholderColor($r('app.color.placeholder'))
                .backgroundColor($r('app.color.input_bg'))
                .border({
                  width: 1,
                  color: this.hasCustomText(display.question) ? $r('app.color.primary') : $r('app.color.input_border')
                })
                .borderRadius(Radius.button)
                .padding({ left: Space.sm, right: Space.sm, top: 10, bottom: 10 })
                .enabled(!this.busy && !this.submitted)
                .onChange((value: string) => {
                  const prev = this.customAnswers.get(display.question.id) || '';
                  if (prev === value) return;
                  this.customAnswers.set(display.question.id, value);
                  this.customAnswers = new Map(this.customAnswers);
                })
            }
            if (this.questionAttachments(display.question.id).length > 0) {
              Flex({ wrap: FlexWrap.Wrap }) {
                ForEach(this.questionAttachments(display.question.id), (item: DraftAttachment) => {
                  Row({ space: Space.xxs }) {
                    Text(item.name)
                      .fontSize(FontSize.caption)
                      .lineHeight(LineHeight.caption)
                      .fontColor($r('app.color.ink'))
                      .maxLines(1)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                      .constraintSize({ maxWidth: 200 })
                    Text('×')
                      .fontSize(FontSize.callout)
                      .fontColor($r('app.color.muted'))
                  }
                  .padding({ left: Space.xs, right: Space.xs, top: 4, bottom: 4 })
                  .margin({ right: Space.xs, bottom: Space.xs })
                  .borderRadius(Radius.badge)
                  .backgroundColor($r('app.color.control'))
                  .border({ width: Sizes.hairline, color: $r('app.color.border_subtle') })
                  .accessibilityText('移除附件：' + item.name)
                  .onClick(() => this.removeQuestionAttachment(display.question.id, item.id))
                }, (item: DraftAttachment) => display.question.id + ':' + item.id)
              }
              .width('100%')
            }
          }
          .width('100%')
          .alignItems(HorizontalAlign.Start)
        }, (display: QuestionDisplay) => display.question.id)
        Column({ space: Space.xs }) {
          AppButton({
            label: this.submitted ? '已提交回答' : '提交回答',
            kind: this.allRequiredAnswered() ? 'primary' : 'secondary',
            compact: true,
            fill: true,
            loading: this.busy,
            disabled: !this.card.enabled || this.busy || this.submitted,
            onTap: () => { void this.submit(''); }
          })
          if (this.card.canDismiss) {
            AppButton({
              label: '关闭问题',
              kind: 'text',
              compact: true,
              fill: true,
              disabled: this.busy || this.submitted,
              onTap: () => { void this.dismiss(); }
            })
          }
        }
        .width('100%')
        .margin({ top: Space.xs })
      }
      if (!this.card.enabled) {
        Text('此请求不可恢复，请停止后重新发起任务').fontSize(FontSize.caption).fontColor($r('app.color.muted'))
      }
      if (this.status) {
        Text(this.status)
          .fontSize(FontSize.callout)
          .lineHeight(LineHeight.callout)
          .fontColor(this.statusColorOf())
          .width('100%')
      }
    }.padding(Space.md).width('100%').alignItems(HorizontalAlign.Start)
      .backgroundColor(this.card.kind === 'approval' ? $r('app.color.warning_bg') : $r('app.color.card'))
      .foregroundColor($r('app.color.ink')).borderRadius(Radius.card)
      .border({ width: 1, color: this.card.kind === 'approval' ? $r('app.color.warning_border') : $r('app.color.border') })
  }
}
