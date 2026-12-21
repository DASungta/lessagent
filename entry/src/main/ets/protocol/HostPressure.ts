// Upstream HostPressure telemetry & dismissal state ported from t3code 73cfeaa6d59
// (resourceTelemetry.ts, hostPressureDismissals.ts, hostPressureAgentUsage.ts, formatBytes.ts).
// Pure ArkTS-strict TypeScript with zero relative imports.

export type HostPressureLevel = 'none' | 'elevated' | 'severe';
export type HostPressureKind = 'memory' | 'disk' | 'cpu' | 'io';
export type HostPressureHide = 'untilClear' | 'hour' | 'tomorrow';

/** Most actionable first: memory and disk failures end turns, overload only slows them. */
export const HOST_PRESSURE_KINDS: HostPressureKind[] = ['memory', 'disk', 'cpu', 'io'];

export interface HostPressureAgent {
  threadId: string | null;
  agent: string;
  memoryBytes: number;
  cpuCores: number | null;
}

export interface HostPressureMacOSMemory {
  since: number;
  agentBytes: number | null;
}

export interface HostPressureSevereSince {
  memory?: number;
  disk?: number;
  cpu?: number;
  io?: number;
}

export interface HostPressure {
  memory: HostPressureLevel;
  cpu: HostPressureLevel;
  io: HostPressureLevel;
  disk: HostPressureLevel;
  diskFreeBytes: number | null;
  heaviestAgents: HostPressureAgent[];
  macOSMemory?: HostPressureMacOSMemory | null;
  severeSince?: HostPressureSevereSince;
}

export interface HostPressureDismissal {
  environmentId: string;
  kind: HostPressureKind;
  since: number | null;
  until: number | null;
}

export interface HostPressureTarget {
  environmentId: string;
  pressure: HostPressure;
}

export interface ShownHostPressure extends HostPressureTarget {
  kinds: HostPressureKind[];
}

export interface StrainedAgentView {
  threadId: string | null;
  runId: string;
  agent: string;
  title: string;
  usageText: string;
  memoryBytes: number;
  cpuCores: number | null;
}

export interface StrainedMachineView extends ShownHostPressure {
  localId: string;
  environmentId: string;
  label: string;
  pressure: HostPressure;
  kinds: HostPressureKind[];
  canForceStop: boolean;
  agents?: StrainedAgentView[];
}

export interface HostPressureMachineInput {
  localId: string;
  environmentId: string;
  label: string;
  connected: boolean;
  pressure: HostPressure | undefined;
  canForceStop: boolean;
  threadTitles?: Record<string, string>;
  threadRunIds?: Record<string, string>;
}

export const CALM_HOST_PRESSURE: HostPressure = {
  memory: 'none',
  cpu: 'none',
  io: 'none',
  disk: 'none',
  diskFreeBytes: null,
  heaviestAgents: []
};

const HOUR_MS: number = 60 * 60 * 1000;

function hasOwn(target: Object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(target, key);
}

function isPlainRecord(value: Object | null | undefined): boolean {
  return value !== null && value !== undefined && typeof value === 'object' && !Array.isArray(value);
}

function pressureRank(level: HostPressureLevel): number {
  if (level === 'severe') return 2;
  if (level === 'elevated') return 1;
  return 0;
}

function parseLevel(value: Object | null | undefined): HostPressureLevel | undefined {
  if (typeof value !== 'string') return undefined;
  if (value === 'none') return 'none';
  if (value === 'elevated') return 'elevated';
  if (value === 'severe') return 'severe';
  return undefined;
}

function parseKind(value: Object | null | undefined): HostPressureKind | undefined {
  if (typeof value !== 'string') return undefined;
  if (value === 'memory') return 'memory';
  if (value === 'disk') return 'disk';
  if (value === 'cpu') return 'cpu';
  if (value === 'io') return 'io';
  return undefined;
}

function parseNonNegativeInt(value: Object | null | undefined): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return Math.floor(value);
  }
  return undefined;
}

function pressureLevelForKind(pressure: HostPressure, kind: HostPressureKind): HostPressureLevel {
  if (kind === 'memory') return pressure.memory;
  if (kind === 'disk') return pressure.disk;
  if (kind === 'cpu') return pressure.cpu;
  return pressure.io;
}

function severeSinceForKind(
  severeSince: HostPressureSevereSince | undefined,
  kind: HostPressureKind
): number | undefined {
  if (severeSince === undefined) return undefined;
  if (kind === 'memory') return severeSince.memory;
  if (kind === 'disk') return severeSince.disk;
  if (kind === 'cpu') return severeSince.cpu;
  return severeSince.io;
}

function episodeOf(pressure: HostPressure, kind: HostPressureKind): number | null {
  if (kind === 'memory' && pressure.macOSMemory !== undefined && pressure.macOSMemory !== null) {
    return pressure.macOSMemory.since;
  }
  const since = severeSinceForKind(pressure.severeSince, kind);
  return since !== undefined ? since : null;
}

export function worstHostPressureLevel(pressure: HostPressure): HostPressureLevel {
  const levels: HostPressureLevel[] = [pressure.memory, pressure.cpu, pressure.io, pressure.disk];
  let worst: HostPressureLevel = 'none';
  for (let i = 0; i < levels.length; i += 1) {
    if (pressureRank(levels[i]) > pressureRank(worst)) {
      worst = levels[i];
    }
  }
  return worst;
}

/** Most actionable first: memory and disk failures end turns, overload only slows them. */
export function severeHostPressureKinds(pressure: HostPressure): HostPressureKind[] {
  const severe: HostPressureKind[] = [];
  for (let i = 0; i < HOST_PRESSURE_KINDS.length; i += 1) {
    const kind = HOST_PRESSURE_KINDS[i];
    if (pressureLevelForKind(pressure, kind) === 'severe') {
      severe.push(kind);
    }
  }
  return severe;
}

/** macOS only measures agent memory. Linux ranks by the higher pressure, memory on a tie. */
export function hostPressureRanking(pressure: HostPressure): 'memory' | 'cpu' {
  if (pressure.macOSMemory !== undefined && pressure.macOSMemory !== null) {
    return 'memory';
  }
  return pressureRank(pressure.cpu) > pressureRank(pressure.memory) ? 'cpu' : 'memory';
}

/** macOS warns before critical pressure can suspend the whole app. */
export function hostPressureWarningKinds(pressure: HostPressure): HostPressureKind[] {
  const severe = severeHostPressureKinds(pressure);
  if (pressure.macOSMemory === null) {
    return severe.filter((kind: HostPressureKind): boolean => kind !== 'memory');
  }
  if (pressure.macOSMemory !== undefined && pressure.memory === 'elevated') {
    const result: HostPressureKind[] = ['memory'];
    for (let i = 0; i < severe.length; i += 1) {
      result.push(severe[i]);
    }
    return result;
  }
  return severe;
}

/** The thread's agent when it is among the heaviest during a warning. */
export function hostPressureCulprit(
  pressure: HostPressure | undefined,
  threadId: string
): HostPressureAgent | null {
  if (
    pressure === undefined ||
    ((pressure.macOSMemory === undefined || pressure.macOSMemory === null) &&
      pressure.memory !== 'severe' &&
      pressure.cpu !== 'severe')
  ) {
    return null;
  }
  for (let i = 0; i < pressure.heaviestAgents.length; i += 1) {
    const agent = pressure.heaviestAgents[i];
    if (agent.threadId === threadId) {
      return agent;
    }
  }
  return null;
}

/** Parses a wire HostPressure payload, returning undefined when malformed. */
export function parseHostPressure(value: Object | null | undefined): HostPressure | undefined {
  if (!isPlainRecord(value)) return undefined;
  const raw = value as Record<string, Object | null | undefined>;
  const memory = parseLevel(raw.memory);
  const cpu = parseLevel(raw.cpu);
  const io = parseLevel(raw.io);
  const disk = parseLevel(raw.disk);
  if (memory === undefined || cpu === undefined || io === undefined || disk === undefined) {
    return undefined;
  }
  const diskFreeParsed = parseNonNegativeInt(raw.diskFreeBytes);
  const diskFreeBytes: number | null = diskFreeParsed !== undefined ? diskFreeParsed : null;

  const heaviestAgents: HostPressureAgent[] = [];
  if (Array.isArray(raw.heaviestAgents)) {
    const list = raw.heaviestAgents as (Object | null | undefined)[];
    for (let i = 0; i < list.length; i += 1) {
      const item = list[i];
      if (!isPlainRecord(item)) continue;
      const row = item as Record<string, Object | null | undefined>;
      const agentName = typeof row.agent === 'string' ? row.agent.trim() : '';
      const memBytes = parseNonNegativeInt(row.memoryBytes);
      if (agentName.length === 0 || memBytes === undefined) continue;
      const threadId =
        typeof row.threadId === 'string' && row.threadId.trim().length > 0
          ? row.threadId.trim()
          : null;
      const cpuCores =
        typeof row.cpuCores === 'number' && Number.isFinite(row.cpuCores) && row.cpuCores >= 0
          ? row.cpuCores
          : null;
      heaviestAgents.push({
        threadId,
        agent: agentName,
        memoryBytes: memBytes,
        cpuCores
      });
    }
  }

  const parsed: HostPressure = {
    memory,
    cpu,
    io,
    disk,
    diskFreeBytes,
    heaviestAgents
  };

  if (hasOwn(raw, 'macOSMemory') && raw.macOSMemory !== undefined) {
    if (raw.macOSMemory === null) {
      parsed.macOSMemory = null;
    } else if (isPlainRecord(raw.macOSMemory)) {
      const mac = raw.macOSMemory as Record<string, Object | null | undefined>;
      const since = parseNonNegativeInt(mac.since);
      if (since !== undefined) {
        const agentBytesParsed = parseNonNegativeInt(mac.agentBytes);
        parsed.macOSMemory = {
          since,
          agentBytes: agentBytesParsed !== undefined ? agentBytesParsed : null
        };
      }
    }
  }

  if (hasOwn(raw, 'severeSince') && isPlainRecord(raw.severeSince)) {
    const rawSince = raw.severeSince as Record<string, Object | null | undefined>;
    const severeSince: HostPressureSevereSince = {};
    const memSince = parseNonNegativeInt(rawSince.memory);
    if (memSince !== undefined) severeSince.memory = memSince;
    const diskSince = parseNonNegativeInt(rawSince.disk);
    if (diskSince !== undefined) severeSince.disk = diskSince;
    const cpuSince = parseNonNegativeInt(rawSince.cpu);
    if (cpuSince !== undefined) severeSince.cpu = cpuSince;
    const ioSince = parseNonNegativeInt(rawSince.io);
    if (ioSince !== undefined) severeSince.io = ioSince;
    parsed.severeSince = severeSince;
  }

  return parsed;
}

/** Forward-compatible parser for persisted HostPressureDismissal arrays. */
export function parseHostPressureDismissals(
  value: Object | null | undefined
): HostPressureDismissal[] {
  if (!Array.isArray(value)) return [];
  const items = value as (Object | null | undefined)[];
  const parsed: HostPressureDismissal[] = [];
  for (let i = 0; i < items.length; i += 1) {
    const rawItem = items[i];
    if (!isPlainRecord(rawItem)) continue;
    const row = rawItem as Record<string, Object | null | undefined>;
    const environmentId = typeof row.environmentId === 'string' ? row.environmentId.trim() : '';
    const kind = parseKind(row.kind);
    if (environmentId.length === 0 || kind === undefined) continue;

    let since: number | null = null;
    if (row.since !== null && row.since !== undefined) {
      if (typeof row.since !== 'number' || !Number.isFinite(row.since)) continue;
      since = row.since;
    }

    let until: number | null = null;
    if (row.until !== null && row.until !== undefined) {
      if (typeof row.until !== 'number' || !Number.isFinite(row.until)) continue;
      until = row.until;
    }

    parsed.push({ environmentId, kind, since, until });
  }
  return parsed;
}

/**
 * Warning kinds not hidden. A timed hide lasts until its time; "until it clears" covers one
 * episode, so the problem returning, or a gap nobody watched, shows it again.
 */
export function shownHostPressureKinds(
  dismissals: HostPressureDismissal[],
  target: HostPressureTarget,
  now: number
): HostPressureKind[] {
  const warningKinds = hostPressureWarningKinds(target.pressure);
  const visible: HostPressureKind[] = [];
  for (let i = 0; i < warningKinds.length; i += 1) {
    const kind = warningKinds[i];
    const currentEpisode = episodeOf(target.pressure, kind);
    let hidden = false;
    for (let d = 0; d < dismissals.length; d += 1) {
      const dismissal = dismissals[d];
      if (dismissal.environmentId !== target.environmentId || dismissal.kind !== kind) {
        continue;
      }
      if (dismissal.until === null) {
        if (dismissal.since !== null && dismissal.since === currentEpisode) {
          hidden = true;
          break;
        }
      } else if (now < dismissal.until) {
        hidden = true;
        break;
      }
    }
    if (!hidden) {
      visible.push(kind);
    }
  }
  return visible;
}

/** Without episode times the end of a problem is unknowable, so only timed hides are offered. */
export function canHideHostPressureUntilClear(targets: HostPressureTarget[]): boolean {
  for (let i = 0; i < targets.length; i += 1) {
    if (targets[i].pressure.severeSince === undefined) {
      return false;
    }
  }
  return true;
}

/** 9:00 the next local day, the default "Tomorrow" snooze. */
function tomorrowMorning(now: number): number {
  const date = new Date(now);
  // Hour first: advancing a late time can land in a DST gap and roll into the day after.
  date.setHours(9, 0, 0, 0);
  date.setDate(date.getDate() + 1);
  return date.getTime();
}

/**
 * Hides the kinds the notice displayed, dropping hides that have expired. Not recomputed here:
 * a hide expiring between render and press would hide a kind the user never saw.
 */
export function hideHostPressure(
  dismissals: HostPressureDismissal[],
  targets: ShownHostPressure[],
  hide: HostPressureHide,
  now: number
): HostPressureDismissal[] {
  const added: HostPressureDismissal[] = [];
  for (let i = 0; i < targets.length; i += 1) {
    const target = targets[i];
    for (let k = 0; k < target.kinds.length; k += 1) {
      const kind = target.kinds[k];
      const since = episodeOf(target.pressure, kind);
      let until: number | null;
      if (hide === 'tomorrow') {
        until = tomorrowMorning(now);
      } else if (hide === 'hour' || since === null) {
        until = now + HOUR_MS;
      } else {
        until = null;
      }
      added.push({
        environmentId: target.environmentId,
        kind,
        since,
        until
      });
    }
  }

  const next: HostPressureDismissal[] = [];
  for (let i = 0; i < dismissals.length; i += 1) {
    const existing = dismissals[i];
    let replaced = false;
    for (let j = 0; j < added.length; j += 1) {
      if (
        added[j].environmentId === existing.environmentId &&
        added[j].kind === existing.kind
      ) {
        replaced = true;
        break;
      }
    }
    if (!replaced && (existing.until === null || now < existing.until)) {
      next.push(existing);
    }
  }
  for (let i = 0; i < added.length; i += 1) {
    next.push(added[i]);
  }
  return next;
}

/** Formats byte counts identically to upstream shared/formatBytes.ts. */
export function formatPressureBytes(bytes: number): string {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (safe < 1024) return Math.floor(safe) + ' B';
  const kb = safe / 1024;
  const kbText = kb.toFixed(kb < 10 ? 1 : 0);
  if (Number(kbText) < 1024) return kbText + ' KB';
  const mb = safe / (1024 * 1024);
  const mbText = mb.toFixed(mb < 10 ? 1 : 0);
  if (Number(mbText) < 1024) return mbText + ' MB';
  return (safe / (1024 * 1024 * 1024)).toFixed(1) + ' GB';
}

/** Formats agent resource usage (memory bytes or CPU cores) matching ranking resource. */
export function hostPressureAgentUsage(
  agent: HostPressureAgent,
  rankedBy: 'memory' | 'cpu'
): string {
  if (rankedBy === 'memory' || agent.cpuCores === null) {
    return formatPressureBytes(agent.memoryBytes);
  }
  return agent.cpuCores + ' 核';
}

export function hostPressureTitle(kind: HostPressureKind, name: string | null): string {
  if (kind === 'memory') {
    return name === null ? '内存紧张' : name + ' 内存紧张';
  }
  if (kind === 'disk') {
    return name === null ? '磁盘空间不足' : name + ' 磁盘空间不足';
  }
  if (kind === 'io') {
    return name === null ? '磁盘 I/O 等待' : name + ' 磁盘 I/O 等待';
  }
  return name === null ? 'CPU 过载' : name + ' CPU 过载';
}

export function hostPressureSummary(strained: ShownHostPressure[]): string {
  if (strained.length === 0) return '';
  const count = strained.length;
  const firstKind = strained[0].kinds[0];
  for (let i = 1; i < strained.length; i += 1) {
    if (strained[i].kinds[0] !== firstKind) {
      return count + ' 台主机需要关注';
    }
  }
  if (firstKind === 'memory') return count + ' 台主机内存紧张';
  if (firstKind === 'disk') return count + ' 台主机磁盘空间不足';
  if (firstKind === 'io') return count + ' 台主机磁盘 I/O 等待';
  return count + ' 台主机 CPU 过载';
}

export function macOSMemoryMessage(
  memory: HostPressureMacOSMemory,
  formatBytes: (bytes: number) => string = formatPressureBytes
): string {
  if (memory.agentBytes === null) {
    return 'macOS 可能会将本地智能体及其工具计入应用总内存占用。';
  }
  return (
    '本地智能体及其工具约占用 ' +
    formatBytes(memory.agentBytes) +
    '，macOS 可能会将其计入应用总内存占用。'
  );
}

/** Without a single machine's reading, the disk explanation leaves out the free space. */
export function hostPressureExplanation(
  kind: HostPressureKind,
  pressure: HostPressure | null,
  formatBytes: (bytes: number) => string = formatPressureBytes
): string {
  if (kind === 'memory') {
    if (pressure !== null && pressure.macOSMemory !== undefined && pressure.macOSMemory !== null) {
      return macOSMemoryMessage(pressure.macOSMemory, formatBytes);
    }
    return '系统回收内存期间智能体会持续等待，可能无响应。停止占用最高的智能体可缓解压力。';
  }
  if (kind === 'disk') {
    if (pressure === null || pressure.diskFreeBytes === null) {
      return '磁盘写满后智能体将失败，请清理不再需要的工作树。';
    }
    return (
      '数据与工作树所在磁盘仅剩 ' +
      formatBytes(pressure.diskFreeBytes) +
      '，写满后智能体将失败，请清理不再需要的工作树。'
    );
  }
  if (kind === 'cpu') {
    return '部分任务正在等待空闲 CPU 资源。';
  }
  return '部分任务正在等待磁盘读写完成。';
}

/** Resolves agent display rows for a strained machine entry. */
export function resolveStrainedAgentViews(
  pressure: HostPressure,
  threadTitles?: Record<string, string>,
  threadRunIds?: Record<string, string>
): StrainedAgentView[] {
  const rankedBy = hostPressureRanking(pressure);
  const views: StrainedAgentView[] = [];
  for (let i = 0; i < pressure.heaviestAgents.length; i += 1) {
    const agent = pressure.heaviestAgents[i];
    let title = agent.agent;
    let runId = '';
    if (agent.threadId !== null) {
      if (
        threadTitles !== undefined &&
        hasOwn(threadTitles, agent.threadId) &&
        threadTitles[agent.threadId].trim().length > 0
      ) {
        title = threadTitles[agent.threadId].trim();
      }
      if (threadRunIds !== undefined && hasOwn(threadRunIds, agent.threadId)) {
        runId = threadRunIds[agent.threadId];
      }
    } else {
      title = agent.agent + '（共享）';
    }
    views.push({
      threadId: agent.threadId,
      runId,
      agent: agent.agent,
      title,
      usageText: hostPressureAgentUsage(agent, rankedBy),
      memoryBytes: agent.memoryBytes,
      cpuCores: agent.cpuCores
    });
  }
  return views;
}

/** Builds StrainedMachineView list from connected clients' hostPressure and dismissals. */
export function buildStrainedMachineViews(
  machines: HostPressureMachineInput[],
  dismissals: HostPressureDismissal[],
  now: number
): StrainedMachineView[] {
  const views: StrainedMachineView[] = [];
  for (let i = 0; i < machines.length; i += 1) {
    const machine = machines[i];
    if (!machine.connected || machine.pressure === undefined) continue;
    const kinds = shownHostPressureKinds(
      dismissals,
      { environmentId: machine.environmentId, pressure: machine.pressure },
      now
    );
    if (kinds.length === 0) continue;
    views.push({
      localId: machine.localId,
      environmentId: machine.environmentId,
      label: machine.label,
      pressure: machine.pressure,
      kinds,
      canForceStop: machine.canForceStop,
      agents: resolveStrainedAgentViews(
        machine.pressure,
        machine.threadTitles,
        machine.threadRunIds
      )
    });
  }
  return views;
}
