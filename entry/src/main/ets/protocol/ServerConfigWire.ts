// Upstream ServerConfig wire helpers ported from t3code 73cfeaa6d59
// (canonicalDigest.ts, server.ts, settings.ts, serverConfigProjection.ts, rpc.ts).
// Pure ArkTS-strict TypeScript with zero relative imports so both ArkTS and Node
// --experimental-strip-types load it directly.

type JsonRecord = Record<string, Object | null | undefined>;

const SPARSE_NESTED_SETTINGS_KEYS: Set<string> = new Set<string>([
  'storageCleanup',
  'agentFeedback',
  'cloudSpeechCredentials',
  'observability',
  'sourceControlWritingStyle'
]);

const LEGACY_PROJECT_OVERRIDE_KEYS: string[] = [
  'projectAgentBrowserAccessOverrides',
  'projectAutoPullOverrides',
  'projectScriptOverrides'
];

interface DerivedLegacyProjectOverrides {
  projectAgentBrowserAccessOverrides: Record<string, Object>;
  projectAutoPullOverrides: Record<string, Object>;
  projectScriptOverrides: Record<string, Object>;
}

export interface ServerConfigSubscribeOptions {
  workspaceSnapshotsOnDemand?: boolean;
  providerStatusDeltas?: boolean;
  omitKeybindings?: boolean;
  modelCapabilityProfiles?: boolean;
  discoveryDeltas?: boolean;
  checkStampDeltas?: boolean;
  hostPressure?: boolean;
  usageLimitSources?: boolean;
  environmentThemes?: boolean;
  usageLimitsCommand?: boolean;
  providerCatalogsOnDemand?: boolean;
  providerCatalogDigests?: boolean;
  knownConfigDigest?: string;
  sparseSettings?: boolean;
  settingsDefaultsDigest?: string;
}

function hasOwn(target: Object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(target, key);
}

function isPlainRecord(value: Object | null | undefined): boolean {
  return value !== null && value !== undefined && typeof value === 'object' && !Array.isArray(value);
}

function cloneRecord(source: Record<string, Object>): Record<string, Object> {
  const copy: Record<string, Object> = {};
  const keys = Object.keys(source);
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    if (hasOwn(source, key)) {
      copy[key] = source[key];
    }
  }
  return copy;
}

function cloneRecordOmit(source: Record<string, Object>, excluded: Set<string>): Record<string, Object> {
  const copy: Record<string, Object> = {};
  const keys = Object.keys(source);
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    if (hasOwn(source, key) && !excluded.has(key)) {
      copy[key] = source[key];
    }
  }
  return copy;
}

function cloneJsonValue(value: Object | null | undefined): Object | null | undefined {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    const items = value as (Object | null | undefined)[];
    const cloned: (Object | null | undefined)[] = [];
    for (let i = 0; i < items.length; i += 1) {
      cloned.push(cloneJsonValue(items[i]));
    }
    return cloned as Object;
  }
  const source = value as JsonRecord;
  const copy: JsonRecord = {};
  const keys = Object.keys(source);
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    if (hasOwn(source, key) && source[key] !== undefined) {
      copy[key] = cloneJsonValue(source[key]);
    }
  }
  return copy as Object;
}

function sameJsonValue(left: Object | null | undefined, right: Object | null | undefined): boolean {
  if (Object.is(left, right)) return true;
  if (
    typeof left !== 'object' ||
    typeof right !== 'object' ||
    left === null ||
    right === null ||
    Array.isArray(left) !== Array.isArray(right)
  ) {
    return false;
  }
  if (Array.isArray(left)) {
    const leftArr = left as (Object | null | undefined)[];
    const rightArr = right as (Object | null | undefined)[];
    if (leftArr.length !== rightArr.length) return false;
    for (let i = 0; i < leftArr.length; i += 1) {
      if (!sameJsonValue(leftArr[i], rightArr[i])) return false;
    }
    return true;
  }
  const leftRec = left as JsonRecord;
  const rightRec = right as JsonRecord;
  const leftKeys = Object.keys(leftRec).filter((key: string): boolean => leftRec[key] !== undefined);
  const rightKeys = Object.keys(rightRec).filter((key: string): boolean => rightRec[key] !== undefined);
  if (leftKeys.length !== rightKeys.length) return false;
  for (let i = 0; i < leftKeys.length; i += 1) {
    const key = leftKeys[i];
    if (!hasOwn(rightRec, key)) return false;
    if (!sameJsonValue(leftRec[key], rightRec[key])) return false;
  }
  return true;
}

/** Canonical deterministic JSON representation (sorted keys, omitting undefined object properties). */
export function canonicalizeJson(value: Object | null | undefined): string {
  if (value === null || value === undefined || typeof value !== 'object') {
    const serialized = JSON.stringify(value);
    return serialized === undefined ? 'null' : serialized;
  }
  if (Array.isArray(value)) {
    const items = value as (Object | null | undefined)[];
    const parts: string[] = [];
    for (let i = 0; i < items.length; i += 1) {
      parts.push(canonicalizeJson(items[i]));
    }
    return '[' + parts.join(',') + ']';
  }
  const row = value as JsonRecord;
  const keys = Object.keys(row)
    .filter((key: string): boolean => row[key] !== undefined)
    .sort();
  const parts: string[] = [];
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    parts.push(JSON.stringify(key) + ':' + canonicalizeJson(row[key]));
  }
  return '{' + parts.join(',') + '}';
}

/** Deterministic 64-bit FNV-1a hex digest of canonical JSON, matching upstream canonicalDigest.ts. */
export function canonicalJsonDigest(value: Object | null | undefined): string {
  const canonical = canonicalizeJson(value);
  let hi = 0xcbf29ce4;
  let lo = 0x84222325;
  for (let index = 0; index < canonical.length * 2; index += 1) {
    const code = canonical.charCodeAt(index >>> 1);
    lo = (lo ^ ((index & 1) === 0 ? code & 0xff : code >>> 8)) >>> 0;
    const low = lo * 0x1b3;
    hi = (Math.imul(hi, 0x1b3) + Math.floor(low / 0x100000000) + (lo << 8)) >>> 0;
    lo = low >>> 0;
  }
  return hi.toString(16).padStart(8, '0') + lo.toString(16).padStart(8, '0');
}

const SNAPSHOT_DIGEST_EXCLUDED_TOP_KEYS: Set<string> = new Set<string>([
  'serverTime',
  'lastEventLoopStall',
  'environmentThemes',
  'usageLimitSources',
  'hostPressure',
  'providers'
]);

const SNAPSHOT_DIGEST_EXCLUDED_PROVIDER_KEYS: Set<string> = new Set<string>([
  'checkedAt',
  'loadedCatalogDigest',
  'slashCommands',
  'skills',
  'usageLimits',
  'versionAdvisory'
]);

const CHECKED_AT_ONLY: Set<string> = new Set<string>(['checkedAt']);

function normalizeProviderForSnapshotDigest(raw: Object): Object {
  if (!isPlainRecord(raw)) return raw;
  const provider = raw as Record<string, Object>;
  const normalized = cloneRecordOmit(provider, SNAPSHOT_DIGEST_EXCLUDED_PROVIDER_KEYS);
  if (provider.catalogDigest === undefined) {
    if (provider.slashCommands !== undefined) {
      normalized.slashCommands = provider.slashCommands;
    }
    if (provider.skills !== undefined) {
      normalized.skills = provider.skills;
    }
  }
  if (provider.usageLimits !== undefined) {
    normalized.usageLimits = isPlainRecord(provider.usageLimits)
      ? cloneRecordOmit(provider.usageLimits as Record<string, Object>, CHECKED_AT_ONLY)
      : provider.usageLimits;
  }
  if (provider.versionAdvisory !== undefined) {
    normalized.versionAdvisory = isPlainRecord(provider.versionAdvisory)
      ? cloneRecordOmit(provider.versionAdvisory as Record<string, Object>, CHECKED_AT_ONLY)
      : provider.versionAdvisory;
  }
  return normalized;
}

/**
 * Deterministic digest of a ServerConfig snapshot, excluding per-connect transient fields,
 * stream-only fields, provider checkedAt stamps, and client-loaded catalogs when catalogDigest
 * stands for them.
 */
export function serverConfigSnapshotDigest(config: Record<string, Object>): string {
  const normalized = cloneRecordOmit(config, SNAPSHOT_DIGEST_EXCLUDED_TOP_KEYS);
  if (Array.isArray(config.providers)) {
    const rawProviders = config.providers as Object[];
    const normalizedProviders: Object[] = [];
    for (let i = 0; i < rawProviders.length; i += 1) {
      normalizedProviders.push(normalizeProviderForSnapshotDigest(rawProviders[i]));
    }
    normalized.providers = normalizedProviders;
  } else if (config.providers !== undefined) {
    normalized.providers = config.providers;
  }
  return canonicalJsonDigest(normalized);
}

const OPTION_PROFILE_ID_ONLY: Set<string> = new Set<string>(['optionProfileId']);

function expandModelListCapabilities(models: Object[], profiles: Record<string, Object>): Object[] {
  let changed = false;
  const next: Object[] = [];
  for (let i = 0; i < models.length; i += 1) {
    const rawModel = models[i];
    if (!isPlainRecord(rawModel)) {
      next.push(rawModel);
      continue;
    }
    const model = rawModel as Record<string, Object>;
    if (!isPlainRecord(model.capabilities)) {
      next.push(rawModel);
      continue;
    }
    const capabilities = model.capabilities as Record<string, Object>;
    const profileId = capabilities.optionProfileId;
    if (typeof profileId !== 'string') {
      next.push(rawModel);
      continue;
    }
    changed = true;
    const nextCapabilities = cloneRecordOmit(capabilities, OPTION_PROFILE_ID_ONLY);
    if (hasOwn(profiles, profileId) && profiles[profileId] !== undefined) {
      nextCapabilities.optionDescriptors = profiles[profileId];
    }
    const nextModel = cloneRecord(model);
    nextModel.capabilities = nextCapabilities;
    next.push(nextModel);
  }
  return changed ? next : models;
}

/** Restores inline capabilities.optionDescriptors from a modelCapabilityProfiles table. */
export function expandProviderModelCapabilities(
  providers: Object[],
  profiles: Record<string, Object> | undefined
): Record<string, Object>[] {
  if (profiles === undefined) {
    return providers as Record<string, Object>[];
  }
  let anyProviderChanged = false;
  const expanded: Record<string, Object>[] = [];
  for (let i = 0; i < providers.length; i += 1) {
    const rawProvider = providers[i];
    if (!isPlainRecord(rawProvider)) {
      expanded.push(rawProvider as Record<string, Object>);
      continue;
    }
    const provider = rawProvider as Record<string, Object>;
    let modelsChanged = false;
    let nextModels: Object[] | undefined = undefined;
    if (Array.isArray(provider.models)) {
      const origModels = provider.models as Object[];
      nextModels = expandModelListCapabilities(origModels, profiles);
      modelsChanged = nextModels !== origModels;
    }
    let snapshotsChanged = false;
    let nextSnapshots: Object[] | undefined = undefined;
    if (Array.isArray(provider.workspaceSnapshots)) {
      const origSnapshots = provider.workspaceSnapshots as Object[];
      const mappedSnapshots: Object[] = [];
      for (let s = 0; s < origSnapshots.length; s += 1) {
        const rawSnapshot = origSnapshots[s];
        if (!isPlainRecord(rawSnapshot)) {
          mappedSnapshots.push(rawSnapshot);
          continue;
        }
        const snapshot = rawSnapshot as Record<string, Object>;
        if (!Array.isArray(snapshot.models)) {
          mappedSnapshots.push(rawSnapshot);
          continue;
        }
        const origSnapshotModels = snapshot.models as Object[];
        const expandedSnapshotModels = expandModelListCapabilities(origSnapshotModels, profiles);
        if (expandedSnapshotModels === origSnapshotModels) {
          mappedSnapshots.push(rawSnapshot);
        } else {
          snapshotsChanged = true;
          const nextSnapshot = cloneRecord(snapshot);
          nextSnapshot.models = expandedSnapshotModels;
          mappedSnapshots.push(nextSnapshot);
        }
      }
      if (snapshotsChanged) {
        nextSnapshots = mappedSnapshots;
      }
    }
    if (!modelsChanged && !snapshotsChanged) {
      expanded.push(provider);
    } else {
      anyProviderChanged = true;
      const nextProvider = cloneRecord(provider);
      if (modelsChanged && nextModels !== undefined) {
        nextProvider.models = nextModels;
      }
      if (snapshotsChanged && nextSnapshots !== undefined) {
        nextProvider.workspaceSnapshots = nextSnapshots;
      }
      expanded.push(nextProvider);
    }
  }
  return anyProviderChanged ? expanded : (providers as Record<string, Object>[]);
}

function deriveLegacyProjectOverrides(projectSettingsOverrides: Object | null | undefined): DerivedLegacyProjectOverrides {
  const projectAgentBrowserAccessOverrides: Record<string, Object> = {};
  const projectAutoPullOverrides: Record<string, Object> = {};
  const projectScriptOverrides: Record<string, Object> = {};
  if (isPlainRecord(projectSettingsOverrides)) {
    const overrides = projectSettingsOverrides as Record<string, Object>;
    const projectIds = Object.keys(overrides);
    for (let i = 0; i < projectIds.length; i += 1) {
      const projectId = projectIds[i];
      if (!hasOwn(overrides, projectId)) continue;
      const rawEntry = overrides[projectId];
      if (!isPlainRecord(rawEntry)) continue;
      const entry = rawEntry as Record<string, Object>;
      if (entry.enableAgentBrowserAccess !== undefined) {
        projectAgentBrowserAccessOverrides[projectId] = entry.enableAgentBrowserAccess;
      }
      if (entry.defaultAutoPull !== undefined) {
        projectAutoPullOverrides[projectId] = entry.defaultAutoPull;
      }
      if (entry.defaultProjectScripts !== undefined) {
        projectScriptOverrides[projectId] = entry.defaultProjectScripts;
      }
    }
  }
  return {
    projectAgentBrowserAccessOverrides,
    projectAutoPullOverrides,
    projectScriptOverrides
  };
}

function getDerivedLegacyMap(
  derived: DerivedLegacyProjectOverrides,
  key: string
): Record<string, Object> {
  if (key === 'projectAgentBrowserAccessOverrides') return derived.projectAgentBrowserAccessOverrides;
  if (key === 'projectAutoPullOverrides') return derived.projectAutoPullOverrides;
  return derived.projectScriptOverrides;
}

function defaultSparseNestedBase(key: string): Record<string, Object | null> | undefined {
  if (key === 'storageCleanup') {
    return {
      worktreeKeepWhen: 'uncommitted-changes',
      worktreeAfterDays: null,
      worktreeSettledAfterDays: null,
      worktreeOnMerge: false,
      worktreeOnDelete: false,
      worktreeUnchanged: false,
      browserArtifactsAfterDays: null,
      logsAfterDays: null
    };
  }
  if (key === 'agentFeedback') {
    return { mode: 'on-request' };
  }
  if (key === 'cloudSpeechCredentials') {
    return { openai: '', xai: '', openrouter: '', elevenlabs: '' };
  }
  if (key === 'observability') {
    return { otlpTracesUrl: '', otlpMetricsUrl: '', otlpLogsUrl: '' };
  }
  if (key === 'sourceControlWritingStyle') {
    return { mode: 'repo_conventions', customInstructions: '', followChangeRequestTemplates: true };
  }
  return undefined;
}

function mergeSparseNestedObject(
  defaultBase: Object | null | undefined,
  sparseNested: Record<string, Object>,
  key: string = ''
): Record<string, Object> {
  const effectiveBase = isPlainRecord(defaultBase)
    ? defaultBase
    : (key.length > 0 ? defaultSparseNestedBase(key) : undefined);
  const merged: Record<string, Object> = isPlainRecord(effectiveBase)
    ? (cloneJsonValue(effectiveBase) as Record<string, Object>)
    : {};
  const subKeys = Object.keys(sparseNested);
  for (let i = 0; i < subKeys.length; i += 1) {
    const subKey = subKeys[i];
    if (hasOwn(sparseNested, subKey) && sparseNested[subKey] !== undefined) {
      merged[subKey] = cloneJsonValue(sparseNested[subKey]) as Object;
    }
  }
  return merged;
}

/**
 * Hydrates a sparse ServerSettings wire object against optional default settings,
 * restoring promptSuggestionsEnabled default (true) and derived legacy project override maps.
 */
export function decodeSparseServerSettings(
  sparse: Record<string, Object>,
  defaults?: Record<string, Object>
): Record<string, Object> {
  const hydrated: Record<string, Object> = defaults !== undefined
    ? (cloneJsonValue(defaults) as Record<string, Object>)
    : {};
  if (!hasOwn(hydrated, 'promptSuggestionsEnabled') || hydrated.promptSuggestionsEnabled === undefined) {
    hydrated.promptSuggestionsEnabled = true;
  }
  const sparseKeys = Object.keys(sparse);
  for (let i = 0; i < sparseKeys.length; i += 1) {
    const key = sparseKeys[i];
    if (!hasOwn(sparse, key)) continue;
    const value = sparse[key];
    if (value === undefined) continue;
    if (SPARSE_NESTED_SETTINGS_KEYS.has(key) && isPlainRecord(value)) {
      const defaultBase = defaults !== undefined && hasOwn(defaults, key) ? defaults[key] : undefined;
      hydrated[key] = mergeSparseNestedObject(defaultBase, value as Record<string, Object>, key);
    } else {
      hydrated[key] = cloneJsonValue(value) as Object;
    }
  }
  const derivedLegacy = deriveLegacyProjectOverrides(sparse.projectSettingsOverrides);
  for (let i = 0; i < LEGACY_PROJECT_OVERRIDE_KEYS.length; i += 1) {
    const key = LEGACY_PROJECT_OVERRIDE_KEYS[i];
    if (!hasOwn(sparse, key)) {
      const derivedMap = getDerivedLegacyMap(derivedLegacy, key);
      if (Object.keys(derivedMap).length > 0) {
        hydrated[key] = cloneJsonValue(derivedMap) as Object;
      }
    }
  }
  return hydrated;
}

/**
 * Applies a ServerSettingsWirePatch ({ set, reset }) to current settings.
 * Supports resetting keys back to defaults (or deleting them when defaults are omitted)
 * and re-hydrating nested sparse settings sections and derived legacy project override maps.
 */
export function applyServerSettingsWirePatch(
  currentSettings: Record<string, Object>,
  patch: Record<string, Object>,
  defaults?: Record<string, Object>
): Record<string, Object> {
  const next = cloneJsonValue(currentSettings) as Record<string, Object>;
  const prevDerivedLegacy = deriveLegacyProjectOverrides(currentSettings.projectSettingsOverrides);

  const resetSet: Set<string> = new Set<string>();
  if (Array.isArray(patch.reset)) {
    const resetKeys = patch.reset as Object[];
    for (let i = 0; i < resetKeys.length; i += 1) {
      const key = resetKeys[i];
      if (typeof key !== 'string' || key.length === 0) continue;
      resetSet.add(key);
      if (defaults !== undefined && hasOwn(defaults, key) && defaults[key] !== undefined) {
        next[key] = cloneJsonValue(defaults[key]) as Object;
      } else {
        delete next[key];
      }
    }
  }

  const explicitlySet: Set<string> = new Set<string>();
  if (isPlainRecord(patch.set)) {
    const setRecord = patch.set as Record<string, Object>;
    const setKeys = Object.keys(setRecord);
    for (let i = 0; i < setKeys.length; i += 1) {
      const key = setKeys[i];
      if (!hasOwn(setRecord, key)) continue;
      const value = setRecord[key];
      if (value === undefined) continue;
      explicitlySet.add(key);
      if (SPARSE_NESTED_SETTINGS_KEYS.has(key) && isPlainRecord(value)) {
        const defaultBase = defaults !== undefined && hasOwn(defaults, key) ? defaults[key] : undefined;
        next[key] = mergeSparseNestedObject(defaultBase, value as Record<string, Object>, key);
      } else {
        next[key] = cloneJsonValue(value) as Object;
      }
    }
  }

  const projectOverridesTouched =
    explicitlySet.has('projectSettingsOverrides') || resetSet.has('projectSettingsOverrides');
  const nextDerivedLegacy = deriveLegacyProjectOverrides(next.projectSettingsOverrides);

  for (let i = 0; i < LEGACY_PROJECT_OVERRIDE_KEYS.length; i += 1) {
    const key = LEGACY_PROJECT_OVERRIDE_KEYS[i];
    if (explicitlySet.has(key)) continue;
    const nextDerived = getDerivedLegacyMap(nextDerivedLegacy, key);
    if (resetSet.has(key)) {
      if (Object.keys(nextDerived).length > 0) {
        next[key] = cloneJsonValue(nextDerived) as Object;
      }
      continue;
    }
    if (!projectOverridesTouched) continue;
    const prevDerived = getDerivedLegacyMap(prevDerivedLegacy, key);
    const currentLegacy = hasOwn(currentSettings, key) ? currentSettings[key] : undefined;
    const wasDerived =
      (currentLegacy === undefined && Object.keys(prevDerived).length === 0) ||
      sameJsonValue(currentLegacy, prevDerived);
    if (!wasDerived) continue;
    if (Object.keys(nextDerived).length > 0) {
      next[key] = cloneJsonValue(nextDerived) as Object;
    } else if (defaults !== undefined && hasOwn(defaults, key) && defaults[key] !== undefined) {
      next[key] = cloneJsonValue(defaults[key]) as Object;
    } else if (hasOwn(next, key)) {
      next[key] = {};
    }
  }

  return next;
}

const COMPACT_CONFIG_STRIPPED_KEYS: Set<string> = new Set<string>([
  'settings',
  'sparseSettings',
  'modelCapabilityProfiles',
  'keybindingsOverridesOnly',
  'providers'
]);

/**
 * Expands a CompactServerConfig payload from a compactSnapshot event:
 * requires settings or sparseSettings, hydrates sparseSettings when present,
 * expands modelCapabilityProfiles across provider models and workspaceSnapshots,
 * and strips compact-only wire fields.
 */
export function expandCompactServerConfig(
  raw: Record<string, Object>,
  defaultSettings?: Record<string, Object>
): Record<string, Object> {
  const hasSparse = hasOwn(raw, 'sparseSettings') && raw.sparseSettings !== undefined && raw.sparseSettings !== null;
  const hasSettings = hasOwn(raw, 'settings') && raw.settings !== undefined && raw.settings !== null;
  if (!hasSparse && !hasSettings) {
    throw new Error('CompactServerConfig must include settings or sparseSettings.');
  }
  let resolvedSettings: Record<string, Object>;
  if (hasSparse) {
    if (!isPlainRecord(raw.sparseSettings)) {
      throw new Error('CompactServerConfig sparseSettings must be an object.');
    }
    resolvedSettings = decodeSparseServerSettings(raw.sparseSettings as Record<string, Object>, defaultSettings);
  } else {
    if (!isPlainRecord(raw.settings)) {
      throw new Error('CompactServerConfig settings must be an object.');
    }
    resolvedSettings = raw.settings as Record<string, Object>;
  }

  const profiles = isPlainRecord(raw.modelCapabilityProfiles)
    ? (raw.modelCapabilityProfiles as Record<string, Object>)
    : undefined;

  const expanded = cloneRecordOmit(raw, COMPACT_CONFIG_STRIPPED_KEYS);
  expanded.settings = resolvedSettings;
  if (Array.isArray(raw.providers)) {
    expanded.providers = expandProviderModelCapabilities(raw.providers as Object[], profiles);
  } else if (raw.providers !== undefined) {
    expanded.providers = raw.providers;
  }
  return expanded;
}

/**
 * Rebuilds the provider list from previous providers and serverProviderDeltas,
 * expanding modelCapabilityProfiles on deltas first before merging omitted lists.
 */
export function applyServerProviderDeltas(
  previous: Object[],
  deltas: Object[],
  profiles?: Record<string, Object>
): Record<string, Object>[] {
  const expandedDeltas = expandProviderModelCapabilities(deltas, profiles);
  const held: Map<string, Record<string, Object>> = new Map<string, Record<string, Object>>();
  for (let i = 0; i < previous.length; i += 1) {
    const item = previous[i];
    if (!isPlainRecord(item)) continue;
    const provider = item as Record<string, Object>;
    if (typeof provider.instanceId === 'string' && provider.instanceId.length > 0) {
      held.set(provider.instanceId, provider);
    }
  }
  const rebuilt: Record<string, Object>[] = [];
  for (let i = 0; i < expandedDeltas.length; i += 1) {
    const rawDelta = expandedDeltas[i];
    if (!isPlainRecord(rawDelta)) continue;
    const delta = rawDelta as Record<string, Object>;
    const instanceId = typeof delta.instanceId === 'string' ? delta.instanceId : '';
    const base = instanceId.length > 0 ? held.get(instanceId) : undefined;
    const models = delta.models !== undefined ? delta.models : (base !== undefined ? base.models : undefined);
    const slashCommands =
      delta.slashCommands !== undefined
        ? delta.slashCommands
        : (base !== undefined ? base.slashCommands : undefined);
    const skills = delta.skills !== undefined ? delta.skills : (base !== undefined ? base.skills : undefined);
    if (models !== undefined && slashCommands !== undefined && skills !== undefined) {
      const merged = cloneRecord(delta);
      merged.models = models;
      merged.slashCommands = slashCommands;
      merged.skills = skills;
      rebuilt.push(merged);
    }
  }
  return rebuilt;
}

/** Applies provider check-stamp updates while preserving unchanged providers and catalogs by reference. */
export function applyServerProviderCheckStamps(
  previous: Object[],
  stamps: Object[]
): Record<string, Object>[] {
  if (stamps.length === 0) {
    return previous as Record<string, Object>[];
  }
  const byInstanceId: Map<string, Record<string, Object>> = new Map<string, Record<string, Object>>();
  for (let i = 0; i < stamps.length; i += 1) {
    const rawStamp = stamps[i];
    if (!isPlainRecord(rawStamp)) continue;
    const stamp = rawStamp as Record<string, Object>;
    if (typeof stamp.instanceId === 'string' && stamp.instanceId.length > 0) {
      byInstanceId.set(stamp.instanceId, stamp);
    }
  }
  if (byInstanceId.size === 0) {
    return previous as Record<string, Object>[];
  }
  let changed = false;
  const next: Record<string, Object>[] = [];
  for (let i = 0; i < previous.length; i += 1) {
    const rawProvider = previous[i];
    if (!isPlainRecord(rawProvider)) {
      next.push(rawProvider as Record<string, Object>);
      continue;
    }
    const provider = rawProvider as Record<string, Object>;
    const instanceId = typeof provider.instanceId === 'string' ? provider.instanceId : '';
    const stamp = instanceId.length > 0 ? byInstanceId.get(instanceId) : undefined;
    if (stamp === undefined) {
      next.push(provider);
      continue;
    }
    const nextCheckedAt = typeof stamp.checkedAt === 'string' ? stamp.checkedAt : provider.checkedAt;
    let nextUsageLimits: Object | undefined = provider.usageLimits;
    if (
      typeof stamp.usageLimitsCheckedAt === 'string' &&
      isPlainRecord(provider.usageLimits)
    ) {
      const existingUsageLimits = provider.usageLimits as Record<string, Object>;
      if (existingUsageLimits.checkedAt !== stamp.usageLimitsCheckedAt) {
        const clonedUsageLimits = cloneRecord(existingUsageLimits);
        clonedUsageLimits.checkedAt = stamp.usageLimitsCheckedAt;
        nextUsageLimits = clonedUsageLimits;
      }
    }
    let nextVersionAdvisory: Object | undefined = provider.versionAdvisory;
    const hasAdvisoryStamp =
      hasOwn(stamp, 'versionAdvisoryCheckedAt') && stamp.versionAdvisoryCheckedAt !== undefined;
    if (hasAdvisoryStamp && isPlainRecord(provider.versionAdvisory)) {
      const stampAdvisoryCheckedAt = stamp.versionAdvisoryCheckedAt as Object | null;
      const existingAdvisory = provider.versionAdvisory as JsonRecord;
      if (existingAdvisory.checkedAt !== stampAdvisoryCheckedAt) {
        const clonedAdvisory: JsonRecord = cloneRecord(provider.versionAdvisory as Record<string, Object>);
        clonedAdvisory.checkedAt = stampAdvisoryCheckedAt;
        nextVersionAdvisory = clonedAdvisory as Object;
      }
    }
    if (
      nextCheckedAt === provider.checkedAt &&
      nextUsageLimits === provider.usageLimits &&
      nextVersionAdvisory === provider.versionAdvisory
    ) {
      next.push(provider);
      continue;
    }
    changed = true;
    const updated = cloneRecord(provider);
    if (nextCheckedAt !== undefined) {
      updated.checkedAt = nextCheckedAt;
    }
    if (nextUsageLimits !== undefined) {
      updated.usageLimits = nextUsageLimits;
    }
    if (nextVersionAdvisory !== undefined) {
      updated.versionAdvisory = nextVersionAdvisory;
    }
    next.push(updated);
  }
  return changed ? next : (previous as Record<string, Object>[]);
}

/** Applies usage-limit source check-stamp updates while preserving unchanged sources and accounts by reference. */
export function applyUsageLimitSourceCheckStamps(
  previous: Object[],
  stamps: Object[]
): Record<string, Object>[] {
  if (stamps.length === 0) {
    return previous as Record<string, Object>[];
  }
  const bySourceId: Map<string, Record<string, Object>> = new Map<string, Record<string, Object>>();
  for (let i = 0; i < stamps.length; i += 1) {
    const rawStamp = stamps[i];
    if (!isPlainRecord(rawStamp)) continue;
    const stamp = rawStamp as Record<string, Object>;
    if (typeof stamp.id === 'string' && stamp.id.length > 0) {
      bySourceId.set(stamp.id, stamp);
    }
  }
  if (bySourceId.size === 0) {
    return previous as Record<string, Object>[];
  }
  let changed = false;
  const next: Record<string, Object>[] = [];
  for (let i = 0; i < previous.length; i += 1) {
    const rawSource = previous[i];
    if (!isPlainRecord(rawSource)) {
      next.push(rawSource as Record<string, Object>);
      continue;
    }
    const source = rawSource as Record<string, Object>;
    const sourceId = typeof source.id === 'string' ? source.id : '';
    const stamp = sourceId.length > 0 ? bySourceId.get(sourceId) : undefined;
    if (stamp === undefined) {
      next.push(source);
      continue;
    }
    const nextCheckedAt = typeof stamp.checkedAt === 'string' ? stamp.checkedAt : source.checkedAt;
    let accountsChanged = false;
    let nextAccounts: Object | undefined = source.accounts;
    if (
      Array.isArray(stamp.accounts) &&
      (stamp.accounts as Object[]).length > 0 &&
      Array.isArray(source.accounts)
    ) {
      const existingAccounts = source.accounts as Object[];
      const accountIndexById: Map<string, number> = new Map<string, number>();
      for (let idx = 0; idx < existingAccounts.length; idx += 1) {
        const rawAccount = existingAccounts[idx];
        if (!isPlainRecord(rawAccount)) continue;
        const account = rawAccount as Record<string, Object>;
        if (typeof account.id === 'string') {
          accountIndexById.set(account.id, accountIndexById.has(account.id) ? -1 : idx);
        }
      }
      const updatedAccounts: Object[] = existingAccounts.slice();
      const stampAccounts = stamp.accounts as Object[];
      for (let idx = 0; idx < stampAccounts.length; idx += 1) {
        const rawAccountStamp = stampAccounts[idx];
        if (!isPlainRecord(rawAccountStamp)) continue;
        const accountStamp = rawAccountStamp as Record<string, Object>;
        if (typeof accountStamp.id !== 'string' || typeof accountStamp.checkedAt !== 'string') continue;
        const targetIndex = accountIndexById.get(accountStamp.id);
        if (targetIndex === undefined || targetIndex < 0) continue;
        const existingAccount = updatedAccounts[targetIndex];
        if (!isPlainRecord(existingAccount)) continue;
        const existingRec = existingAccount as Record<string, Object>;
        if (!isPlainRecord(existingRec.usageLimits)) continue;
        const existingUsageLimits = existingRec.usageLimits as Record<string, Object>;
        if (existingUsageLimits.checkedAt !== accountStamp.checkedAt) {
          const clonedUsageLimits = cloneRecord(existingUsageLimits);
          clonedUsageLimits.checkedAt = accountStamp.checkedAt;
          const clonedAccount = cloneRecord(existingRec);
          clonedAccount.usageLimits = clonedUsageLimits;
          updatedAccounts[targetIndex] = clonedAccount;
          accountsChanged = true;
        }
      }
      if (accountsChanged) {
        nextAccounts = updatedAccounts;
      }
    }
    if (nextCheckedAt === source.checkedAt && !accountsChanged) {
      next.push(source);
      continue;
    }
    changed = true;
    const updatedSource = cloneRecord(source);
    if (nextCheckedAt !== undefined) {
      updatedSource.checkedAt = nextCheckedAt;
    }
    if (nextAccounts !== undefined) {
      updatedSource.accounts = nextAccounts;
    }
    next.push(updatedSource);
  }
  return changed ? next : (previous as Record<string, Object>[]);
}

const UNCHANGED_STRIPPED_KEYS: Set<string> = new Set<string>([
  'environmentThemes',
  'usageLimitSources',
  'hostPressure',
  'lastEventLoopStall',
  'serverTime'
]);

/**
 * Rebuilds an initial ServerConfig from a cached copy plus a snapshotUnchanged reply,
 * stripping all transient/stream-only fields before applying fresh stamps and connect metadata.
 */
export function expandSnapshotUnchangedConfig(
  cachedConfig: Record<string, Object>,
  event: Record<string, Object>
): Record<string, Object> {
  const rebuilt = cloneRecordOmit(cachedConfig, UNCHANGED_STRIPPED_KEYS);
  if (
    Array.isArray(rebuilt.providers) &&
    Array.isArray(event.providerCheckStamps) &&
    (event.providerCheckStamps as Object[]).length > 0
  ) {
    rebuilt.providers = applyServerProviderCheckStamps(
      rebuilt.providers as Object[],
      event.providerCheckStamps as Object[]
    );
  }
  if (event.lastEventLoopStall !== undefined) {
    rebuilt.lastEventLoopStall = event.lastEventLoopStall;
  }
  if (event.serverTime !== undefined) {
    rebuilt.serverTime = event.serverTime;
  }
  return rebuilt;
}

const DISCOVERY_EDITOR_KEYS: Set<string> = new Set<string>([
  'availableEditors',
  'shellRevealInFileManager',
  'shellRevealInFileManagerKind'
]);

/**
 * Applies a discoveryUpdated payload to ServerConfig, updating availableEditors,
 * shellRevealInFileManager, shellRevealInFileManagerKind, remoteOpenTargets, and directEndpoints
 * while preserving the original config reference on no-op updates.
 */
export function applyServerConfigDiscoveryUpdate(
  config: Record<string, Object>,
  payload: Record<string, Object>
): Record<string, Object> {
  let next: Record<string, Object> = config;
  const ensureMutable = (): Record<string, Object> => {
    if (next === config) {
      next = cloneRecord(config);
    }
    return next;
  };

  if (payload.availableEditors !== undefined) {
    const editorsSame = sameJsonValue(config.availableEditors, payload.availableEditors);
    const revealSame = sameJsonValue(config.shellRevealInFileManager, payload.shellRevealInFileManager);
    const kindSame = sameJsonValue(config.shellRevealInFileManagerKind, payload.shellRevealInFileManagerKind);
    if (!editorsSame || !revealSame || !kindSame) {
      next = cloneRecordOmit(next, DISCOVERY_EDITOR_KEYS);
      next.availableEditors = editorsSame ? config.availableEditors : payload.availableEditors;
      if (payload.shellRevealInFileManager !== undefined) {
        next.shellRevealInFileManager = payload.shellRevealInFileManager;
      }
      if (payload.shellRevealInFileManagerKind !== undefined) {
        next.shellRevealInFileManagerKind = payload.shellRevealInFileManagerKind;
      }
    }
  } else {
    if (
      payload.shellRevealInFileManager !== undefined &&
      !sameJsonValue(next.shellRevealInFileManager, payload.shellRevealInFileManager)
    ) {
      ensureMutable().shellRevealInFileManager = payload.shellRevealInFileManager;
    }
    if (
      payload.shellRevealInFileManagerKind !== undefined &&
      !sameJsonValue(next.shellRevealInFileManagerKind, payload.shellRevealInFileManagerKind)
    ) {
      ensureMutable().shellRevealInFileManagerKind = payload.shellRevealInFileManagerKind;
    }
  }

  if (
    payload.remoteOpenTargets !== undefined &&
    !sameJsonValue(next.remoteOpenTargets, payload.remoteOpenTargets)
  ) {
    ensureMutable().remoteOpenTargets = payload.remoteOpenTargets;
  }

  if (
    payload.directEndpoints !== undefined &&
    !sameJsonValue(next.directEndpoints, payload.directEndpoints)
  ) {
    ensureMutable().directEndpoints = payload.directEndpoints;
  }

  return next;
}

/**
 * Applies a checkStampsUpdated payload to ServerConfig (providers + usageLimitSources stamps),
 * preserving the original config reference when nothing changed.
 */
export function applyServerConfigCheckStampsUpdate(
  config: Record<string, Object>,
  payload: Record<string, Object>
): Record<string, Object> {
  let next: Record<string, Object> = config;
  if (
    Array.isArray(payload.providers) &&
    (payload.providers as Object[]).length > 0 &&
    Array.isArray(next.providers)
  ) {
    const origProviders = next.providers as Object[];
    const updatedProviders = applyServerProviderCheckStamps(origProviders, payload.providers as Object[]);
    if (updatedProviders !== origProviders) {
      next = next === config ? cloneRecord(config) : next;
      next.providers = updatedProviders;
    }
  }
  if (
    Array.isArray(payload.usageLimitSources) &&
    (payload.usageLimitSources as Object[]).length > 0 &&
    Array.isArray(next.usageLimitSources)
  ) {
    const origSources = next.usageLimitSources as Object[];
    const updatedSources = applyUsageLimitSourceCheckStamps(
      origSources,
      payload.usageLimitSources as Object[]
    );
    if (updatedSources !== origSources) {
      next = next === config ? cloneRecord(config) : next;
      next.usageLimitSources = updatedSources;
    }
  }
  return next;
}

/**
 * Builds the subscribeServerConfig RPC payload with compact delta opt-ins and an
 * independent sparseSettings + settingsDefaultsDigest toggle that stays false unless
 * the caller provides a verified non-empty settingsDefaultsDigest.
 */
export function buildSubscribeServerConfigPayload(
  opts?: ServerConfigSubscribeOptions
): Record<string, Object> {
  const options: ServerConfigSubscribeOptions = opts !== undefined ? opts : {};
  const payload: Record<string, Object> = {
    workspaceSnapshotsOnDemand:
      options.workspaceSnapshotsOnDemand !== undefined ? options.workspaceSnapshotsOnDemand : true,
    providerStatusDeltas:
      options.providerStatusDeltas !== undefined ? options.providerStatusDeltas : true,
    omitKeybindings: options.omitKeybindings !== undefined ? options.omitKeybindings : true,
    modelCapabilityProfiles:
      options.modelCapabilityProfiles !== undefined ? options.modelCapabilityProfiles : true,
    discoveryDeltas: options.discoveryDeltas !== undefined ? options.discoveryDeltas : true,
    checkStampDeltas: options.checkStampDeltas !== undefined ? options.checkStampDeltas : true,
    hostPressure: options.hostPressure !== undefined ? options.hostPressure : true
  };

  if (options.usageLimitSources !== undefined) {
    payload.usageLimitSources = options.usageLimitSources;
  }
  if (options.environmentThemes !== undefined) {
    payload.environmentThemes = options.environmentThemes;
  }
  if (options.usageLimitsCommand !== undefined) {
    payload.usageLimitsCommand = options.usageLimitsCommand;
  }
  if (options.providerCatalogsOnDemand !== undefined) {
    payload.providerCatalogsOnDemand = options.providerCatalogsOnDemand;
  }
  if (options.providerCatalogDigests !== undefined) {
    payload.providerCatalogDigests = options.providerCatalogDigests;
  }

  const knownDigest =
    typeof options.knownConfigDigest === 'string' ? options.knownConfigDigest.trim() : '';
  if (knownDigest.length > 0) {
    payload.knownConfigDigest = knownDigest;
  }

  const defaultsDigest =
    typeof options.settingsDefaultsDigest === 'string' ? options.settingsDefaultsDigest.trim() : '';
  const enableSparseSettings = defaultsDigest.length > 0 && options.sparseSettings !== false;
  payload.sparseSettings = enableSparseSettings;
  if (enableSparseSettings) {
    payload.settingsDefaultsDigest = defaultsDigest;
  }

  return payload;
}
