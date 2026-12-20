import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { mcpAppUrl } from './load-core.mjs';

const McpApp = await import(mcpAppUrl);

function extractRelayScript(html) {
  const start = html.indexOf('<script>');
  const end = html.lastIndexOf('</script>');
  assert.ok(start >= 0 && end > start, 'relay HTML must contain inline <script>');
  return html.slice(start + '<script>'.length, end);
}

function createRelayHarness(src, allow, secret) {
  const html = McpApp.mcpAppRelayDocument(src, allow, secret);
  const script = extractRelayScript(html);

  const frameListeners = new Map();
  const windowListeners = new Map();
  const hostPosts = [];
  const eventsOrder = [];
  const frameContentWindow = {
    postMessageCalled: false,
    postMessage() {
      this.postMessageCalled = true;
    }
  };
  let assignedSrc = '';
  const frame = {
    id: 'app',
    contentWindow: frameContentWindow,
    addEventListener(type, fn) {
      eventsOrder.push('frame:' + type);
      const list = frameListeners.get(type) || [];
      list.push(fn);
      frameListeners.set(type, list);
    },
    get src() {
      return assignedSrc;
    },
    set src(value) {
      eventsOrder.push('frame:src');
      assignedSrc = value;
    }
  };
  const document = {
    activeElement: null,
    getElementById(id) {
      return id === 'app' ? frame : null;
    }
  };
  const navigator = {
    userActivation: { isActive: false }
  };
  const location = {
    origin: 'null'
  };
  const windowObj = {
    __t3McpHost: {
      post(raw) {
        hostPosts.push(raw);
      }
    },
    addEventListener(type, fn) {
      eventsOrder.push('window:' + type);
      const list = windowListeners.get(type) || [];
      list.push(fn);
      windowListeners.set(type, list);
    }
  };

  const runner = new Function('document', 'window', 'navigator', 'location', script);
  runner(document, windowObj, navigator, location);

  const dispatchWindowMessage = (event) => {
    for (const fn of (windowListeners.get('message') || [])) fn(event);
  };
  const dispatchFrameLoad = () => {
    for (const fn of (frameListeners.get('load') || [])) fn({});
  };
  const createMockPort = () => {
    const sentToApp = [];
    const port = {
      onmessage: null,
      closed: false,
      closeCalls: 0,
      close() {
        this.closed = true;
        this.closeCalls += 1;
      },
      postMessage(data) {
        sentToApp.push(data);
      },
      deliverFromApp(data) {
        if (typeof this.onmessage === 'function') this.onmessage({ data });
      },
      sentToApp
    };
    return port;
  };

  return {
    html,
    script,
    frame,
    frameContentWindow,
    document,
    navigator,
    location,
    window: windowObj,
    hostPosts,
    eventsOrder,
    dispatchWindowMessage,
    dispatchFrameLoad,
    createMockPort
  };
}

test('mcpAppRelayDocument emits strict sandbox, escapes attributes/scripts, and binds listeners before frame.src', () => {
  const maliciousSrc = 'https://host.test/app.html?q=</script><img src=x>&a=1\u2028\u2029';
  const maliciousAllow = 'clipboard-write" onload="alert(1)\'<> &';
  const maliciousSecret = 'sec</script>&\u2028\u2029';
  const html = McpApp.mcpAppRelayDocument(maliciousSrc, maliciousAllow, maliciousSecret);

  assert.ok(html.includes('<iframe id="app" sandbox="allow-scripts allow-forms" referrerpolicy="no-referrer" allow="'));
  assert.equal(html.includes('allow-same-origin'), false);
  assert.equal(html.includes('allow-top-navigation'), false);
  assert.equal(html.includes('allow-popups'), false);

  // Attribute escaping prevents breakout from allow="..."
  assert.ok(html.includes('allow="clipboard-write&quot; onload=&quot;alert(1)&#39;&lt;&gt; &amp;"'));

  // Inline script escaping prevents </script> breakout and JS line-separator syntax errors
  const script = extractRelayScript(html);
  assert.equal(script.includes('</script>'), false);
  assert.equal(script.includes('\u2028'), false);
  assert.equal(script.includes('\u2029'), false);
  assert.ok(script.includes('\\u003c/script\\u003e'));

  // Executing the escaped relay script recovers exact src & registers listeners BEFORE assigning frame.src
  const h = createRelayHarness(maliciousSrc, 'clipboard-write', maliciousSecret);
  assert.equal(h.frame.src, maliciousSrc);
  const srcIndex = h.eventsOrder.indexOf('frame:src');
  assert.ok(srcIndex >= 3);
  assert.ok(h.eventsOrder.indexOf('window:pagehide') < srcIndex);
  assert.ok(h.eventsOrder.indexOf('frame:load') < srcIndex);
  assert.ok(h.eventsOrder.indexOf('window:message') < srcIndex);
});

test('relay fails closed with unlinked if first frame message lacks marker or MessagePort', () => {
  const h1 = createRelayHarness('https://host.test/app.html', '', 'secret-1');
  // Messages from unrelated sources are ignored
  h1.dispatchWindowMessage({ source: {}, data: { jsonrpc: '2.0', method: 'ping', id: 1 }, ports: [] });
  assert.equal(h1.hostPosts.length, 0);

  // First message from frame without t3-mcp-app-document marker -> unlinked & disabled
  h1.dispatchWindowMessage({
    source: h1.frameContentWindow,
    data: { jsonrpc: '2.0', method: 'ui/initialize', id: 1 },
    ports: []
  });
  assert.equal(h1.hostPosts.length, 1);
  const env1 = McpApp.parseMcpAppRelayEnvelope(h1.hostPosts[0], 'secret-1', 1, 1);
  assert.deepEqual(env1, { kind: 'control', control: 'unlinked', linked: false, active: false });

  // Further messages (even with valid handshake later) are dropped because live=false
  const port1 = h1.createMockPort();
  h1.dispatchWindowMessage({
    source: h1.frameContentWindow,
    data: { t3: McpApp.MCP_APP_DOCUMENT_MESSAGE },
    ports: [port1]
  });
  assert.equal(h1.hostPosts.length, 1);
  h1.window.__t3McpAppReceive({ jsonrpc: '2.0', id: 1, result: {} });
  assert.equal(port1.sentToApp.length, 0);

  // First message has marker but NO MessagePort -> also unlinked
  const h2 = createRelayHarness('https://host.test/app.html', '', 'secret-2');
  h2.dispatchWindowMessage({
    source: h2.frameContentWindow,
    data: { t3: McpApp.MCP_APP_DOCUMENT_MESSAGE },
    ports: []
  });
  assert.equal(h2.hostPosts.length, 1);
  const env2 = McpApp.parseMcpAppRelayEnvelope(h2.hostPosts[0], 'secret-2', 3, 3);
  assert.equal(env2?.kind, 'control');
  assert.equal(env2?.control, 'unlinked');
});

test('relay enforces MessagePort handshake, alive-probe liveness, 256 cap, active sampling, and navigation kill', () => {
  const secret = 'deadbeef0123456789abcdef01234567';
  const h = createRelayHarness('https://host.test/app.html', 'clipboard-write', secret);
  const port = h.createMockPort();

  // Valid handshake binds port and notifies host via outer control discriminator with receivedProof
  h.dispatchWindowMessage({
    source: h.frameContentWindow,
    data: { t3: McpApp.MCP_APP_DOCUMENT_MESSAGE, proof: 'proof-token-1' },
    ports: [port]
  });
  assert.equal(h.hostPosts.length, 1);
  const rawLinked = JSON.parse(h.hostPosts[0]);
  assert.equal(rawLinked.control, 'linked');
  assert.equal(rawLinked.message, undefined);
  assert.equal(rawLinked.receivedProof, 'proof-token-1');
  const linkedEnv = McpApp.parseMcpAppRelayEnvelope(h.hostPosts[0], secret, 2, 2);
  assert.deepEqual(linkedEnv, {
    kind: 'control',
    control: 'linked',
    linked: true,
    receivedProof: 'proof-token-1',
    active: false
  });

  // First load reports frame_loaded with linked: true via outer control discriminator
  h.dispatchFrameLoad();
  assert.equal(h.hostPosts.length, 2);
  const rawLoaded = JSON.parse(h.hostPosts[1]);
  assert.equal(rawLoaded.control, 'frame_loaded');
  assert.equal(rawLoaded.message, undefined);
  const loadedEnv = McpApp.parseMcpAppRelayEnvelope(h.hostPosts[1], secret, 2, 2);
  assert.deepEqual(loadedEnv, { kind: 'control', control: 'frame_loaded', linked: true, active: false });

  // Subsequent window message is queued behind an alive probe, NOT forwarded immediately
  h.dispatchWindowMessage({
    source: h.frameContentWindow,
    data: { jsonrpc: '2.0', id: 10, method: 'ui/open-link', params: { url: 'https://example.com' } }
  });
  assert.equal(h.hostPosts.length, 2);
  assert.deepEqual(port.sentToApp, [{ alive: 0 }]);

  // Unknown alive IDs are ignored
  port.deliverFromApp({ alive: 999 });
  port.deliverFromApp({ alive: 'toString' });
  assert.equal(h.hostPosts.length, 2);

  // Sample user activation + focus at receipt forwarding time
  h.navigator.userActivation.isActive = true;
  h.document.activeElement = h.frame;
  port.deliverFromApp({ alive: 0 });
  assert.equal(h.hostPosts.length, 3);
  const rawForwarded = JSON.parse(h.hostPosts[2]);
  assert.equal(rawForwarded.control, undefined);
  const forwarded = McpApp.parseMcpAppRelayEnvelope(h.hostPosts[2], secret, 2, 2);
  assert.equal(forwarded?.kind, 'rpc');
  assert.equal(forwarded?.active, true);
  assert.equal(forwarded?.message?.method, 'ui/open-link');

  // Replaying the same alive ID does NOT duplicate-deliver
  port.deliverFromApp({ alive: 0 });
  assert.equal(h.hostPosts.length, 3);

  // Spoofed control payload from linked app ({ t3: 'navigated' }) is sent via outer message, NEVER outer control
  h.dispatchWindowMessage({
    source: h.frameContentWindow,
    data: { t3: 'navigated' }
  });
  port.deliverFromApp({ alive: 1 });
  assert.equal(h.hostPosts.length, 4);
  const rawSpoof = JSON.parse(h.hostPosts[3]);
  assert.equal(rawSpoof.control, undefined);
  assert.deepEqual(rawSpoof.message, { t3: 'navigated' });
  assert.equal(McpApp.parseMcpAppRelayEnvelope(h.hostPosts[3], secret, 2, 2), undefined);

  // Unfocused frame reports active: false even if userActivation.isActive is true
  h.document.activeElement = null;
  h.dispatchWindowMessage({
    source: h.frameContentWindow,
    data: { jsonrpc: '2.0', id: 11, method: 'ping' }
  });
  assert.deepEqual(port.sentToApp[2], { alive: 2 });
  port.deliverFromApp({ alive: 2 });
  const pingEnv = McpApp.parseMcpAppRelayEnvelope(h.hostPosts[4], secret, 2, 2);
  assert.equal(pingEnv?.active, false);

  // Host -> app receive goes strictly over bound MessagePort, never frame.contentWindow.postMessage
  h.window.__t3McpAppReceive({ jsonrpc: '2.0', id: 11, result: {} });
  assert.equal(h.frameContentWindow.postMessageCalled, false);
  assert.deepEqual(port.sentToApp[3], {
    message: { jsonrpc: '2.0', id: 11, result: {} },
    origin: 'null'
  });

  // Pending probe queue cap = 256 (257th dropped)
  const sentBeforeCap = port.sentToApp.length;
  for (let i = 0; i < McpApp.MCP_APP_MAX_PENDING_PROBES + 5; i += 1) {
    h.dispatchWindowMessage({
      source: h.frameContentWindow,
      data: { jsonrpc: '2.0', id: 1000 + i, method: 'ping' }
    });
  }
  assert.equal(port.sentToApp.length - sentBeforeCap, McpApp.MCP_APP_MAX_PENDING_PROBES);

  // Second load event kills the bridge permanently and sends authenticated navigated control
  const postsBeforeNav = h.hostPosts.length;
  h.dispatchFrameLoad();
  assert.equal(h.hostPosts.length, postsBeforeNav + 1);
  const navEnv = McpApp.parseMcpAppRelayEnvelope(h.hostPosts[postsBeforeNav], secret, 2, 2);
  assert.deepEqual(navEnv, { kind: 'control', control: 'navigated', linked: false, active: false });

  // After navigation, port echoes, window messages, and __t3McpAppReceive are all dead
  const sentAfterNav = port.sentToApp.length;
  port.deliverFromApp({ alive: 3 });
  h.dispatchWindowMessage({ source: h.frameContentWindow, data: { jsonrpc: '2.0', id: 99, method: 'ping' } });
  h.window.__t3McpAppReceive({ jsonrpc: '2.0', id: 99, result: {} });
  assert.equal(h.hostPosts.length, postsBeforeNav + 1);
  assert.equal(port.sentToApp.length, sentAfterNav);
});

test('parseMcpAppRelayEnvelope separates outer control discriminator from app message payloads', () => {
  const secret = 'abcd1234abcd1234abcd1234abcd1234';
  const validRpc = JSON.stringify({
    secret,
    active: true,
    message: { jsonrpc: '2.0', id: 1, method: 'ui/open-link', params: { url: 'https://example.com' } }
  });

  // Forged secret from nested iframe -> rejected
  assert.equal(
    McpApp.parseMcpAppRelayEnvelope(
      JSON.stringify({ secret: 'wrong', active: true, message: { jsonrpc: '2.0', id: 1, method: 'ping' } }),
      secret, 5, 5
    ),
    undefined
  );
  // Missing secret -> rejected
  assert.equal(
    McpApp.parseMcpAppRelayEnvelope(
      JSON.stringify({ active: true, message: { jsonrpc: '2.0', id: 1, method: 'ping' } }),
      secret, 5, 5
    ),
    undefined
  );
  // Stale generation -> rejected
  assert.equal(McpApp.parseMcpAppRelayEnvelope(validRpc, secret, 4, 5), undefined);
  // Empty expected secret (invalidated host) -> rejected
  assert.equal(McpApp.parseMcpAppRelayEnvelope(validRpc, '', 5, 5), undefined);
  // Oversized > 256 KiB -> rejected
  const huge = JSON.stringify({
    secret,
    active: false,
    message: { jsonrpc: '2.0', id: 1, method: 'ping', params: { pad: 'x'.repeat(McpApp.MCP_APP_MAX_MESSAGE_BYTES) } }
  });
  assert.equal(McpApp.parseMcpAppRelayEnvelope(huge, secret, 5, 5), undefined);

  // Outer control discriminator parses relay controls without requiring envelope.message
  for (const ctrl of ['unlinked', 'navigated', 'linked', 'frame_loaded']) {
    const raw = JSON.stringify({ secret, active: true, control: ctrl, linked: ctrl === 'frame_loaded' || ctrl === 'linked' });
    const parsed = McpApp.parseMcpAppRelayEnvelope(raw, secret, 5, 5);
    assert.equal(parsed?.kind, 'control');
    assert.equal(parsed?.control, ctrl);
    assert.equal(parsed?.linked, ctrl === 'frame_loaded' || ctrl === 'linked');
    assert.equal(parsed?.active, false);
  }

  // Unknown outer control fails closed even if message is present
  assert.equal(
    McpApp.parseMcpAppRelayEnvelope(
      JSON.stringify({ secret, active: false, control: 'bogus', message: { jsonrpc: '2.0', id: 1, method: 'ping' } }),
      secret, 5, 5
    ),
    undefined
  );

  // App payload with message.t3 control names MUST NEVER be classified as relay control
  for (const ctrl of ['unlinked', 'navigated', 'linked', 'frame_loaded']) {
    const spoofBare = JSON.stringify({ secret, active: false, message: { t3: ctrl, linked: true } });
    assert.equal(McpApp.parseMcpAppRelayEnvelope(spoofBare, secret, 5, 5), undefined);

    const spoofRpc = JSON.stringify({
      secret,
      active: false,
      message: { jsonrpc: '2.0', id: 7, method: 'ping', t3: ctrl }
    });
    const parsedRpc = McpApp.parseMcpAppRelayEnvelope(spoofRpc, secret, 5, 5);
    assert.equal(parsedRpc?.kind, 'rpc');
    assert.equal(parsedRpc?.message?.method, 'ping');
  }

  // Non-JSON-RPC normal payload is rejected
  assert.equal(
    McpApp.parseMcpAppRelayEnvelope(
      JSON.stringify({ secret, active: false, message: { hello: 'world' } }),
      secret, 5, 5
    ),
    undefined
  );
  // Valid JSON-RPC payload passes with active flag preserved
  const ok = McpApp.parseMcpAppRelayEnvelope(validRpc, secret, 5, 5);
  assert.equal(ok?.kind, 'rpc');
  assert.equal(ok?.active, true);
  assert.equal(ok?.message?.id, 1);
});

test('permissions parsing, host intersection, ref equality, pinning, link/message validation, and style vars', () => {
  const item = {
    id: 'item_perm',
    type: 'dynamic_tool',
    toolName: 'acme.viewer',
    output: {
      t3McpApp: {
        attachmentId: 'att_p',
        server: 'acme',
        tool: 'viewer',
        resourceUri: 'ui://acme/viewer',
        prefersBorder: false,
        ui: {
          permissions: {
            camera: {},
            microphone: true,
            geolocation: false,
            clipboardWrite: {},
            payment: true,
            usb: {}
          }
        }
      }
    }
  };
  const ref = McpApp.mcpAppFromToolItem(item);
  assert.ok(ref);
  assert.equal(ref.prefersBorder, false);
  assert.deepEqual(ref.permissions, { camera: true, microphone: true, clipboardWrite: true });

  // Default host policy intersects down to clipboard-write only
  assert.equal(McpApp.mcpAppAllowAttribute(ref.permissions), 'clipboard-write');
  // Custom host policy intersects all 4 recognized flags
  assert.equal(
    McpApp.mcpAppAllowAttribute(
      { camera: true, microphone: true, geolocation: true, clipboardWrite: true },
      { camera: true, microphone: false, geolocation: true, clipboardWrite: true }
    ),
    'camera; geolocation; clipboard-write'
  );
  assert.equal(McpApp.mcpAppAllowAttribute(undefined), '');

  // mcpAppReferencesEqual
  assert.equal(McpApp.mcpAppReferencesEqual(ref, { ...ref, title: 'Renamed' }), true);
  assert.equal(McpApp.mcpAppReferencesEqual(ref, { ...ref, attachmentId: 'att_other' }), false);
  assert.equal(McpApp.mcpAppReferencesEqual(ref, undefined), false);

  // Action pin checks all 4 fields
  const pin = { environmentId: 'env1', threadId: 'thr1', itemId: 'item1', generation: 2 };
  assert.equal(McpApp.mcpAppPinMatches(pin, { ...pin }), true);
  assert.equal(McpApp.mcpAppPinMatches(pin, { ...pin, environmentId: 'env2' }), false);
  assert.equal(McpApp.mcpAppPinMatches(pin, { ...pin, threadId: 'thr2' }), false);
  assert.equal(McpApp.mcpAppPinMatches(pin, { ...pin, itemId: 'item2' }), false);
  assert.equal(McpApp.mcpAppPinMatches(pin, { ...pin, generation: 3 }), false);
  assert.equal(McpApp.mcpAppPinMatches({ ...pin, itemId: '' }, { ...pin, itemId: '' }), false);

  // Link validation
  assert.equal(McpApp.validateMcpAppLinkUrl('https://example.com/path?a=1#b'), 'https://example.com/path?a=1#b');
  assert.equal(McpApp.validateMcpAppLinkUrl('http://localhost:3000/ok'), 'http://localhost:3000/ok');
  assert.equal(McpApp.validateMcpAppLinkUrl('javascript:alert(1)'), '');
  assert.equal(McpApp.validateMcpAppLinkUrl('data:text/html,hi'), '');
  assert.equal(McpApp.validateMcpAppLinkUrl('https://example.com/bad url'), '');
  assert.equal(McpApp.validateMcpAppLinkUrl('https://example.com/\nfoo'), '');
  assert.equal(McpApp.validateMcpAppLinkUrl('https://'), '');
  assert.equal(McpApp.validateMcpAppLinkUrl('https://example.com/' + 'a'.repeat(5000)), '');

  // Message validation: single object block, array of text blocks, and strict rejection of mixed/non-text blocks
  assert.equal(
    McpApp.validateMcpAppMessageText({
      role: 'user',
      content: { type: 'text', text: 'hi' }
    }),
    'hi'
  );
  assert.equal(
    McpApp.validateMcpAppMessageText({
      role: 'user',
      content: [{ type: 'text', text: 'First line' }, { type: 'text', text: 'Second line' }]
    }),
    'First line\nSecond line'
  );
  assert.equal(
    McpApp.validateMcpAppMessageText({
      role: 'user',
      content: [{ type: 'text', text: 'ok' }, { type: 'image', data: 'abc' }]
    }),
    ''
  );
  assert.equal(
    McpApp.validateMcpAppMessageText({
      role: 'user',
      content: [{ type: 'text', text: 'ok' }, null]
    }),
    ''
  );
  assert.equal(McpApp.validateMcpAppMessageText({ role: 'user', content: [] }), '');
  assert.equal(McpApp.validateMcpAppMessageText({ role: 'user', content: 'raw text' }), '');
  assert.equal(
    McpApp.validateMcpAppMessageText({
      role: 'assistant',
      content: [{ type: 'text', text: 'Not allowed' }]
    }),
    ''
  );
  assert.equal(McpApp.validateMcpAppMessageText({ role: 'user', content: [{ type: 'text', text: '   ' }] }), '');
  assert.equal(
    McpApp.validateMcpAppMessageText({
      role: 'user',
      content: [{ type: 'text', text: 'a'.repeat(McpApp.MCP_APP_MAX_MESSAGE_TEXT_CHARS + 1) }]
    }),
    ''
  );

  // buildMcpAppReceiveScript escapes </script> and line separators safely
  const receiveJs = McpApp.buildMcpAppReceiveScript({ jsonrpc: '2.0', id: 1, result: { text: '</script>\u2028' } });
  assert.ok(receiveJs.startsWith('window.__t3McpAppReceive && window.__t3McpAppReceive('));
  assert.equal(receiveJs.includes('</script>'), false);
  assert.equal(receiveJs.includes('\u2028'), false);

  // mcpAppStyleVariables preserves input vars and adds MCP Apps tokens
  const vars = McpApp.mcpAppStyleVariables({ '--background': '#0a0a0a', '--foreground': '#f5f5f5', '--border': '#262626' });
  assert.equal(vars['--background'], '#0a0a0a');
  assert.equal(vars['--color-background-primary'], '#0a0a0a');
  assert.equal(vars['--color-text-primary'], '#f5f5f5');
  assert.equal(vars['--color-border-primary'], '#262626');
});

test('McpAppView.ets enforces document-bound sandbox, valid RPC id, hostCapabilities, idempotent init, full scrollable dialog, and restricted data:text/html', async () => {
  const source = await readFile(new URL('../entry/src/main/ets/components/McpAppView.ets', import.meta.url), 'utf8');

  // Relay document loaded via loadData base64 (not top-level Web({ src: this.uri }))
  assert.ok(source.includes("this.controller.loadData(this.relayHtmlBase64, 'text/html', 'base64')"));
  assert.ok(source.includes("Web({ src: 'about:blank', controller: this.controller })"));
  assert.equal(source.includes('Web({ src: this.uri'), false);
  assert.equal(source.includes('MCP_APP_BRIDGE_SHIM_JS'), false);
  assert.equal(McpApp.MCP_APP_BRIDGE_SHIM_JS, undefined);

  // Hardened ArkWeb modifiers
  assert.ok(source.includes('.mixedMode(MixedMode.None)'));
  assert.ok(source.includes('.multiWindowAccess(false)'));
  assert.ok(source.includes('.domStorageAccess(false)'));
  assert.ok(source.includes('.fileAccess(false)'));
  assert.ok(source.includes('.geolocationAccess(false)'));
  assert.ok(source.includes('event.handler.setWebController(null)'));

  // Finding #16 & Mate 60 Pro ArkWeb lifecycle fix: dispatch loadData after initial about:blank onPageEnd so LoadUrl(about:blank) cannot abort it with ERR_ABORTED(-3)
  assert.ok(source.includes('private allowInitialHostDocument: boolean = false;'));
  assert.ok(source.includes('private hostDocumentDispatched: boolean = false;'));
  assert.ok(source.includes('this.allowInitialHostDocument = true;'));
  assert.ok(source.includes('.onPageEnd('));
  assert.ok(source.includes("if (url === 'about:blank' && !this.hostDocumentDispatched)"));
  assert.ok(source.includes('this.dispatchHostDocument(mountedKey);'));
  assert.ok(source.includes('this.controller.clearHistory();'));
  assert.ok(source.includes('this.clearHostHistory();'));
  const attachStart = source.indexOf('.onControllerAttached(');
  const pageEndStart = source.indexOf('.onPageEnd(', attachStart);
  assert.ok(attachStart > 0 && pageEndStart > attachStart);
  assert.equal(source.slice(attachStart, pageEndStart).includes('loadData('), false);
  const interceptStart = source.indexOf('.onLoadIntercept(');
  const interceptEnd = source.indexOf('.onErrorReceive(', interceptStart);
  assert.ok(interceptStart > 0 && interceptEnd > interceptStart);
  const interceptBlock = source.slice(interceptStart, interceptEnd);
  assert.equal(interceptBlock.includes('onOpenExternalLink'), false);
  assert.ok(interceptBlock.includes('if (this.allowInitialHostDocument)'));
  assert.ok(interceptBlock.includes('this.allowInitialHostDocument = false;'));
  assert.ok(interceptBlock.includes('!this.linked && !this.hostDocumentLoaded'));
  assert.equal(interceptBlock.includes("lower === 'about:blank' || lower.startsWith('data:text/html')"), false);

  // Finding #9: valid JSON-RPC request id guard precedes all side-effecting/request handlers & hostCapabilities advertises text
  assert.ok(source.includes('private isValidRequestId(id: Object | undefined): boolean'));
  assert.ok(source.includes("typeof id === 'string' || (typeof id === 'number' && Number.isFinite(id))"));
  const idGuardIndex = source.indexOf('const hasId = this.isValidRequestId(msg.id);');
  const initStart = source.indexOf("method === 'ui/initialize'");
  const displayModeStart = source.indexOf("method === 'ui/request-display-mode'");
  const openLinkStart = source.indexOf("method === 'ui/open-link'");
  const messageStart = source.indexOf("method === 'ui/message'");
  const toolsStart = source.indexOf("method === 'tools/call'");
  assert.ok(idGuardIndex > 0 && initStart > idGuardIndex && displayModeStart > initStart);
  assert.ok(openLinkStart > displayModeStart && messageStart > openLinkStart && toolsStart > messageStart);

  const initBlock = source.slice(initStart, displayModeStart);
  assert.ok(initBlock.includes("hostCaps['openLinks']"));
  assert.ok(initBlock.includes("hostCaps['serverTools']"));
  assert.ok(initBlock.includes("messageCap['text'] = messageTextCap;"));
  assert.ok(initBlock.includes("hostCaps['message'] = messageCap;"));
  assert.ok(initBlock.includes("updateModelContextCap['text'] = updateCtxTextCap;"));
  assert.ok(initBlock.includes("hostCaps['updateModelContext'] = updateModelContextCap;"));

  // Finding #10: idempotent initialization per generation + late tool-result delivery on revision change
  assert.ok(source.includes('private initializedGen: number = -1;'));
  assert.ok(source.includes('private deliveredToolResultRevision: string = \'\';'));
  assert.ok(source.includes('private fetchingToolResult: boolean = false;'));
  assert.ok(source.includes('if (this.initializedGen === boundGeneration) return;'));
  assert.ok(source.includes('deliverToolResultOnce('));
  const entryChangedStart = source.indexOf('private onEntryChanged(): void');
  const contextChangedStart = source.indexOf('private onContextChanged(): void');
  assert.ok(entryChangedStart > 0 && contextChangedStart > entryChangedStart);
  const entryChangedBlock = source.slice(entryChangedStart, contextChangedStart);
  assert.ok(entryChangedBlock.includes('mcpAppReferencesEqual('));
  assert.ok(entryChangedBlock.includes('this.initializedGen === this.generation'));
  assert.ok(entryChangedBlock.includes('deliverToolResultOnce(this.generation, this.entry.revision)'));

  // Finding #8b: scrollable @CustomDialog McpAppConfirmDialog with ZERO silent 600/1000-char truncation & pinned threadId
  assert.ok(source.includes('@CustomDialog'));
  assert.ok(source.includes('struct McpAppConfirmDialog'));
  assert.ok(source.includes('approvalTextParts('));
  assert.ok(source.includes('.constraintSize({ maxHeight: 340 })'));
  assert.ok(source.includes('new CustomDialogController('));
  assert.ok(source.includes('onWillDismiss'));
  assert.ok(source.includes('closeActiveConfirmDialog()'));
  assert.equal(source.includes('.slice(0, 600)'), false);
  assert.equal(source.includes('.slice(0, 1000)'), false);
  assert.equal(source.includes('TOOL_ARGS_PREVIEW_MAX_CHARS'), false);
  assert.equal(source.includes('DIALOG_PREVIEW_MAX_CHARS'), false);
  assert.equal(source.includes('AlertDialog.show('), false);
  assert.ok(source.includes('onSendMessage: (body: string, threadId?: string) => Promise<void>'));

  const openLinkBlock = source.slice(openLinkStart, messageStart);
  assert.ok(openLinkBlock.includes('!userActive'));
  assert.ok(openLinkBlock.includes('this.confirmAction('));
  assert.ok(openLinkBlock.includes('mcpAppPinMatches('));

  const messageBlock = source.slice(messageStart, toolsStart);
  assert.ok(messageBlock.includes('!userActive'));
  assert.ok(messageBlock.includes('this.confirmAction('));
  assert.ok(messageBlock.includes('mcpAppPinMatches('));
  assert.ok(messageBlock.includes('await this.onSendMessage(text, pin.threadId);'));

  // Round 2 fixes: refuse hidden confirmation payloads, validate ui/update-model-context, normalize tool results
  assert.ok(source.includes('disabled: this.hasHiddenBody()'));
  assert.ok(source.includes('if (body.length > 0 && approvalTextParts(body).hiddenLength > 0)'));
  assert.ok(source.includes('validateMcpAppModelContextParams(params)'));
  assert.ok(source.includes('normalizeMcpAppToolResult('));
});

test('normalizeMcpAppToolResult and validateMcpAppModelContextParams enforce upstream wire contracts', () => {
  const normalized = McpApp.normalizeMcpAppToolResult({
    content: [
      { type: 'text', text: 'ok' },
      { type: 'image', mimeType: 'image/png' }, // stored image missing inline data -> dropped
      { type: 'image', data: 'QUJD', mimeType: 'image/png' },
      { type: 'resource', resource: { uri: 'ui://a', text: 'body' } },
      { type: 'resource', resource: { uri: 'ui://empty' } }, // missing text/blob -> dropped
      { type: 'unknown', value: 1 }
    ],
    structuredContent: { count: 2 },
    isError: false,
    _meta: null
  });
  assert.deepEqual(normalized, {
    content: [
      { type: 'text', text: 'ok' },
      { type: 'image', data: 'QUJD', mimeType: 'image/png' },
      { type: 'resource', resource: { uri: 'ui://a', text: 'body' } }
    ],
    structuredContent: { count: 2 }
  });
  assert.equal('_meta' in normalized, false);
  assert.equal('isError' in normalized, false);

  assert.equal(McpApp.validateMcpAppModelContextParams({ content: 'not-array' }).valid, false);
  assert.equal(McpApp.validateMcpAppModelContextParams({ structuredContent: ['bad'] }).valid, false);
  assert.equal(McpApp.validateMcpAppModelContextParams({ structuredContent: 'bad' }).valid, false);
  assert.equal(McpApp.validateMcpAppModelContextParams({ content: [{ type: 'text', text: 'ok' }] }).valid, true);
  assert.equal(McpApp.validateMcpAppModelContextParams({ structuredContent: { ok: true } }).valid, true);
  assert.equal(McpApp.validateMcpAppModelContextParams({}).valid, true);
});
