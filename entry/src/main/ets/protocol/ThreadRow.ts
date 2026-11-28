// 首页会话行（对齐原版 Thread List V2）的纯展示逻辑。

/** 状态色调：run 主色、done 完成绿、wait 警告色、danger 危险色、neutral 次要色。 */
export type ThreadTone = 'run' | 'done' | 'wait' | 'danger' | 'neutral';

/** 首页右上角的状态文字 → 色调。空字符串表示没有状态，显示时间。 */
export function threadTone(status: string): ThreadTone {
  if (status === '运行中') return 'run';
  if (status === '已回复' || status === '已完成') return 'done';
  if (status === '等待批准' || status === '等待回答' || status === '访客消息' || status === '等待') return 'wait';
  if (status === '失败' || status === '用量受限') return 'danger';
  return 'neutral';
}

/** 紧凑相对时间：刚刚 / 8分钟 / 2小时 / 3天 / 11月2日（跨年带年份）。 */
export function compactTime(iso: string, nowMs: number): string {
  const value = Date.parse(iso);
  if (!Number.isFinite(value)) return '';
  const seconds = Math.max(0, Math.floor((nowMs - value) / 1000));
  if (seconds < 60) return '刚刚';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes + '分钟';
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + '小时';
  const days = Math.floor(hours / 24);
  if (days < 7) return days + '天';
  const date = new Date(value);
  const now = new Date(nowMs);
  const day = (date.getMonth() + 1) + '月' + date.getDate() + '日';
  return date.getFullYear() === now.getFullYear() ? day : date.getFullYear() + '年' + day;
}

/** Provider 图标种类。界面只显示图标，不显示具体模型名。 */
export type ProviderGlyph = 'claude' | 'openai' | 'gemini' | 'cursor' | 'generic' | 'none';

export function providerGlyph(providerInstanceId: string): ProviderGlyph {
  const id = providerInstanceId.trim().toLowerCase();
  if (!id) return 'none';
  if (id.includes('claude') || id.includes('anthropic')) return 'claude';
  if (id.includes('codex') || id.includes('openai') || id.includes('gpt')) return 'openai';
  if (id.includes('gemini') || id.includes('antigravity') || id.includes('google')) return 'gemini';
  if (id.includes('cursor')) return 'cursor';
  return 'generic';
}

export type ProviderLogoKind =
  'claude' | 'openai' | 'antigravity' | 'gemini' | 'cursor' |
  'grok' | 'opencode' | 'kiro' | 'muse' | 'pi' | 'fx' |
  'openrouter' | 'acp' | 'generic' | 'none';

/** 解析模型/Provider 对应的官方图标种类：优先按 driver / instanceId 识别，未命中时再按模型名回退。 */
export function providerLogoKind(driverOrInstanceId: string, model: string = ''): ProviderLogoKind {
  const primary = driverOrInstanceId.trim().toLowerCase();
  if (primary) {
    if (primary.includes('antigravity')) return 'antigravity';
    if (primary.includes('claude') || primary.includes('anthropic')) return 'claude';
    if (primary.includes('codex') || primary.includes('openai')) return 'openai';
    if (primary.includes('cursor')) return 'cursor';
    if (primary.includes('grok')) return 'grok';
    if (primary.includes('opencode')) return 'opencode';
    if (primary.includes('kiro')) return 'kiro';
    if (primary.includes('muse')) return 'muse';
    if (primary === 'pi' || primary.startsWith('pi-') || primary.startsWith('pi_') || primary.startsWith('pi/')) return 'pi';
    if (primary === 'fx' || primary.startsWith('fx-') || primary.startsWith('fx_')) return 'fx';
    if (primary.includes('openrouter')) return 'openrouter';
    if (primary === 'acp' || primary.includes('acpregistry') || primary.startsWith('acp-') || primary.startsWith('acp_')) return 'acp';
    if (primary.includes('gemini') || primary.includes('google')) return 'gemini';
  }
  const m = model.trim().toLowerCase();
  if (m) {
    if (m.includes('claude')) return 'claude';
    if (m.includes('gpt') || m.includes('codex') || /(?:^|\/)o[134](?:-|$)/.test(m)) return 'openai';
    if (m.includes('gemini')) return 'antigravity';
    if (m.includes('grok')) return 'grok';
    if (m.includes('cursor') || m.startsWith('composer-')) return 'cursor';
    if (m.includes('muse')) return 'muse';
  }
  return primary || m ? 'generic' : 'none';
}

/** 将服务端返回的多层模型名称精简为适合输入栏徽标旁展示的短名称。 */
export function shortModelDisplayName(name: string, slug: string = ''): string {
  let raw = name.trim() || slug.trim();
  if (!raw) return '';
  raw = raw.replace(/\s*·\s*routing group$/i, '').trim();
  raw = raw.replace(/^[^/]+\s+\/\s+/, '').trim();
  raw = raw.replace(/^(?:auto|codex|openai|anthropic|google|antigravity|cursor|yuanxinapi)\//i, '').trim();
  raw = raw.replace(/^[A-Z][\w.&\- ]{0,24}:\s+(?=\S)/, '').trim();
  if (/^Claude\s+[A-Za-z]/.test(raw)) raw = raw.slice('Claude '.length).trim();
  return raw || slug.trim() || name.trim();
}

const COMPOSER_FAMILY_PREFIXES: string[] = ['Claude ', 'GPT-', 'GPT ', 'Gemini ', 'Muse ', 'Grok '];
const COMPOSER_VARIANT_WORDS: string[] = [
  'pro', 'flash', 'mini', 'max', 'lite', 'nano', 'ultra', 'plus', 'fast', 'turbo',
  'preview', 'latest', 'thinking', 'reasoning', 'build', 'code', 'image', 'vision',
  'audio', 'live', 'custom', 'tools', 'exp', 'experimental', 'chat', 'tts', 'stt',
  'non', 'transcribe'
];
const COMPOSER_VERSION_WORD = /^v?\d+(?:\.\d+)*[a-z]?$/i;

function composerNativeFamilies(driver: string): string[] {
  const kind = providerLogoKind(driver);
  if (kind === 'claude') return ['Claude '];
  if (kind === 'openai') return ['GPT-', 'GPT '];
  if (kind === 'gemini' || kind === 'antigravity') return ['Gemini '];
  if (kind === 'grok') return ['Grok '];
  if (kind === 'muse') return ['Muse '];
  return [];
}

function composerNonVersionWords(value: string): string[] {
  return value
    .replace(/\(.*?\)/g, ' ')
    .split(/[\s-]+/)
    .filter((word: string) => word.length > 0 && !COMPOSER_VERSION_WORD.test(word));
}

function composerNamesModel(value: string): boolean {
  return composerNonVersionWords(value).some((word: string) =>
    !COMPOSER_VARIANT_WORDS.includes(word.toLowerCase()));
}

/** 对齐原版 modelShortName：在已展示 Provider 徽标的输入栏中进一步精简家族前缀（如 Gemini 4 Neon → 4 Neon）。 */
export function composerModelShortName(name: string, slug: string = '', driver: string = ''): string {
  const base = shortModelDisplayName(name, slug);
  if (!base) return '';
  const prefix = COMPOSER_FAMILY_PREFIXES.find((candidate: string) => base.startsWith(candidate));
  if (!prefix) return base;
  const rest = base.slice(prefix.length).trim();
  if (!rest) return base;
  const nativeFamilies = composerNativeFamilies(driver);
  const keep = nativeFamilies.includes(prefix)
    ? composerNonVersionWords(rest).length > 0
    : composerNamesModel(rest);
  if (!keep) return base;
  return /\s/.test(rest) ? rest : rest.replace(/-/g, ' ');
}

/** 第二行左侧：失败时显示错误摘要（单行），否则显示环境名。 */
export function threadSubline(status: string, lastError: string, environmentLabel: string): { text: string; error: boolean } {
  const error = lastError.replace(/\s+/g, ' ').trim();
  if ((status === '失败' || status === '用量受限') && error) return { text: error, error: true };
  return { text: environmentLabel, error: false };
}
