import { http } from '@kit.NetworkKit';
import { shouldBypassSystemProxy } from '../protocol/Hosts';

/**
 * Applies the shared direct-route proxy policy for LAN/loopback/tailnet hosts:
 * bypasses the system proxy on private/direct targets and leaves public targets
 * using the platform default proxy.
 */
export function withDirectProxyPolicy(target: string, options: http.HttpRequestOptions): http.HttpRequestOptions {
  if (shouldBypassSystemProxy(target)) {
    options.usingProxy = false;
  }
  return options;
}
