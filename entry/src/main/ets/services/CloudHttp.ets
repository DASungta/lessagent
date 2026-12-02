import { http } from '@kit.NetworkKit';
import { record } from '../protocol/Wire';
import { VoiceAbortSignal, VoiceCancelledError } from '../protocol/VoiceProtocol';

export interface CloudHttpResult {
  status: number;
  value: Object;
  headers: Record<string, string>;
}

export interface CloudHttpRawResult {
  status: number;
  value: Object;
  headers: Record<string, string>;
  rawBody: string;
}

export class CloudHttpFailure extends Error {
  status: number;
  value: Object;
  headers: Record<string, string>;
  rawBody: string;
  constructor(status: number, value: Object, headers: Record<string, string> = {}, rawBody: string = '') {
    super('T3 Connect HTTP ' + status);
    this.status = status;
    this.value = value;
    this.headers = headers;
    this.rawBody = rawBody;
  }
}

function parsed(result: string | Object | ArrayBuffer | undefined): Object {
  const empty: Record<string, Object> = {};
  if (typeof result !== 'string') return empty;
  if (!result.trim()) return empty;
  try {
    return record(JSON.parse(result) as Object);
  } catch (_) {
    return empty;
  }
}

function normalizedHeaders(raw: Object | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
  const source = raw as Record<string, Object>;
  for (const key of Object.keys(source)) {
    const value = source[key];
    const lower = key.toLowerCase();
    if (typeof value === 'string') {
      result[lower] = value;
    } else if (Array.isArray(value)) {
      const first = (value as Object[]).find((item: Object) => typeof item === 'string' && (item as string).length > 0);
      if (typeof first === 'string') result[lower] = first;
    }
  }
  return result;
}

export async function cloudHttp(target: string, method: http.RequestMethod, headers: Record<string, string>,
  body: string = '', contentType: string = '', readTimeoutMs: number = 15000): Promise<CloudHttpResult> {
  const request = http.createHttp();
  try {
    const header: Record<string, string> = { 'Accept': 'application/json' };
    for (const key of Object.keys(headers)) header[key] = headers[key];
    if (body && contentType) header['Content-Type'] = contentType;
    const options: http.HttpRequestOptions = {
      method, header, connectTimeout: Math.min(readTimeoutMs, 10000), readTimeout: readTimeoutMs,
      usingCache: false, maxRedirects: 0, expectDataType: http.HttpDataType.STRING
    };
    if (body) options.extraData = body;
    const response = await request.request(target, options);
    const rawBody = typeof response.result === 'string' ? response.result : '';
    const value = parsed(rawBody);
    const responseHeaders = normalizedHeaders(response.header as Object | undefined);
    if (response.responseCode < 200 || response.responseCode >= 300) {
      throw new CloudHttpFailure(response.responseCode, value, responseHeaders, rawBody);
    }
    return { status: response.responseCode, value, headers: responseHeaders };
  } catch (error) {
    if (error instanceof CloudHttpFailure) throw error as CloudHttpFailure;
    throw new Error('T3 Connect 网络请求失败，请检查网络与中继地址');
  } finally {
    request.destroy();
  }
}

// Supports binary ArrayBuffer bodies, per-endpoint readTimeoutMs, structured rawBody preservation,
// and Promise.race local abort so UI never hangs if HttpRequest.destroy() does not settle the native promise.
export async function cloudHttpRaw(
  target: string,
  method: http.RequestMethod,
  headers: Record<string, string>,
  body?: string | ArrayBuffer,
  contentType: string = '',
  readTimeoutMs: number = 15000,
  signal?: VoiceAbortSignal
): Promise<CloudHttpRawResult> {
  if (signal && signal.aborted) {
    throw new VoiceCancelledError();
  }
  const request = http.createHttp();
  let unsubscribeAbort: (() => void) | undefined = undefined;
  let destroyed = false;
  const destroyOnce = (): void => {
    if (destroyed) return;
    destroyed = true;
    try { request.destroy(); } catch (_) {}
  };
  try {
    const header: Record<string, string> = { 'Accept': 'application/json' };
    for (const key of Object.keys(headers)) header[key] = headers[key];
    const options: http.HttpRequestOptions = {
      method,
      header,
      connectTimeout: Math.min(readTimeoutMs, 15000),
      readTimeout: readTimeoutMs,
      usingCache: false,
      maxRedirects: 0,
      expectDataType: http.HttpDataType.STRING
    };
    if (body !== undefined) {
      if (typeof body === 'string') {
        if (body.length > 0) {
          options.extraData = body;
          if (contentType) header['Content-Type'] = contentType;
        }
      } else {
        options.extraData = body;
        header['Content-Type'] = contentType || 'application/octet-stream';
      }
    }
    const pending = request.request(target, options);
    let response: http.HttpResponse;
    if (signal) {
      // Prevent unhandled rejection if abort wins the race and native request later fails.
      void pending.catch(() => {});
      let rejectAbort: ((reason: Error) => void) | undefined = undefined;
      const abortPromise = new Promise<http.HttpResponse>((_resolve, reject) => {
        rejectAbort = reject;
      });
      unsubscribeAbort = signal.onAbort(() => {
        destroyOnce();
        if (rejectAbort) rejectAbort(new VoiceCancelledError() as Error);
      });
      response = await Promise.race([pending, abortPromise]);
    } else {
      response = await pending;
    }
    if (signal && signal.aborted) {
      throw new VoiceCancelledError();
    }
    const rawBody = typeof response.result === 'string' ? response.result : '';
    const value = parsed(rawBody);
    const responseHeaders = normalizedHeaders(response.header as Object | undefined);
    if (response.responseCode < 200 || response.responseCode >= 300) {
      throw new CloudHttpFailure(response.responseCode, value, responseHeaders, rawBody);
    }
    return { status: response.responseCode, value, headers: responseHeaders, rawBody };
  } catch (error) {
    if (error instanceof VoiceCancelledError) throw error as VoiceCancelledError;
    if (error instanceof CloudHttpFailure) throw error as CloudHttpFailure;
    throw new Error('T3 Connect 网络请求失败，请检查网络与中继地址');
  } finally {
    if (unsubscribeAbort) {
      unsubscribeAbort();
      unsubscribeAbort = undefined;
    }
    destroyOnce();
  }
}
