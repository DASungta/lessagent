import { optionalRecord, record } from './Wire';

// Upstream alignment: t3code 73cfeaa6d59
// - packages/contracts/src/managedPolicy.ts
// - apps/server/src/policy/ManagedPolicy.ts
// - packages/contracts/src/auth.ts
// - packages/client-runtime/src/linkRequest.ts
// - packages/client-runtime/src/state/peerPairingCode.ts

const DEFAULT_PEER_PAIRING_LABEL = 'T3 Code link';
const MAX_CREDENTIAL_LENGTH = 4096;
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;

export const AUTH_MCP_CLIENT_ACCESS_VALUES: string[] = [
  'read-only',
  'approval-required',
  'auto-accept-edits',
  'auto',
  'full-access'
];

export function isAuthMcpClientAccess(access: string): boolean {
  return AUTH_MCP_CLIENT_ACCESS_VALUES.includes(access);
}

export interface PeerLinksAvailability {
  available: boolean;
  supported: boolean;
  policyDisabled: boolean;
  legacySetting: boolean | undefined;
  supportsLegacyToggle: boolean;
}

export function resolvePeerLinksAvailability(config: Object | undefined): PeerLinksAvailability {
  const root = optionalRecord(config);
  const environment = optionalRecord(root !== undefined ? root.environment : undefined);
  const capabilities = optionalRecord(environment !== undefined ? environment.capabilities : undefined);
  const supported = capabilities !== undefined && capabilities.peerLinks === true;

  const managedPolicy = optionalRecord(root !== undefined ? root.managedPolicy : undefined);
  const limits = optionalRecord(managedPolicy !== undefined ? managedPolicy.limits : undefined);
  // Upstream ManagedPolicySummaryLimits.linkedEnvironments: Schema.optionalKey(Schema.Boolean);
  // omitted or true allows linking, only explicit false restricts.
  const policyDisabled = limits !== undefined && limits.linkedEnvironments === false;

  const settings = optionalRecord(root !== undefined ? root.settings : undefined);
  const rawLegacy = settings !== undefined ? settings.linkedEnvironmentsEnabled : undefined;
  if (typeof rawLegacy === 'boolean') {
    const legacySetting: boolean = rawLegacy;
    return {
      available: supported && !policyDisabled && legacySetting,
      supported,
      policyDisabled,
      legacySetting,
      supportsLegacyToggle: true
    };
  }

  return {
    available: supported && !policyDisabled,
    supported,
    policyDisabled,
    legacySetting: undefined,
    supportsLegacyToggle: false
  };
}

export function offersPeerLinksFromConfig(config: Object | undefined): boolean {
  return resolvePeerLinksAvailability(config).available;
}

export function supportsPeerLinkPairingCodes(descriptorOrCapabilities: Object | undefined): boolean {
  const root = optionalRecord(descriptorOrCapabilities);
  if (root === undefined) return false;
  if (typeof root.peerLinkPairingCodes === 'boolean') {
    return root.peerLinkPairingCodes === true;
  }
  const directCaps = optionalRecord(root.capabilities);
  if (directCaps !== undefined) {
    return directCaps.peerLinkPairingCodes === true;
  }
  const environment = optionalRecord(root.environment);
  const envCaps = optionalRecord(environment !== undefined ? environment.capabilities : undefined);
  if (envCaps !== undefined) {
    return envCaps.peerLinkPairingCodes === true;
  }
  const descriptor = optionalRecord(root.descriptor);
  const descCaps = optionalRecord(descriptor !== undefined ? descriptor.capabilities : undefined);
  if (descCaps !== undefined) {
    return descCaps.peerLinkPairingCodes === true;
  }
  return false;
}

export function peerLinkMcpScopes(access: string): string[] {
  if (!isAuthMcpClientAccess(access)) {
    throw new Error('链接权限无效');
  }
  if (access === 'read-only') {
    return ['orchestration:read'];
  }
  if (access === 'full-access') {
    return [
      'orchestration:read',
      'orchestration:operate',
      'settings:write',
      'source-control:write'
    ];
  }
  return ['orchestration:read', 'orchestration:operate'];
}

export function buildPeerLinkPairingMintPayload(
  access: string,
  label: string,
  supportsDedicatedPeerCode: boolean,
  legacyScopes?: string[]
): Record<string, Object> {
  if (!isAuthMcpClientAccess(access)) {
    throw new Error('链接权限无效');
  }
  const normalizedLabel = label.trim() || DEFAULT_PEER_PAIRING_LABEL;
  if (supportsDedicatedPeerCode) {
    const dedicated: Record<string, Object> = {
      'label': normalizedLabel,
      'access': access,
      'purpose': 'peer-link'
    };
    return dedicated;
  }
  const scopes: string[] =
    legacyScopes !== undefined && legacyScopes.length > 0
      ? legacyScopes.slice()
      : peerLinkMcpScopes(access);
  const legacy: Record<string, Object> = {
    'label': normalizedLabel,
    'scopes': scopes
  };
  return legacy;
}

export interface VerifiedPeerPairingCode {
  credential: string;
  purpose: string;
  access: string;
  environmentId: string;
  oneTime: boolean;
}

function isExplicitlyNonOneTime(row: Record<string, Object>): boolean {
  if (row.oneTime === false) return true;
  if (row.singleUse === false) return true;
  if (row.reusable === true) return true;
  if (row.multiUse === true) return true;
  if (typeof row.maxUses === 'number') {
    const maxUses = row.maxUses as number;
    if (!Number.isFinite(maxUses) || maxUses > 1) return true;
  }
  return false;
}

export function validatePeerLinkPairingResponse(
  raw: Object,
  expectedAccess: string,
  expectedEnvironmentId: string,
  requireDedicatedPeerCode: boolean
): VerifiedPeerPairingCode {
  const row = record(raw);
  if (typeof row.credential !== 'string') {
    throw new Error('配对码响应缺少有效凭据');
  }
  const credential = row.credential.trim();
  if (!credential || credential.length > MAX_CREDENTIAL_LENGTH || CONTROL_CHAR_PATTERN.test(credential)) {
    throw new Error('配对码响应无效');
  }

  let returnedEnvironmentId = '';
  if (row.environmentId !== undefined && row.environmentId !== null) {
    if (typeof row.environmentId !== 'string') {
      throw new Error('配对码响应的环境标识无效');
    }
    returnedEnvironmentId = row.environmentId.trim();
  }
  const expectedEnv = expectedEnvironmentId.trim();
  if (returnedEnvironmentId && expectedEnv && returnedEnvironmentId !== expectedEnv) {
    throw new Error('配对码响应的环境身份不一致');
  }
  const environmentId = returnedEnvironmentId || expectedEnv;

  const purpose = typeof row.purpose === 'string' ? row.purpose : '';
  const access = typeof row.access === 'string' ? row.access : '';
  const oneTime = !isExplicitlyNonOneTime(row);

  if (requireDedicatedPeerCode) {
    if (!isAuthMcpClientAccess(expectedAccess)) {
      throw new Error('链接权限无效');
    }
    if (purpose !== 'peer-link') {
      throw new Error('服务端未签发专用链接配对码');
    }
    if (access !== expectedAccess) {
      throw new Error('配对码授权级别与请求不一致');
    }
    if (!oneTime) {
      throw new Error('配对码必须为一次性凭据');
    }
  } else if (access && expectedAccess && access !== expectedAccess) {
    throw new Error('配对码授权级别与请求不一致');
  }

  return {
    credential,
    purpose,
    access,
    environmentId,
    oneTime
  };
}
