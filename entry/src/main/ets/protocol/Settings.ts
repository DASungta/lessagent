export function settingsMatch(query: string, keywords: string): boolean {
  return query.trim().toLowerCase().split(/\s+/).every(word => keywords.toLowerCase().includes(word));
}

export interface SystemBarTheme {
  windowBackgroundColor: string;
  statusBarContentColor: string;
  navigationBarContentColor: string;
}

export function isEffectiveDarkMode(appearance: string, systemColorMode: number): boolean {
  if (appearance === 'dark') return true;
  if (appearance === 'light') return false;
  return systemColorMode === 0;
}

export function systemBarThemeForDark(isDark: boolean): SystemBarTheme {
  return {
    windowBackgroundColor: isDark ? '#000000' : '#f1f3f5',
    statusBarContentColor: isDark ? '#E6FFFFFF' : '#181818',
    navigationBarContentColor: isDark ? '#E6FFFFFF' : '#181818'
  };
}

export function appearanceMode(value: string): number {
  if (value === 'system') return -1;
  if (value === 'light') return 1;
  if (value === 'dark') return 0;
  throw new Error('外观选项无效');
}

export function diagnosticSummary(version: string, environments: number, projects: number, archived: number): string {
  // Only fixed fields; never serialize environment objects, URLs, logs or messages.
  const counts = [environments, projects, archived];
  if (!counts.every(value => Number.isSafeInteger(value) && value >= 0)) throw new Error('诊断计数无效');
  if (!/^[a-zA-Z0-9.+_-]{1,64}$/.test(version)) throw new Error('版本信息无效');
  return `码度 (LessAgent)\n客户端版本: ${version}\n环境数: ${environments}\n项目数: ${projects}\n归档会话数: ${archived}\n平台: HarmonyOS\n不包含地址、账号、凭据或消息内容。`;
}

export function followUpDelivery(
  selected: string,
  running: boolean,
  preference: string,
  stopPending: boolean = false
): string {
  if (!['queue', 'steer'].includes(preference) || !['auto', 'queue', 'steer'].includes(selected)) {
    throw new Error('消息发送方式无效');
  }
  if (running && stopPending) return 'queue';
  return selected === 'auto' && running ? preference : selected;
}
