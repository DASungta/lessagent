import { compactArray, optionalRecord, record } from './Wire';

// Upstream alignment: t3code 73cfeaa6d59
// - packages/contracts/src/agentTools.ts
// - packages/shared/src/agentTools.ts
// - packages/shared/src/projectSettings.ts
// - packages/contracts/src/orchestrationV2.ts (thread.tool-overrides.set)

export const MCP_SERVER_NAME_MAX_CHARS: number = 48;
export const MCP_SERVER_NAME_PATTERN: RegExp = /^[a-z][a-z0-9_-]*$/;
export const T3_MCP_SERVER_NAME: string = 't3-code';
export const RESERVED_MCP_SERVER_NAMES: string[] = [T3_MCP_SERVER_NAME, 't3-code-direct'];

export const TOOLS_LIST_METHOD: string = 'tools.list';
export const TOOLS_AGENT_MCP_SERVERS_METHOD: string = 'tools.agentMcpServers';
export const THREAD_TOOL_OVERRIDES_SET_COMMAND: string = 'thread.tool-overrides.set';

const CONTROL_CHAR_PATTERN: RegExp = /[\u0000-\u001f\u007f]/;
const DATA_IMAGE_ICON_PATTERN: RegExp = /^data:image\/[a-z0-9.+-]+(?:;[a-z0-9.+-]+(?:=[a-z0-9.+-]+)?)*,.+$/i;
const HTTPS_ICON_PATTERN: RegExp = /^https:\/\/[^\s/$.?#][^\s]*$/i;
const MAX_ICON_URL_CHARS: number = 256 * 1024;

function hasOwn(target: Object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(target, key);
}

function sanitizeOptionalIconUrl(value: Object | undefined): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_ICON_URL_CHARS) return undefined;
  if (CONTROL_CHAR_PATTERN.test(trimmed)) return undefined;
  if (DATA_IMAGE_ICON_PATTERN.test(trimmed) || HTTPS_ICON_PATTERN.test(trimmed)) {
    return trimmed;
  }
  return undefined;
}

export function isValidMcpServerName(name: string): boolean {
  if (typeof name !== 'string') return false;
  if (name.length === 0 || name.length > MCP_SERVER_NAME_MAX_CHARS) return false;
  if (!MCP_SERVER_NAME_PATTERN.test(name)) return false;
  return !RESERVED_MCP_SERVER_NAMES.includes(name);
}

export interface McpServerVariableStoredAs {
  server: string;
  variable: string;
}

export interface McpServerVariable {
  name: string;
  value: string;
  sensitive: boolean;
  valueRedacted?: boolean;
  storedAs?: McpServerVariableStoredAs;
}

export interface McpServerOAuthSecretStoredAs {
  server: string;
}

export interface McpServerOAuthSecret {
  value: string;
  sensitive: boolean;
  valueRedacted?: boolean;
  storedAs?: McpServerOAuthSecretStoredAs;
}

export interface McpServerOAuth {
  clientId: string;
  issuer?: string;
  tokenEndpoint?: string;
  clientSecret?: McpServerOAuthSecret;
}

export interface McpStdioTransport {
  type: 'stdio';
  command: string;
  args: string[];
  env: McpServerVariable[];
}

export interface McpHttpTransport {
  type: 'http';
  url: string;
  headers: McpServerVariable[];
  oauth?: McpServerOAuth;
}

export type McpServerTransport = McpStdioTransport | McpHttpTransport;

export interface McpServerConfig {
  enabled: boolean;
  transport: McpServerTransport;
}

export interface McpServerProjectOverride {
  enabled: boolean;
  transport?: McpServerTransport;
}

export interface ThreadToolOverrides {
  mcpServers?: Record<string, boolean>;
  skills?: Record<string, boolean>;
}

export type AgentToolsMcpServerDefinedBy = 'settings' | 'project';

export interface AgentToolsMcpServer {
  name: string;
  summary: string;
  definedBy: AgentToolsMcpServerDefinedBy;
  settingsEnabled: boolean;
  enabled: boolean;
}

export interface AgentToolsSkill {
  name: string;
  description?: string;
  providers: string[];
  settingsEnabled: boolean;
  enabled: boolean;
}

export interface AgentToolsList {
  mcpServers: AgentToolsMcpServer[];
  skills: AgentToolsSkill[];
}

export interface AgentMcpServerSource {
  agent: string;
  driver: string;
  file: string;
  project?: string;
  disabled?: boolean;
}

export interface AgentMcpServer {
  name: string;
  transport?: McpServerTransport;
  unsupported?: 'sse';
  valuesToEnter: string[];
  dropped: string[];
  sources: AgentMcpServerSource[];
  icon?: string;
}

export interface EffectiveAgentToolsResult {
  mcpServers: Record<string, McpServerConfig>;
  disabledSkills: string[];
}

/** Variables as a provider needs them; a redacted value that never materialized is dropped. */
export function mcpServerVariableRecord(variables: McpServerVariable[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const variable of variables) {
    if (variable.valueRedacted === true && variable.value.length === 0) continue;
    out[variable.name] = variable.value;
  }
  return out;
}

/** What a row shows for a server: its command line or URL, never a secret. */
export function mcpServerTransportSummary(transport: McpServerTransport): string {
  if (transport.type === 'stdio') {
    const parts: string[] = [transport.command];
    for (const arg of transport.args) {
      parts.push(arg);
    }
    return parts.join(' ');
  }
  return transport.url;
}

function mcpServerNameBase(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^[^a-z]+/, '')
    .replace(/-+$/, '')
    .slice(0, MCP_SERVER_NAME_MAX_CHARS);
  return base.length > 0 ? base : 'server';
}

function numberedMcpServerName(base: string, suffix: number): string {
  const suffixText = String(suffix);
  return base.slice(0, MCP_SERVER_NAME_MAX_CHARS - suffixText.length - 1) + '-' + suffixText;
}

/** A name T3 accepts for a server an agent named `name`, unused among `taken`. */
export function suggestMcpServerName(name: string, taken: Set<string> | string[]): string {
  const takenSet: Set<string> = Array.isArray(taken) ? new Set<string>(taken) : taken;
  const base = mcpServerNameBase(name);
  const isFree = (candidate: string): boolean =>
    !takenSet.has(candidate) && !RESERVED_MCP_SERVER_NAMES.includes(candidate);
  if (isFree(base)) return base;
  for (let suffix = 2; ; suffix += 1) {
    const candidate = numberedMcpServerName(base, suffix);
    if (isFree(candidate)) return candidate;
  }
}

/** Whether `suggestMcpServerName` can pick `candidate` for a server an agent named `name`. */
export function isSuggestedMcpServerName(name: string, candidate: string): boolean {
  if (RESERVED_MCP_SERVER_NAMES.includes(candidate)) return false;
  const base = mcpServerNameBase(name);
  if (candidate === base) return true;
  const match = /-(\d+)$/.exec(candidate);
  if (match === null) return false;
  const suffix = Number(match[1]);
  return Number.isInteger(suffix) && suffix >= 2 && candidate === numberedMcpServerName(base, suffix);
}

export function isSkillDisabled(disabledSkills: string[], name: string): boolean {
  const lowered = name.toLowerCase();
  for (const entry of disabledSkills) {
    if (entry.toLowerCase() === lowered) return true;
  }
  return false;
}

/** Whether T3 itself gives agents a server named `name`, on the environment or in any project. */
export function isT3McpServer(
  mcpServers: Record<string, Object>,
  projectSettingsOverrides: Record<string, Object>,
  name: string
): boolean {
  if (hasOwn(mcpServers, name)) return true;
  const projectIds = Object.keys(projectSettingsOverrides);
  for (const projectId of projectIds) {
    const project = optionalRecord(projectSettingsOverrides[projectId]);
    if (project === undefined) continue;
    const projectServers = optionalRecord(project.mcpServers);
    if (projectServers === undefined || !hasOwn(projectServers, name)) continue;
    const override = optionalRecord(projectServers[name]);
    if (override !== undefined && override.transport !== undefined) {
      return true;
    }
  }
  return false;
}

/**
 * Whether T3's agent sessions skip the agent's own server `name`. A server T3 gives agents has its
 * own switch in `mcpServers`, so the list never reaches it.
 */
export function isAgentMcpServerOff(
  disabledAgentMcpServers: string[],
  mcpServers: Record<string, Object>,
  projectSettingsOverrides: Record<string, Object>,
  name: string
): boolean {
  return (
    disabledAgentMcpServers.includes(name) &&
    !isT3McpServer(mcpServers, projectSettingsOverrides, name)
  );
}

function switchesEqual(
  left: Record<string, boolean> | undefined,
  right: Record<string, boolean> | undefined
): boolean {
  const a: Record<string, boolean> = left !== undefined ? left : {};
  const b: Record<string, boolean> = right !== undefined ? right : {};
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  for (const key of aKeys) {
    if (!hasOwn(b, key) || a[key] !== b[key]) return false;
  }
  return true;
}

/** Equal overrides whatever their key order; absent and empty read alike. */
export function threadToolOverridesEqual(
  left: ThreadToolOverrides | undefined,
  right: ThreadToolOverrides | undefined
): boolean {
  return (
    switchesEqual(left !== undefined ? left.mcpServers : undefined, right !== undefined ? right.mcpServers : undefined) &&
    switchesEqual(left !== undefined ? left.skills : undefined, right !== undefined ? right.skills : undefined)
  );
}

/**
 * Environment disabled skills with per-name switches applied (`true` disables, `false` re-enables).
 * Matches upstream `mergeProjectDisabledSkills` (case-insensitive matching, sorted output).
 */
export function mergeDisabledSkills(
  baseDisabled: string[],
  overrides: Record<string, boolean>
): string[] {
  const disabled: Map<string, string> = new Map<string, string>();
  for (const name of baseDisabled) {
    disabled.set(name.toLowerCase(), name);
  }
  const overrideKeys = Object.keys(overrides);
  for (const name of overrideKeys) {
    const off = overrides[name];
    const lowered = name.toLowerCase();
    if (off) {
      const existing = disabled.get(lowered);
      disabled.set(lowered, existing !== undefined ? existing : name);
    } else {
      disabled.delete(lowered);
    }
  }
  const result: string[] = [];
  disabled.forEach((value: string) => {
    result.push(value);
  });
  result.sort();
  return result;
}

/**
 * Settings' tools with a thread's overrides applied: the thread wins. A server the settings don't
 * define is skipped; skill names match ignoring case.
 */
export function applyThreadToolOverrides(
  effectiveMcpServers: Record<string, McpServerConfig>,
  effectiveDisabledSkills: string[],
  overrides: ThreadToolOverrides | undefined
): EffectiveAgentToolsResult {
  const serverOverrides: Record<string, boolean> =
    overrides !== undefined && overrides.mcpServers !== undefined ? overrides.mcpServers : {};
  const skillOverrides: Record<string, boolean> =
    overrides !== undefined && overrides.skills !== undefined ? overrides.skills : {};
  const serverOverrideKeys = Object.keys(serverOverrides);
  const skillOverrideKeys = Object.keys(skillOverrides);
  if (serverOverrideKeys.length === 0 && skillOverrideKeys.length === 0) {
    return {
      mcpServers: effectiveMcpServers,
      disabledSkills: effectiveDisabledSkills
    };
  }
  const nextMcpServers: Record<string, McpServerConfig> = {};
  const effectiveNames = Object.keys(effectiveMcpServers);
  for (const name of effectiveNames) {
    const server = effectiveMcpServers[name];
    if (hasOwn(serverOverrides, name)) {
      nextMcpServers[name] = {
        enabled: serverOverrides[name],
        transport: server.transport
      };
    } else {
      nextMcpServers[name] = server;
    }
  }
  const disabledOverrides: Record<string, boolean> = {};
  for (const skillName of skillOverrideKeys) {
    disabledOverrides[skillName] = !skillOverrides[skillName];
  }
  const nextDisabledSkills = mergeDisabledSkills(effectiveDisabledSkills, disabledOverrides);
  return {
    mcpServers: nextMcpServers,
    disabledSkills: nextDisabledSkills
  };
}

export function buildAgentToolsListPayload(
  threadId?: string,
  projectId?: string
): Record<string, Object> {
  const payload: Record<string, Object> = {};
  if (threadId !== undefined) {
    const trimmed = threadId.trim();
    if (trimmed.length > 0) payload.threadId = trimmed;
  }
  if (projectId !== undefined) {
    const trimmed = projectId.trim();
    if (trimmed.length > 0) payload.projectId = trimmed;
  }
  return payload;
}

function parseStringArray(value: Object | undefined, trimNonEmpty: boolean): string[] {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  for (const item of value as Object[]) {
    if (typeof item !== 'string') continue;
    if (trimNonEmpty) {
      const trimmed = item.trim();
      if (trimmed.length > 0) result.push(trimmed);
    } else {
      result.push(item);
    }
  }
  return result;
}

function parseAgentToolsMcpServer(item: Object): AgentToolsMcpServer {
  const row = record(item);
  const name = typeof row.name === 'string' ? row.name.trim() : '';
  if (!isValidMcpServerName(name)) {
    throw new Error('无效的 MCP 服务名称');
  }
  if (row.definedBy !== 'settings' && row.definedBy !== 'project') {
    throw new Error('无效的 MCP 服务来源');
  }
  return {
    name,
    summary: typeof row.summary === 'string' ? row.summary : '',
    definedBy: row.definedBy as AgentToolsMcpServerDefinedBy,
    settingsEnabled: row.settingsEnabled === true,
    enabled: row.enabled === true
  };
}

function parseAgentToolsSkill(item: Object): AgentToolsSkill {
  const row = record(item);
  const name = typeof row.name === 'string' ? row.name.trim() : '';
  if (name.length === 0) {
    throw new Error('无效的技能名称');
  }
  const skill: AgentToolsSkill = {
    name,
    providers: parseStringArray(row.providers, true),
    settingsEnabled: row.settingsEnabled === true,
    enabled: row.enabled === true
  };
  if (typeof row.description === 'string') {
    skill.description = row.description;
  }
  return skill;
}

export function parseAgentToolsList(raw: Object): AgentToolsList {
  const root = record(raw);
  return {
    mcpServers: compactArray(root.mcpServers, parseAgentToolsMcpServer),
    skills: compactArray(root.skills, parseAgentToolsSkill)
  };
}

function parseMcpServerVariable(item: Object): McpServerVariable {
  const row = record(item);
  const name = typeof row.name === 'string' ? row.name.trim() : '';
  if (name.length === 0) {
    throw new Error('无效的 MCP 变量名称');
  }
  const variable: McpServerVariable = {
    name,
    value: typeof row.value === 'string' ? row.value : '',
    sensitive: row.sensitive === true
  };
  if (typeof row.valueRedacted === 'boolean') {
    variable.valueRedacted = row.valueRedacted;
  }
  const storedAs = optionalRecord(row.storedAs);
  if (storedAs !== undefined) {
    const server = typeof storedAs.server === 'string' ? storedAs.server.trim() : '';
    const varName = typeof storedAs.variable === 'string' ? storedAs.variable.trim() : '';
    if (server.length > 0 && varName.length > 0) {
      variable.storedAs = { server, variable: varName };
    }
  }
  return variable;
}

function parseMcpServerOAuth(value: Object | undefined): McpServerOAuth | undefined {
  const row = optionalRecord(value);
  if (row === undefined) return undefined;
  const clientId = typeof row.clientId === 'string' ? row.clientId.trim() : '';
  if (clientId.length === 0) return undefined;
  const oauth: McpServerOAuth = { clientId };
  if (typeof row.issuer === 'string' && row.issuer.trim().length > 0) {
    oauth.issuer = row.issuer.trim();
  }
  if (typeof row.tokenEndpoint === 'string' && row.tokenEndpoint.trim().length > 0) {
    oauth.tokenEndpoint = row.tokenEndpoint.trim();
  }
  const secretRow = optionalRecord(row.clientSecret);
  if (secretRow !== undefined) {
    const secret: McpServerOAuthSecret = {
      value: typeof secretRow.value === 'string' ? secretRow.value : '',
      sensitive: secretRow.sensitive === true
    };
    if (typeof secretRow.valueRedacted === 'boolean') {
      secret.valueRedacted = secretRow.valueRedacted;
    }
    const storedAs = optionalRecord(secretRow.storedAs);
    if (storedAs !== undefined && typeof storedAs.server === 'string' && storedAs.server.trim().length > 0) {
      secret.storedAs = { server: storedAs.server.trim() };
    }
    oauth.clientSecret = secret;
  }
  return oauth;
}

function parseMcpServerTransport(value: Object | undefined): McpServerTransport | undefined {
  const row = optionalRecord(value);
  if (row === undefined) return undefined;
  if (row.type === 'stdio') {
    const command = typeof row.command === 'string' ? row.command.trim() : '';
    if (command.length === 0) return undefined;
    return {
      type: 'stdio',
      command,
      args: parseStringArray(row.args, false),
      env: compactArray(row.env, parseMcpServerVariable)
    };
  }
  if (row.type === 'http') {
    const url = typeof row.url === 'string' ? row.url.trim() : '';
    if (url.length === 0) return undefined;
    const http: McpHttpTransport = {
      type: 'http',
      url,
      headers: compactArray(row.headers, parseMcpServerVariable)
    };
    const oauth = parseMcpServerOAuth(row.oauth);
    if (oauth !== undefined) {
      http.oauth = oauth;
    }
    return http;
  }
  return undefined;
}

function parseAgentMcpServerSource(item: Object): AgentMcpServerSource {
  const row = record(item);
  const agent = typeof row.agent === 'string' ? row.agent : '';
  const driver = typeof row.driver === 'string' ? row.driver : '';
  const file = typeof row.file === 'string' ? row.file : '';
  if (agent.length === 0 || file.length === 0) {
    throw new Error('无效的 Agent MCP 来源');
  }
  const source: AgentMcpServerSource = { agent, driver, file };
  if (typeof row.project === 'string') {
    source.project = row.project;
  }
  if (typeof row.disabled === 'boolean') {
    source.disabled = row.disabled;
  }
  return source;
}

function parseAgentMcpServer(item: Object): AgentMcpServer {
  const row = record(item);
  const name = typeof row.name === 'string' ? row.name : '';
  if (name.trim().length === 0) {
    throw new Error('无效的 Agent MCP 服务名称');
  }
  const server: AgentMcpServer = {
    name,
    valuesToEnter: parseStringArray(row.valuesToEnter, false),
    dropped: parseStringArray(row.dropped, false),
    sources: compactArray(row.sources, parseAgentMcpServerSource)
  };
  const transport = parseMcpServerTransport(row.transport);
  if (transport !== undefined) {
    server.transport = transport;
  }
  if (row.unsupported === 'sse') {
    server.unsupported = 'sse';
  }
  const icon = sanitizeOptionalIconUrl(row.icon);
  if (icon !== undefined) {
    server.icon = icon;
  }
  return server;
}

export function parseAgentMcpServers(raw: Object): AgentMcpServer[] {
  if (Array.isArray(raw)) {
    return compactArray(raw, parseAgentMcpServer);
  }
  const root = record(raw);
  return compactArray(root.servers, parseAgentMcpServer);
}

export function parseThreadToolOverrides(raw: Object | undefined): ThreadToolOverrides {
  const row = optionalRecord(raw);
  if (row === undefined) return {};
  const result: ThreadToolOverrides = {};
  const rawServers = optionalRecord(row.mcpServers);
  if (rawServers !== undefined) {
    const mcpServers: Record<string, boolean> = {};
    const keys = Object.keys(rawServers);
    let hasAny = false;
    for (const key of keys) {
      const trimmed = key.trim();
      if (trimmed.length === 0) continue;
      if (typeof rawServers[key] === 'boolean') {
        mcpServers[trimmed] = rawServers[key] as boolean;
        hasAny = true;
      }
    }
    if (hasAny) result.mcpServers = mcpServers;
  }
  const rawSkills = optionalRecord(row.skills);
  if (rawSkills !== undefined) {
    const skills: Record<string, boolean> = {};
    const keys = Object.keys(rawSkills);
    let hasAny = false;
    for (const key of keys) {
      const trimmed = key.trim();
      if (trimmed.length === 0) continue;
      if (typeof rawSkills[key] === 'boolean') {
        skills[trimmed] = rawSkills[key] as boolean;
        hasAny = true;
      }
    }
    if (hasAny) result.skills = skills;
  }
  return result;
}

/**
 * Updates a single MCP server or skill toggle while preserving all unrelated thread overrides.
 * When `toolsList` is supplied, any existing override inferred from `enabled !== settingsEnabled`
 * that is absent from `current` is also preserved before applying the targeted change.
 */
export function updateThreadToolOverrides(
  current: ThreadToolOverrides | undefined,
  kind: 'mcpServer' | 'skill',
  name: string,
  enabled: boolean,
  toolsList?: AgentToolsList
): ThreadToolOverrides {
  const trimmedName = name.trim();
  if (trimmedName.length === 0) {
    throw new Error('工具名称无效');
  }
  const mcpServers: Record<string, boolean> = {};
  const skills: Record<string, boolean> = {};
  if (toolsList !== undefined) {
    for (const server of toolsList.mcpServers) {
      if (server.enabled !== server.settingsEnabled) {
        mcpServers[server.name] = server.enabled;
      }
    }
    for (const skill of toolsList.skills) {
      if (skill.enabled !== skill.settingsEnabled) {
        skills[skill.name] = skill.enabled;
      }
    }
  }
  if (current !== undefined && current.mcpServers !== undefined) {
    for (const key of Object.keys(current.mcpServers)) {
      const val = current.mcpServers[key];
      if (typeof val === 'boolean') mcpServers[key] = val;
    }
  }
  if (current !== undefined && current.skills !== undefined) {
    for (const key of Object.keys(current.skills)) {
      const val = current.skills[key];
      if (typeof val === 'boolean') skills[key] = val;
    }
  }
  if (kind === 'mcpServer') {
    mcpServers[trimmedName] = enabled;
  } else {
    skills[trimmedName] = enabled;
  }
  const next: ThreadToolOverrides = {};
  if (Object.keys(mcpServers).length > 0) next.mcpServers = mcpServers;
  if (Object.keys(skills).length > 0) next.skills = skills;
  return next;
}

export function buildThreadToolOverridesCommand(
  threadId: string,
  overrides: ThreadToolOverrides,
  commandId: string
): Record<string, Object> {
  const trimmedThreadId = threadId.trim();
  if (trimmedThreadId.length === 0) {
    throw new Error('缺少有效的会话标识');
  }
  const trimmedCommandId = commandId.trim();
  if (trimmedCommandId.length === 0) {
    throw new Error('缺少有效的命令标识');
  }
  const toolOverrides: Record<string, Object> = {};
  if (overrides.mcpServers !== undefined) {
    const mcpServers: Record<string, boolean> = {};
    const keys = Object.keys(overrides.mcpServers);
    for (const key of keys) {
      const trimmedKey = key.trim();
      if (trimmedKey.length === 0) continue;
      const val = overrides.mcpServers[key];
      if (typeof val === 'boolean') {
        mcpServers[trimmedKey] = val;
      }
    }
    toolOverrides.mcpServers = mcpServers;
  }
  if (overrides.skills !== undefined) {
    const skills: Record<string, boolean> = {};
    const keys = Object.keys(overrides.skills);
    for (const key of keys) {
      const trimmedKey = key.trim();
      if (trimmedKey.length === 0) continue;
      const val = overrides.skills[key];
      if (typeof val === 'boolean') {
        skills[trimmedKey] = val;
      }
    }
    toolOverrides.skills = skills;
  }
  const command: Record<string, Object> = {
    'type': THREAD_TOOL_OVERRIDES_SET_COMMAND,
    'commandId': trimmedCommandId,
    'threadId': trimmedThreadId,
    'toolOverrides': toolOverrides
  };
  return command;
}
