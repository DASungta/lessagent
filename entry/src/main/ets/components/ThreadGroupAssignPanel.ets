import { TopBar } from './ui/TopBar';
import { GroupCard } from './ui/GroupCard';
import { AppButton } from './ui/AppButton';
import { ProjectMonogram } from './ui/ProjectMonogram';
import { FontSize, LineHeight, Radius, Sizes, Space, Weight } from '../common/Theme';
import { ProjectIconView, ScopedThread } from '../protocol/Projects';
import {
  THREAD_GROUP_NAME_MAX_LENGTH,
  ThreadGroup,
  ThreadGroupIcon,
  threadGroupIconKey,
  threadGroupName
} from '../protocol/ThreadGroups';

@Component
export struct ThreadGroupAssignPanel {
  thread: ScopedThread | undefined = undefined;
  currentGroup: ThreadGroup | null = null;
  @Prop groups: ThreadGroup[] = [];
  @State newName: string = '';
  @State query: string = '';
  @State error: string = '';
  @State busy: boolean = false;
  onClose: () => void = () => {};
  onJoinGroup: (thread: ScopedThread, group: ThreadGroup) => Promise<void> = async () => {};
  onCreateGroup: (thread: ScopedThread, name: string) => Promise<void> = async () => {};
  onRemoveGroup: (thread: ScopedThread) => Promise<void> = async () => {};

  private filteredGroups(): ThreadGroup[] {
    const needle = this.query.trim().toLowerCase();
    if (!needle) return this.groups;
    return this.groups.filter((item: ThreadGroup) => item.name.toLowerCase().includes(needle));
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

  private async submitCreate(): Promise<void> {
    if (!this.thread || this.busy) return;
    const valid = threadGroupName(this.newName);
    if (valid === null) {
      this.error = '请输入有效的分组名称';
      return;
    }
    this.busy = true;
    this.error = '';
    try {
      await this.onCreateGroup(this.thread, valid);
    } catch (err) {
      this.error = (err as Error).message || '加入分组失败';
    } finally {
      this.busy = false;
    }
  }

  private async submitJoin(group: ThreadGroup): Promise<void> {
    if (!this.thread || this.busy) return;
    if (this.currentGroup !== null && this.currentGroup.id === group.id) {
      this.onClose();
      return;
    }
    this.busy = true;
    this.error = '';
    try {
      await this.onJoinGroup(this.thread, group);
    } catch (err) {
      this.error = (err as Error).message || '加入分组失败';
    } finally {
      this.busy = false;
    }
  }

  private async submitRemove(): Promise<void> {
    if (!this.thread || this.busy) return;
    this.busy = true;
    this.error = '';
    try {
      await this.onRemoveGroup(this.thread);
    } catch (err) {
      this.error = (err as Error).message || '移出分组失败';
    } finally {
      this.busy = false;
    }
  }

  build() {
    Column({ space: 0 }) {
      TopBar({
        title: this.currentGroup !== null ? '移至分组' : '加入分组',
        subtitle: this.thread ? this.thread.label : '',
        showBack: true,
        closeStyle: true,
        backLabel: '关闭分组选择',
        onBack: () => this.onClose()
      })

      Scroll() {
        Column({ space: 0 }) {
          GroupCard({
            title: '新建分组',
            footnote: '同组会话会聚拢展示，支持跨项目和跨环境。若名称与已有分组相同，将直接加入该分组。'
          }) {
            Column({ space: Space.xs }) {
              TextInput({ text: this.newName, placeholder: '输入新分组名称' })
                .width('100%')
                .height(42)
                .maxLength(THREAD_GROUP_NAME_MAX_LENGTH)
                .fontSize(FontSize.body)
                .fontColor($r('app.color.ink'))
                .placeholderColor($r('app.color.placeholder'))
                .backgroundColor($r('app.color.control'))
                .borderRadius(Radius.tool)
                .padding({ left: 12, right: 12 })
                .accessibilityText('新分组名称')
                .onChange((value: string) => {
                  this.newName = value;
                  this.error = '';
                })
              AppButton({
                label: this.busy ? '提交中…' : '创建并加入',
                kind: 'primary',
                fill: true,
                compact: true,
                disabled: this.busy || threadGroupName(this.newName) === null,
                onTap: () => { void this.submitCreate(); }
              })
            }
            .width('100%')
            .padding({ left: 14, right: 14, top: Space.xs, bottom: Space.sm })
          }

          if (this.groups.length > 0) {
            GroupCard({ title: '选择已有分组' }) {
              if (this.groups.length > 5) {
                Row() {
                  TextInput({ text: this.query, placeholder: '筛选已有分组' })
                    .width('100%')
                    .height(38)
                    .fontSize(FontSize.body)
                    .fontColor($r('app.color.ink'))
                    .placeholderColor($r('app.color.placeholder'))
                    .backgroundColor($r('app.color.control'))
                    .borderRadius(Radius.tool)
                    .padding({ left: 12, right: 12 })
                    .accessibilityText('筛选已有分组')
                    .onChange((value: string) => { this.query = value; })
                }
                .width('100%')
                .padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xs })
              }
              ForEach(this.filteredGroups(), (group: ThreadGroup, index: number) => {
                Button({ type: ButtonType.Normal }) {
                  Row({ space: Space.sm }) {
                    if (group.icon !== undefined) {
                      ProjectMonogram({
                        projectId: group.id,
                        name: group.name,
                        icon: this.iconViewOf(group.icon),
                        boxSize: 22
                      })
                    }
                    Text(group.name)
                      .fontSize(FontSize.body)
                      .lineHeight(LineHeight.body)
                      .fontWeight(Weight.medium)
                      .fontColor($r('app.color.ink'))
                      .maxLines(1)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                      .layoutWeight(1)
                    if (this.currentGroup !== null && this.currentGroup.id === group.id) {
                      Image($r('app.media.ui_check'))
                        .width(16)
                        .height(16)
                        .fillColor($r('app.color.primary_text'))
                        .accessibilityLevel('no')
                    }
                  }.width('100%').alignItems(VerticalAlign.Center)
                }
                .width('100%')
                .backgroundColor(Color.Transparent)
                .padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xs })
                .constraintSize({ minHeight: Sizes.formRowMin })
                .border({
                  width: { top: (index === 0 && this.groups.length <= 5) ? 0 : Sizes.hairline },
                  color: { top: $r('app.color.separator') }
                })
                .enabled(!this.busy)
                .accessibilityText(group.name + (this.currentGroup?.id === group.id ? '，当前所在分组' : ''))
                .onClick(() => { void this.submitJoin(group); })
              }, (group: ThreadGroup) => group.id + ':' + group.name + ':' + threadGroupIconKey(group.icon))
            }
          }

          if (this.currentGroup !== null) {
            Column() {
              AppButton({
                label: '移出当前分组（' + this.currentGroup.name + '）',
                kind: 'danger',
                fill: true,
                disabled: this.busy,
                onTap: () => { void this.submitRemove(); }
              })
            }.width('100%').padding({ top: Space.md })
          }

          if (this.error) {
            Text(this.error)
              .fontSize(FontSize.callout)
              .lineHeight(LineHeight.callout)
              .fontColor($r('app.color.danger'))
              .padding({ left: Space.xxs, right: Space.xxs, top: Space.sm })
              .width('100%')
          }
        }.width('100%').alignItems(HorizontalAlign.Start).padding({ left: Space.sm, right: Space.sm, bottom: Space.lg })
      }.width('100%').layoutWeight(1).align(Alignment.TopStart).edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
    }.width('100%').height('100%').backgroundColor($r('app.color.group')).foregroundColor($r('app.color.ink'))
  }
}
