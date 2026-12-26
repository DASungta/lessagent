import { FontSize, LineHeight, Radius, Sizes, Space, Weight } from '../common/Theme';
import {
  canonicalPromptSuggestionScopeKey,
  extractThreadIdFromScopeKey,
  isPromptSuggestionDismissed,
  markPromptSuggestionDismissed,
  parsePromptSuggestionEvent,
  PromptSuggestion,
  shouldSubscribePromptSuggestion
} from '../protocol/PromptSuggestion';

/**
 * Self-contained composer prompt suggestion chip bar.
 * Manages its own subscription lifecycle against `orchestration.subscribePromptSuggestion`
 * without requiring root `@State` in `Index.ets`.
 */
@Component
export struct PromptSuggestionBar {
  @StorageLink('t3Foreground') @Watch('onSubscriptionDepsChanged') foreground: boolean = true;
  @Prop @Watch('onSubscriptionDepsChanged') threadScopeKey: string = '';
  @Prop @Watch('onSubscriptionDepsChanged') threadId: string = '';
  @Prop @Watch('onSubscriptionDepsChanged') suggestionsEnabled: boolean = true;
  @Prop @Watch('onSubscriptionDepsChanged') ready: boolean = true;
  @Prop suppressed: boolean = false;
  @Prop hasRunState: boolean = false;
  @Prop latestRunCompleted: boolean = true;
  @Prop eligibleRunId: string = '';
  subscribe: (threadId: string, onUpdate: (raw: Object | null) => void) => (() => void) = () => (): void => {};
  onAccept: (text: string) => void = () => {};
  onDismiss: (() => void) | undefined = undefined;

  @State suggestion: PromptSuggestion | null = null;
  @State dismissedRunId: string = '';

  private activeUnsubscribe: (() => void) | undefined = undefined;
  private subscriptionSeq: number = 0;
  private subscribedScopeKey: string = '';
  private subscribedThreadId: string = '';
  private lastScopeKey: string = '';
  private lastCanonicalScopeKey: string = '';
  private alive: boolean = false;

  aboutToAppear(): void {
    this.alive = true;
    this.syncSubscription(false, false);
  }

  aboutToDisappear(): void {
    this.alive = false;
    this.teardownSubscription(true);
  }

  private resolvedThreadId(): string {
    const explicit = typeof this.threadId === 'string' ? this.threadId.trim() : '';
    if (explicit.length > 0) return explicit;
    return extractThreadIdFromScopeKey(this.threadScopeKey);
  }

  private effectiveScopeKey(resolvedId: string): string {
    const rawKey = typeof this.threadScopeKey === 'string' ? this.threadScopeKey.trim() : '';
    return rawKey.length > 0 ? rawKey : resolvedId;
  }

  private onSubscriptionDepsChanged(): void {
    if (!this.alive) return;
    const nextThreadId = this.resolvedThreadId();
    const nextScopeKey = this.effectiveScopeKey(nextThreadId);
    const nextCanonicalScopeKey = canonicalPromptSuggestionScopeKey(nextScopeKey, nextThreadId);
    const threadChanged = nextCanonicalScopeKey !== this.lastCanonicalScopeKey;
    const scopeChanged = nextScopeKey !== this.lastScopeKey;
    this.syncSubscription(scopeChanged, threadChanged);
  }

  private teardownSubscription(resetDismissed: boolean): void {
    this.subscriptionSeq += 1;
    this.subscribedScopeKey = '';
    this.subscribedThreadId = '';
    if (this.activeUnsubscribe !== undefined) {
      const cancel = this.activeUnsubscribe;
      this.activeUnsubscribe = undefined;
      try {
        cancel();
      } catch (_) {}
    }
    this.suggestion = null;
    if (resetDismissed) {
      this.dismissedRunId = '';
    }
  }

  private syncSubscription(scopeChanged: boolean, threadChanged: boolean): void {
    const nextThreadId = this.resolvedThreadId();
    const nextScopeKey = this.effectiveScopeKey(nextThreadId);
    const nextCanonicalScopeKey = canonicalPromptSuggestionScopeKey(nextScopeKey, nextThreadId);

    if (scopeChanged || threadChanged) {
      this.lastScopeKey = nextScopeKey;
      this.lastCanonicalScopeKey = nextCanonicalScopeKey;
      this.teardownSubscription(threadChanged);
    }

    if (!this.alive || !shouldSubscribePromptSuggestion(this.suggestionsEnabled, this.foreground, this.ready, nextThreadId)) {
      if (this.activeUnsubscribe !== undefined || this.suggestion !== null) {
        this.teardownSubscription(threadChanged);
      }
      return;
    }

    if (
      this.activeUnsubscribe !== undefined &&
      this.subscribedScopeKey === nextScopeKey &&
      this.subscribedThreadId === nextThreadId
    ) {
      return;
    }

    this.teardownSubscription(false);
    this.lastScopeKey = nextScopeKey;
    this.lastCanonicalScopeKey = nextCanonicalScopeKey;
    const seq = this.subscriptionSeq;
    const expectedThreadId = nextThreadId;
    const expectedScopeKey = nextScopeKey;
    this.subscribedScopeKey = expectedScopeKey;
    this.subscribedThreadId = expectedThreadId;

    let unsub: (() => void) | undefined = undefined;
    try {
      unsub = this.subscribe(expectedThreadId, (raw: Object | null): void => {
        if (!this.alive || seq !== this.subscriptionSeq) return;
        const currentThreadId = this.resolvedThreadId();
        const currentScopeKey = this.effectiveScopeKey(currentThreadId);
        if (currentThreadId !== expectedThreadId || currentScopeKey !== expectedScopeKey) return;
        if (!shouldSubscribePromptSuggestion(this.suggestionsEnabled, this.foreground, this.ready, currentThreadId)) return;
        const parsed = parsePromptSuggestionEvent(raw);
        if (!parsed.valid) return;
        if (parsed.threadId.length > 0 && parsed.threadId !== expectedThreadId) return;
        this.suggestion = parsed.suggestion;
      });
    } catch (_) {
      this.subscribedScopeKey = '';
      this.subscribedThreadId = '';
      this.suggestion = null;
      return;
    }

    if (seq === this.subscriptionSeq && this.alive) {
      this.activeUnsubscribe = unsub;
    } else if (unsub !== undefined) {
      try {
        unsub();
      } catch (_) {}
    }
  }

  private isSubscribed(): boolean {
    return this.activeUnsubscribe !== undefined;
  }

  private visibleSuggestion(): PromptSuggestion | null {
    if (!this.suggestionsEnabled || !this.foreground || !this.ready || this.suppressed) return null;
    const current = this.suggestion;
    if (current === null) return null;
    if (this.dismissedRunId.length > 0 && current.runId === this.dismissedRunId) return null;
    const resolvedId = this.resolvedThreadId();
    const scopeKey = this.effectiveScopeKey(resolvedId);
    if (isPromptSuggestionDismissed(scopeKey, resolvedId, current.runId)) return null;
    if (this.hasRunState) {
      if (!this.latestRunCompleted || !this.eligibleRunId || current.runId !== this.eligibleRunId) {
        return null;
      }
    }
    if (current.text.trim().length === 0) return null;
    return current;
  }

  private visibleSuggestionText(): string {
    const active = this.visibleSuggestion();
    return active !== null ? active.text : '';
  }

  private acceptSuggestion(): void {
    const active = this.visibleSuggestion();
    if (active === null) return;
    const resolvedId = this.resolvedThreadId();
    markPromptSuggestionDismissed(this.effectiveScopeKey(resolvedId), resolvedId, active.runId);
    this.dismissedRunId = active.runId;
    this.suggestion = null;
    this.onAccept(active.text);
  }

  private dismissSuggestion(): void {
    const active = this.visibleSuggestion();
    if (active !== null) {
      const resolvedId = this.resolvedThreadId();
      markPromptSuggestionDismissed(this.effectiveScopeKey(resolvedId), resolvedId, active.runId);
      this.dismissedRunId = active.runId;
    }
    this.suggestion = null;
    if (this.onDismiss !== undefined) {
      this.onDismiss();
    }
  }

  build() {
    if (this.visibleSuggestion() !== null) {
      Row({ space: Space.xs }) {
        Button({ type: ButtonType.Normal, stateEffect: true }) {
          Row({ space: Space.xs }) {
            Image($r('app.media.proj_icon_sparkles'))
              .width(14)
              .height(14)
              .objectFit(ImageFit.Contain)
              .opacity(0.85)
              .flexShrink(0)
              .accessibilityLevel('no')
            Text(this.visibleSuggestionText())
              .fontSize(FontSize.callout)
              .lineHeight(LineHeight.callout)
              .fontWeight(Weight.medium)
              .fontColor($r('app.color.ink'))
              .maxLines(2)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .layoutWeight(1)
              .textAlign(TextAlign.Start)
          }
          .width('100%')
          .padding({ left: Space.sm, right: Space.xs, top: Space.xs, bottom: Space.xs })
          .alignItems(VerticalAlign.Center)
        }
        .layoutWeight(1)
        .padding(0)
        .backgroundColor(Color.Transparent)
        .accessibilityText('采用建议提示词：' + this.visibleSuggestionText())
        .onClick(() => {
          this.acceptSuggestion();
        })

        Button({ type: ButtonType.Normal, stateEffect: true }) {
          Image($r('app.media.ui_close'))
            .width(12)
            .height(12)
            .objectFit(ImageFit.Contain)
            .opacity(0.65)
            .accessibilityLevel('no')
        }
        .width(28)
        .height(28)
        .padding(0)
        .flexShrink(0)
        .backgroundColor(Color.Transparent)
        .borderRadius(Radius.full)
        .accessibilityText('忽略建议提示词')
        .onClick(() => {
          this.dismissSuggestion();
        })
      }
      .id('prompt-suggestion-bar')
      .width('100%')
      .padding({ right: Space.xxs })
      .backgroundColor($r('app.color.card'))
      .borderRadius(Radius.card)
      .border({ width: Sizes.hairline, color: $r('app.color.border') })
      .alignItems(VerticalAlign.Center)
    }
  }
}
