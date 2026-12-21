import { http } from '@kit.NetworkKit';
import { record, text } from '../protocol/Wire';
import {
  CloudConfig, RelayChallenge, relayChallenge, RelayConnect, relayConnect,
  RelayEnvironmentRecord, relayEnvironments, RelayLink, relayLink, relayToken, RelayTokenCache,
  relayTokenMatches, relayStatus, RelayStatus, relayErrorMessage, RELAY_CONNECT_SCOPE,
  RELAY_MOBILE_SCOPE, RELAY_STATUS_SCOPE
} from '../protocol/Cloud';
import {
  buildApproveHostRequestPayload,
  parseRelayHostRequest,
  parseRelayHostRequestsResponse,
  relayHostRequestErrorMessage,
  RelayHostRequestView
} from '../protocol/RelayHostRequests';
import { CloudHttpFailure, CloudHttpResult, cloudHttp } from './CloudHttp';
import { DpopSigner } from './Dpop';
import { RelayTokenStore } from '../storage/CloudStores';

export class RelayFailure extends Error {
  status: number;
  code: string;
  reason: string;
  conflictStatus: string;
  constructor(status: number, value: Object) {
    let code = '';
    let reason = '';
    let conflictStatus = '';
    try {
      const row = record(value);
      code = row.code === undefined ? '' : text(row.code);
      reason = row.reason === undefined ? '' : text(row.reason);
      conflictStatus = typeof row.status === 'string' ? row.status : '';
    } catch (_) {}
    const msg = code.startsWith('host_request_')
      ? relayHostRequestErrorMessage(status, code, reason, conflictStatus)
      : relayErrorMessage(status, value);
    super(msg);
    this.status = status;
    this.code = code;
    this.reason = reason;
    this.conflictStatus = conflictStatus;
  }
}

function failure(error: CloudHttpFailure): RelayFailure {
  return new RelayFailure(error.status, error.value);
}

function invalidBearer(error: RelayFailure): boolean {
  return error.status === 401 && error.code === 'auth_invalid' && error.reason === 'invalid_bearer';
}

export type ClerkTokenReader = (forceRefresh?: boolean) => Promise<string>;

interface RelayAccessFlight {
  scopes: string[];
  rejected: string;
  promise: Promise<RelayTokenCache>;
}

export class CloudRelay {
  readonly relayUrl: string;
  private config: CloudConfig;
  private accountId: string;
  private readClerkToken: ClerkTokenReader;
  private active: () => boolean;
  private signer: DpopSigner;
  private tokens: RelayTokenStore;
  private cachedToken: RelayTokenCache | undefined = undefined;
  private inFlight: RelayAccessFlight[] = [];

  constructor(config: CloudConfig, accountId: string, readClerkToken: ClerkTokenReader,
    active: () => boolean, signer: DpopSigner, tokens: RelayTokenStore = new RelayTokenStore()) {
    this.config = config; this.relayUrl = config.relay.url;
    this.accountId = accountId; this.readClerkToken = readClerkToken; this.active = active;
    this.signer = signer; this.tokens = tokens;
  }

  private assertActive(): void {
    if (!this.active()) throw new Error('T3 Connect 账号已切换，已中止旧账号请求');
  }

  private target(path: string): string {
    return this.relayUrl + path;
  }

  private async exchange(scopes: string[], forceClerkRefresh: boolean = false, retryClerk: boolean = true,
    rejected: string = ''): Promise<RelayTokenCache> {
    this.assertActive();
    const subjectToken = await this.readClerkToken(forceClerkRefresh);
    this.assertActive();
    const target = this.target('/v1/client/dpop-token');
    const proof = await this.signer.prove('POST', target);
    this.assertActive();
    let result: CloudHttpResult;
    try {
      const headers: Record<string, string> = {};
      headers['dpop'] = proof;
      const body = 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:token-exchange') +
        '&subject_token=' + encodeURIComponent(subjectToken) +
        '&subject_token_type=' + encodeURIComponent('urn:ietf:params:oauth:token-type:jwt') +
        '&requested_token_type=' + encodeURIComponent('urn:ietf:params:oauth:token-type:access_token') +
        '&resource=' + encodeURIComponent(this.relayUrl) +
        '&scope=' + encodeURIComponent(scopes.join(' ')) +
        '&client_id=t3-mobile';
      result = await cloudHttp(target, http.RequestMethod.POST, headers, body,
        'application/x-www-form-urlencoded');
    } catch (error) {
      if (error instanceof CloudHttpFailure) {
        const parsed = failure(error);
        if (retryClerk && invalidBearer(parsed)) {
          return this.exchange(scopes, true, false, rejected);
        }
        throw parsed;
      }
      throw error as Error;
    }
    this.assertActive();
    const token = relayToken(result.value, scopes);
    const thumbprint = await this.signer.thumbprint();
    this.assertActive();
    const cache: RelayTokenCache = {
      accountId: this.accountId,
      clientId: 't3-mobile',
      relayUrl: this.relayUrl,
      thumbprint,
      scopes,
      accessToken: token.accessToken,
      expiresAtMillis: Date.now() + token.expiresIn * 1000
    };
    const keepExisting = this.cachedToken !== undefined &&
      this.cachedToken.accessToken !== rejected &&
      relayTokenMatches(this.cachedToken, this.accountId, 't3-mobile', this.relayUrl,
        cache.thumbprint, cache.scopes, Date.now()) &&
      this.cachedToken.scopes.length > cache.scopes.length;
    if (!keepExisting) {
      this.cachedToken = cache;
      try { await this.tokens.save(cache); } catch (_) {}
    }
    return cache;
  }

  private async loadCachedToken(): Promise<RelayTokenCache | undefined> {
    try {
      return await this.tokens.load();
    } catch (error) {
      const err = error instanceof Error ? error : new Error('T3 Connect 中继令牌缓存读取失败');
      if (err.message.includes('解锁')) throw err;
      try { await this.tokens.clear(); } catch (_) {}
      return undefined;
    }
  }

  private async resolveAccess(scopes: string[], rejected: string): Promise<RelayTokenCache> {
    this.assertActive();
    const thumbprint = await this.signer.thumbprint();
    if (rejected && this.cachedToken && this.cachedToken.accessToken === rejected) {
      this.cachedToken = undefined;
    }
    if (this.cachedToken && this.cachedToken.accessToken !== rejected &&
      relayTokenMatches(this.cachedToken, this.accountId, 't3-mobile', this.relayUrl, thumbprint, scopes, Date.now())) {
      return this.cachedToken;
    }
    const cached = await this.loadCachedToken();
    this.assertActive();
    if (cached && cached.accessToken !== rejected &&
      relayTokenMatches(cached, this.accountId, 't3-mobile', this.relayUrl, thumbprint, scopes, Date.now())) {
      this.cachedToken = cached;
      return cached;
    }
    if (rejected) {
      this.assertActive();
      this.cachedToken = undefined;
      try { await this.tokens.clear(); } catch (_) {}
    }
    return this.exchange(scopes, !!rejected, true, rejected);
  }

  private findInFlight(scopes: string[], rejected: string): RelayAccessFlight | undefined {
    for (const flight of this.inFlight) {
      if (!scopes.every((scope: string) => flight.scopes.includes(scope))) continue;
      if (!rejected || flight.rejected === rejected) return flight;
    }
    return undefined;
  }

  private async access(scopes: string[], rejected?: string): Promise<RelayTokenCache> {
    this.assertActive();
    const rejectedToken = rejected || '';
    const existing = this.findInFlight(scopes, rejectedToken);
    if (existing) {
      const token = await existing.promise;
      this.assertActive();
      return token;
    }
    let finished = false;
    let flight: RelayAccessFlight | undefined = undefined;
    const task = (async (): Promise<RelayTokenCache> => {
      try {
        return await this.resolveAccess(scopes, rejectedToken);
      } finally {
        finished = true;
        if (flight) {
          const idx = this.inFlight.indexOf(flight);
          if (idx >= 0) this.inFlight.splice(idx, 1);
        }
      }
    })();
    if (!finished) {
      const created: RelayAccessFlight = {
        scopes: scopes.slice(),
        rejected: rejectedToken,
        promise: task
      };
      flight = created;
      this.inFlight.push(created);
    }
    return task;
  }

  private async request(method: http.RequestMethod, path: string, scopes: string[],
    body: string = '', contentType: string = '', retry: boolean = true): Promise<Object> {
    this.assertActive();
    const token = await this.access(scopes);
    const target = this.target(path);
    const proof = await this.signer.prove(method as string, target, token.accessToken);
    this.assertActive();
    try {
      const headers: Record<string, string> = {
        'Authorization': 'DPoP ' + token.accessToken,
        'dpop': proof
      };
      const result = await cloudHttp(target, method, headers, body, contentType);
      this.assertActive();
      return result.value;
    } catch (error) {
      if (error instanceof CloudHttpFailure) {
        const parsed = failure(error);
        if (retry && invalidBearer(parsed)) {
          await this.access(scopes, token.accessToken);
          return this.request(method, path, scopes, body, contentType, false);
        }
        throw parsed;
      }
      throw error as Error;
    }
  }

  private async bearer(method: http.RequestMethod, path: string,
    body: string = '', contentType: string = '', forceClerkRefresh: boolean = false, retry: boolean = true): Promise<Object> {
    this.assertActive();
    const clerkToken = await this.readClerkToken(forceClerkRefresh);
    this.assertActive();
    try {
      const headers: Record<string, string> = { 'Authorization': 'Bearer ' + clerkToken };
      const result = await cloudHttp(this.target(path), method, headers, body, contentType);
      this.assertActive();
      return result.value;
    } catch (error) {
      if (error instanceof CloudHttpFailure) {
        const parsed = failure(error);
        if (retry && invalidBearer(parsed)) {
          return this.bearer(method, path, body, contentType, true, false);
        }
        throw parsed;
      }
      throw error as Error;
    }
  }

  async listEnvironments(): Promise<RelayEnvironmentRecord[]> {
    return relayEnvironments(await this.bearer(http.RequestMethod.GET, '/v1/environments'));
  }

  async createLinkChallenge(): Promise<RelayChallenge> {
    return relayChallenge(await this.bearer(http.RequestMethod.POST,
      '/v1/client/environment-link-challenges', JSON.stringify({
        notificationsEnabled: false,
        liveActivitiesEnabled: false,
        managedTunnelsEnabled: true
      }), 'application/json'));
  }

  async linkEnvironment(environmentId: string, proof: string, deviceId: string): Promise<RelayLink> {
    const payload = JSON.stringify({
      deviceId,
      proof,
      notificationsEnabled: false,
      liveActivitiesEnabled: false,
      managedTunnelsEnabled: true
    });
    return relayLink(await this.bearer(http.RequestMethod.POST, '/v1/client/environment-links',
      payload, 'application/json'), environmentId);
  }

  async unlinkEnvironment(environmentId: string): Promise<void> {
    await this.bearer(http.RequestMethod.DELETE,
      '/v1/client/environment-links/' + encodeURIComponent(environmentId));
  }

  async status(environment: RelayEnvironmentRecord): Promise<RelayStatus> {
    return relayStatus(await this.request(http.RequestMethod.POST,
      '/v1/environments/' + encodeURIComponent(environment.environmentId) + '/status',
      [RELAY_STATUS_SCOPE, RELAY_CONNECT_SCOPE]), environment);
  }

  async connect(environmentId: string, deviceId: string): Promise<RelayConnect> {
    const thumbprint = await this.signer.thumbprint();
    return relayConnect(await this.request(http.RequestMethod.POST,
      '/v1/environments/' + encodeURIComponent(environmentId) + '/connect',
      [RELAY_CONNECT_SCOPE], JSON.stringify({
        deviceId,
        clientKeyThumbprint: thumbprint
      }), 'application/json'), environmentId);
  }

  async listDevices(): Promise<Object[]> {
    const value = record(await this.bearer(http.RequestMethod.GET, '/v2/client/devices'));
    return Array.isArray(value.devices) ? value.devices as Object[] : [];
  }

  async unregisterDevice(deviceId: string): Promise<void> {
    await this.request(http.RequestMethod.DELETE,
      '/v1/mobile/devices/' + encodeURIComponent(deviceId), [RELAY_MOBILE_SCOPE]);
  }

  async listHostRequests(): Promise<RelayHostRequestView[]> {
    return parseRelayHostRequestsResponse(await this.bearer(http.RequestMethod.GET, '/v1/client/host-requests'));
  }

  async approveHostRequest(request: RelayHostRequestView): Promise<RelayHostRequestView | undefined> {
    const payload = buildApproveHostRequestPayload(request);
    const result = await this.bearer(
      http.RequestMethod.POST,
      '/v1/client/host-requests/' + encodeURIComponent(request.requestId) + '/approve',
      JSON.stringify(payload),
      'application/json'
    );
    return parseRelayHostRequest(result);
  }

  async rejectHostRequest(requestId: string): Promise<RelayHostRequestView | undefined> {
    const trimmed = requestId.trim();
    if (!trimmed) throw new Error('主机请求标识无效');
    const result = await this.bearer(
      http.RequestMethod.POST,
      '/v1/client/host-requests/' + encodeURIComponent(trimmed) + '/reject'
    );
    return parseRelayHostRequest(result);
  }

  async resetTokenCache(): Promise<void> {
    this.cachedToken = undefined;
    await this.tokens.clear();
  }
}
