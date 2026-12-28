import { TopBar } from './ui/TopBar';
import { GroupCard } from './ui/GroupCard';
import { AppButton } from './ui/AppButton';
import { ProjectMonogram } from './ui/ProjectMonogram';
import { FontSize, LineHeight, Radius, Sizes, Space, Weight } from '../common/Theme';
import { ProjectIconView } from '../protocol/Projects';
import {
  THREAD_GROUP_NAME_MAX_LENGTH,
  THREAD_GROUP_PALETTE_COLORS,
  ThreadGroup,
  ThreadGroupDraft,
  ThreadGroupIcon,
  ThreadGroupIconKind,
  buildEditedThreadGroup,
  createThreadGroupDraft,
  isSingleEmoji,
  isValidMonogramText,
  searchThreadGroupLucideIcons
} from '../protocol/ThreadGroups';

@Component
export struct ThreadGroupEditPanel {
  group: ThreadGroup | undefined = undefined;
  existingIcon: ThreadGroupIcon | undefined = undefined;
  @State groupName: string = '';
  @State mode: ThreadGroupIconKind = 'lucide';
  @State color: string = 'blue';
  @State iconName: string = '';
  @State emoji: string = '';
  @State letters: string = '';
  @State iconSearch: string = '';
  @State error: string = '';
  @State busy: boolean = false;
  private originalName: string = '';
  private originalIcon: ThreadGroupIcon | undefined = undefined;
  private groupId: string = '';
  onClose: () => void = () => {};
  onSave: (draft: ThreadGroupDraft) => Promise<void> = async () => {};

  aboutToAppear(): void {
    if (this.group !== undefined) {
      const initial = createThreadGroupDraft(this.group, this.existingIcon);
      this.groupId = initial.id;
      this.originalName = initial.originalName;
      this.originalIcon = initial.originalIcon;
      this.groupName = initial.name;
      this.mode = initial.mode;
      this.color = initial.color;
      this.iconName = initial.iconName;
      this.emoji = initial.emoji;
      this.letters = initial.letters;
    }
  }

  private currentDraft(): ThreadGroupDraft {
    return {
      id: this.groupId,
      originalName: this.originalName,
      originalIcon: this.originalIcon,
      name: this.groupName,
      mode: this.mode,
      color: this.color,
      iconName: this.iconName,
      emoji: this.emoji,
      letters: this.letters
    };
  }

  private previewGroup(): ThreadGroup | null {
    if (!this.groupId) return null;
    return buildEditedThreadGroup(this.currentDraft());
  }

  private validationHint(): string {
    if (this.groupName.trim().length === 0) return '分组名称不能为空';
    if (this.mode === 'emoji') {
      const trimmed = this.emoji.trim();
      if (!trimmed) return '请输入单个 Emoji 表情';
      if (!(this.originalIcon?.kind === 'emoji' && this.originalIcon.emoji === trimmed) && !isSingleEmoji(trimmed)) {
        return '请输入单个合法 Emoji（不支持普通文本或多个 Emoji）';
      }
    } else if (this.mode === 'monogram') {
      const trimmed = this.letters.trim();
      if (!trimmed) return '请输入 1~2 个字母、数字或汉字';
      if (!(this.originalIcon?.kind === 'monogram' && this.originalIcon.text === this.letters) && !isValidMonogramText(trimmed)) {
        return '仅支持 1~2 个字母、数字或汉字';
      }
    }
    return '';
  }

  private iconViewOf(icon: ThreadGroupIcon | undefined): ProjectIconView | undefined {
    if (icon === undefined) return undefined;
    return {
      kind: icon.kind,
      name: icon.name || '',
      color: icon.color || '',
      emoji: icon.emoji || '',
      text: icon.text || ''
    };
  }

  private paletteFg(colorName: string): ResourceColor {
    switch (colorName) {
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
      case 'indigo': return $r('app.color.proj_icon_indigo_fg');
      case 'violet': return $r('app.color.proj_icon_violet_fg');
      case 'purple': return $r('app.color.proj_icon_purple_fg');
      case 'fuchsia': return $r('app.color.proj_icon_fuchsia_fg');
      case 'pink': return $r('app.color.proj_icon_pink_fg');
      case 'rose': return $r('app.color.proj_icon_rose_fg');
      case 'gray': return $r('app.color.proj_icon_gray_fg');
      default: return $r('app.color.proj_icon_blue_fg');
    }
  }

  private hasIconSelection(): boolean {
    return this.mode !== 'lucide' || this.iconName.trim().length > 0;
  }

  private async submit(): Promise<void> {
    if (this.busy) return;
    const next = this.previewGroup();
    if (next === null) {
      this.error = this.validationHint() || '请检查分组名称与图标设置';
      return;
    }
    this.busy = true;
    this.error = '';
    try {
      await this.onSave(this.currentDraft());
    } catch (err) {
      this.error = (err as Error).message || '保存分组失败';
    } finally {
      this.busy = false;
    }
  }

  @Builder
  modeChip(label: string, target: ThreadGroupIconKind) {
    Button({ type: ButtonType.Normal }) {
      Text(label)
        .fontSize(FontSize.callout)
        .fontWeight(this.mode === target ? Weight.semibold : Weight.medium)
        .fontColor(this.mode === target ? $r('app.color.on_prominent') : $r('app.color.ink'))
        .maxLines(1)
    }
    .layoutWeight(1)
    .height(36)
    .borderRadius(Radius.button)
    .backgroundColor(this.mode === target ? $r('app.color.prominent') : Color.Transparent)
    .onClick(() => {
      this.mode = target;
      this.error = '';
    })
  }

  build() {
    Column({ space: 0 }) {
      TopBar({
        title: '编辑分组',
        showBack: true,
        closeStyle: true,
        backLabel: '关闭编辑分组',
        onBack: () => this.onClose()
      }) {
        AppButton({
          label: this.busy ? '保存中…' : '保存',
          kind: 'text',
          disabled: this.busy || this.previewGroup() === null,
          onTap: () => { void this.submit(); }
        })
      }

      Scroll() {
        Column({ space: 0 }) {
          GroupCard({ title: '名称与预览' }) {
            Row({ space: Space.sm }) {
              if (this.previewGroup()?.icon !== undefined) {
                ProjectMonogram({
                  projectId: this.groupId,
                  name: this.groupName,
                  icon: this.iconViewOf(this.previewGroup()?.icon),
                  boxSize: 28
                })
              }
              TextInput({ text: this.groupName, placeholder: '分组名称' })
                .layoutWeight(1)
                .height(42)
                .maxLength(THREAD_GROUP_NAME_MAX_LENGTH)
                .fontSize(FontSize.body)
                .fontColor($r('app.color.ink'))
                .placeholderColor($r('app.color.placeholder'))
                .backgroundColor(Color.Transparent)
                .padding(0)
                .accessibilityText('分组名称')
                .onChange((value: string) => {
                  this.groupName = value;
                  this.error = '';
                })
            }
            .width('100%')
            .padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xs })
            .constraintSize({ minHeight: Sizes.formRowMin })
            .alignItems(VerticalAlign.Center)
          }

          GroupCard({ title: '分组图标（可选）' }) {
            Column({ space: Space.sm }) {
              Row({ space: 4 }) {
                this.modeChip('图标', 'lucide')
                this.modeChip('表情', 'emoji')
                this.modeChip('字母', 'monogram')
              }
              .width('100%')
              .padding(3)
              .borderRadius(Radius.button)
              .backgroundColor($r('app.color.control'))

              if (this.mode === 'lucide') {
                TextInput({ text: this.iconSearch, placeholder: '搜索图标（如 rocket、layers）' })
                  .width('100%')
                  .height(40)
                  .fontSize(FontSize.body)
                  .fontColor($r('app.color.ink'))
                  .placeholderColor($r('app.color.placeholder'))
                  .backgroundColor($r('app.color.control'))
                  .borderRadius(Radius.tool)
                  .padding({ left: 12, right: 12 })
                  .accessibilityText('搜索分组图标')
                  .onChange((value: string) => { this.iconSearch = value; })
              } else if (this.mode === 'emoji') {
                TextInput({ text: this.emoji, placeholder: '输入单个 Emoji，例如 🚀' })
                  .width('100%')
                  .height(40)
                  .maxLength(32)
                  .fontSize(FontSize.body)
                  .fontColor($r('app.color.ink'))
                  .placeholderColor($r('app.color.placeholder'))
                  .backgroundColor($r('app.color.control'))
                  .borderRadius(Radius.tool)
                  .padding({ left: 12, right: 12 })
                  .accessibilityText('分组 Emoji 表情')
                  .onChange((value: string) => {
                    this.emoji = value;
                    this.error = '';
                  })
              } else {
                TextInput({ text: this.letters, placeholder: '输入 1~2 个字母、数字或汉字' })
                  .width('100%')
                  .height(40)
                  .maxLength(8)
                  .fontSize(FontSize.body)
                  .fontColor($r('app.color.ink'))
                  .placeholderColor($r('app.color.placeholder'))
                  .backgroundColor($r('app.color.control'))
                  .borderRadius(Radius.tool)
                  .padding({ left: 12, right: 12 })
                  .accessibilityText('分组字母缩写')
                  .onChange((value: string) => {
                    this.letters = value;
                    this.error = '';
                  })
              }

              if (this.mode !== 'emoji') {
                Flex({ wrap: FlexWrap.Wrap, justifyContent: FlexAlign.Start }) {
                  ForEach(THREAD_GROUP_PALETTE_COLORS, (paletteColor: string) => {
                    Column() {
                      Row() {
                        Row()
                          .width(22)
                          .height(22)
                          .borderRadius(Radius.full)
                          .backgroundColor(this.paletteFg(paletteColor))
                      }
                      .width(30)
                      .height(30)
                      .borderRadius(Radius.full)
                      .justifyContent(FlexAlign.Center)
                      .alignItems(VerticalAlign.Center)
                      .border(this.color === paletteColor
                        ? { width: 2, color: this.paletteFg(paletteColor) }
                        : { width: 0 })
                    }
                    .width(40)
                    .height(40)
                    .justifyContent(FlexAlign.Center)
                    .alignItems(HorizontalAlign.Center)
                    .accessibilityText('颜色 ' + paletteColor + (this.color === paletteColor ? '，已选中' : ''))
                    .onClick(() => {
                      this.color = paletteColor;
                      if (this.mode === 'lucide' && !this.iconName) {
                        this.iconName = 'folder-code';
                      }
                    })
                  }, (paletteColor: string) => paletteColor + ':' + (this.color === paletteColor ? '1' : '0'))
                }.width('100%')
              }

              if (this.mode === 'lucide') {
                if (searchThreadGroupLucideIcons(this.iconSearch).length === 0) {
                  Text('没有匹配的图标')
                    .fontSize(FontSize.callout)
                    .fontColor($r('app.color.muted'))
                    .width('100%')
                    .padding({ top: Space.xs, bottom: Space.xs })
                } else {
                  Flex({ wrap: FlexWrap.Wrap, justifyContent: FlexAlign.Start }) {
                    ForEach(searchThreadGroupLucideIcons(this.iconSearch), (slug: string) => {
                      Column() {
                        ProjectMonogram({
                          projectId: this.groupId || slug,
                          name: slug,
                          icon: { kind: 'lucide', name: slug, color: this.color, emoji: '', text: '' },
                          boxSize: 26
                        })
                      }
                      .width(42)
                      .height(42)
                      .borderRadius(Radius.button)
                      .backgroundColor(this.iconName === slug ? $r('app.color.control') : Color.Transparent)
                      .border(this.iconName === slug
                        ? { width: 1.5, color: this.paletteFg(this.color) }
                        : { width: 0 })
                      .justifyContent(FlexAlign.Center)
                      .alignItems(HorizontalAlign.Center)
                      .accessibilityText('图标 ' + slug + (this.iconName === slug ? '，已选中' : ''))
                      .onClick(() => {
                        this.iconName = slug;
                        this.error = '';
                      })
                    }, (slug: string) => slug + ':' + this.color + ':' + (this.iconName === slug ? '1' : '0'))
                  }.width('100%')
                }
              }
            }
            .width('100%')
            .padding({ left: 14, right: 14, top: Space.sm, bottom: Space.sm })
          }

          if (this.validationHint() || this.error) {
            Text(this.error || this.validationHint())
              .fontSize(FontSize.caption)
              .lineHeight(LineHeight.caption)
              .fontColor($r('app.color.danger'))
              .padding({ left: Space.xxs, right: Space.xxs, top: Space.xs })
              .width('100%')
          }

          if (this.hasIconSelection()) {
            Column() {
              AppButton({
                label: '移除图标',
                kind: 'secondary',
                fill: true,
                disabled: this.busy,
                onTap: () => {
                  this.mode = 'lucide';
                  this.iconName = '';
                  this.error = '';
                }
              })
            }.width('100%').padding({ top: Space.sm })
          }
        }.width('100%').alignItems(HorizontalAlign.Start).padding({ left: Space.sm, right: Space.sm, bottom: Space.lg })
      }.width('100%').layoutWeight(1).align(Alignment.TopStart).edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
    }.width('100%').height('100%').backgroundColor($r('app.color.group')).foregroundColor($r('app.color.ink'))
  }
}
