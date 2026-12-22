import { FontSize, LineHeight, Radius, Space, Weight } from '../common/Theme';
import { MentionItem, mentionKindBadgeLabel, parseMentionQuery } from '../protocol/Mentions';
import { ProviderLogo } from './ui/ProviderLogo';
import { BadgeTone, StatusBadge } from './ui/StatusBadge';

@Component
export struct ComposerMentionPopover {
  @Prop items: MentionItem[] = [];
  @Prop query: string = '';
  @Prop loading: boolean = false;
  onSelect: (item: MentionItem) => void = () => {};
  onDismiss: () => void = () => {};

  private headerLabel(): string {
    const parsed = parseMentionQuery(this.query);
    if (parsed.category === 'skill') return 'Skills';
    if (parsed.category === 'pr') return 'Pull Request';
    if (this.items.length > 0) {
      if (this.items.every((item: MentionItem) => item.kind === 'skill')) return 'Skills';
      if (this.items.every((item: MentionItem) => item.kind === 'pr')) return 'Pull Request';
      if (this.items.every((item: MentionItem) => item.kind === 'file')) return '文件';
      if (this.items.every((item: MentionItem) => item.kind === 'thread')) return '会话';
      if (this.items.every((item: MentionItem) => item.kind === 'environment')) return '环境';
      if (this.items.every((item: MentionItem) => item.kind === 'model')) return '模型';
    }
    return '提及';
  }

  private badgeToneFor(item: MentionItem): BadgeTone {
    if (item.kind === 'skill') return 'info';
    if (item.kind === 'pr') {
      const state = (item.prState || '').trim().toLowerCase();
      if (state === 'merged') return 'success';
      if (state === 'closed') return 'danger';
      return 'info';
    }
    if (item.inCurrentProject === true && item.kind === 'file') return 'success';
    return 'neutral';
  }

  private badgeTextFor(item: MentionItem): string {
    if (item.kind === 'skill') return 'Skill';
    if (item.kind === 'pr') return 'PR';
    return mentionKindBadgeLabel(item.kind);
  }

  private iconFor(item: MentionItem): Resource {
    if (item.kind === 'skill') return $r('app.media.proj_icon_sparkles');
    if (item.kind === 'pr') return $r('app.media.ui_tab_pulls');
    if (item.kind === 'thread') return $r('app.media.ui_tab_chats');
    if (item.kind === 'environment') return $r('app.media.ui_env_desktop');
    if (item.fileKind === 'directory') return $r('app.media.ui_folder');
    return $r('app.media.ui_tool_file');
  }

  build() {
    Column({ space: 0 }) {
      Row({ space: Space.xs }) {
        Text(this.headerLabel())
          .fontSize(FontSize.badge)
          .lineHeight(LineHeight.badge)
          .fontWeight(Weight.semibold)
          .fontColor($r('app.color.muted'))
        if (this.query.trim()) {
          Text('@' + this.query.trim())
            .fontSize(FontSize.badge)
            .lineHeight(LineHeight.badge)
            .fontColor($r('app.color.primary_text'))
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .layoutWeight(1)
        } else {
          Text('@skill: · @pr:')
            .fontSize(FontSize.badge)
            .lineHeight(LineHeight.badge)
            .fontColor($r('app.color.muted_tertiary'))
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .layoutWeight(1)
        }
        if (this.loading) {
          LoadingProgress()
            .width(12)
            .height(12)
            .color($r('app.color.muted'))
            .accessibilityLevel('no')
        }
        Button({ type: ButtonType.Normal, stateEffect: true }) {
          Text('×')
            .fontSize(FontSize.callout)
            .fontColor($r('app.color.muted'))
        }
        .width(24)
        .height(24)
        .padding(0)
        .backgroundColor(Color.Transparent)
        .accessibilityText('关闭提及候选')
        .onClick(() => this.onDismiss())
      }
      .width('100%')
      .padding({ left: Space.sm, right: Space.xs, top: 6, bottom: 4 })
      .alignItems(VerticalAlign.Center)

      if (this.items.length > 0) {
        Scroll() {
          Column({ space: 0 }) {
            ForEach(this.items, (item: MentionItem, index: number) => {
              Button({ type: ButtonType.Normal, stateEffect: true }) {
                Row({ space: Space.xs }) {
                  if (item.kind === 'model') {
                    Row() {
                      ProviderLogo({ driver: item.providerDriver, model: item.model, logoSize: 15 })
                    }.width(18).height(18).justifyContent(FlexAlign.Center).alignItems(VerticalAlign.Center).flexShrink(0)
                  } else {
                    Image(this.iconFor(item))
                      .width(15)
                      .height(15)
                      .opacity(0.76)
                      .flexShrink(0)
                      .accessibilityLevel('no')
                  }
                  Text(item.label)
                    .fontSize(FontSize.callout)
                    .lineHeight(LineHeight.callout)
                    .fontWeight(Weight.medium)
                    .fontColor($r('app.color.ink'))
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                    .constraintSize({ maxWidth: item.kind === 'thread' || item.kind === 'pr' ? '48%' : '56%' })
                    .flexShrink(0)
                  if (item.description) {
                    Text(item.description)
                      .fontSize(FontSize.caption)
                      .lineHeight(LineHeight.caption)
                      .fontColor($r('app.color.muted'))
                      .maxLines(1)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                      .layoutWeight(1)
                      .textAlign(TextAlign.Start)
                  } else {
                    Blank()
                  }
                  StatusBadge({
                    text: this.badgeTextFor(item),
                    tone: this.badgeToneFor(item)
                  })
                }
                .width('100%')
                .padding({ left: Space.sm, right: Space.sm, top: 9, bottom: 9 })
                .alignItems(VerticalAlign.Center)
                .border({
                  width: { bottom: index === this.items.length - 1 ? 0 : 0.5 },
                  color: $r('app.color.border')
                })
              }
              .width('100%')
              .padding(0)
              .backgroundColor(Color.Transparent)
              .onClick(() => this.onSelect(item))
            }, (item: MentionItem) => item.id + '|' + item.kind + '|' + item.label + '|' + item.description + '|' + String(item.inCurrentProject === true))
          }
          .width('100%')
        }
        .constraintSize({ maxHeight: 192 })
        .scrollBar(BarState.Off)
        .edgeEffect(EdgeEffect.Spring)
        .width('100%')
      } else {
        Text(this.loading ? '正在搜索…' : '没有匹配的会话、环境、模型、Skill、PR 或文件')
          .fontSize(FontSize.caption)
          .lineHeight(LineHeight.caption)
          .fontColor($r('app.color.muted'))
          .width('100%')
          .padding({ left: Space.sm, right: Space.sm, top: 6, bottom: 10 })
      }
    }
    .id('composer-mention-popover')
    .width('100%')
    .backgroundColor($r('app.color.card'))
    .borderRadius(Radius.card)
    .border({ width: 1, color: $r('app.color.border') })
    .clip(true)
    .shadow({ radius: 12, color: '#1A000000', offsetX: 0, offsetY: 2 })
  }
}
