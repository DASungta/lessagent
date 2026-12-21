import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compile, markdownLinksUrl, mcpAppUrl } from './load-core.mjs';

const McpApp = await import(mcpAppUrl);
const MarkdownLinks = await import(markdownLinksUrl);

function extractRelayScript(html) {
  const start = html.indexOf('<script>');
  const end = html.lastIndexOf('</script>');
  assert.ok(start >= 0 && end > start, 'relay HTML must contain inline <script>');
  return html.slice(start + '<script>'.length, end);
}

function createRelayHarness(src, allow, secret, onHostPost) {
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
        if (typeof onHostPost === 'function') {
          onHostPost(raw);
        }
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
  const dispatchWindowPagehide = (event) => {
    for (const fn of (windowListeners.get('pagehide') || [])) fn(event);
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
    dispatchWindowPagehide,
    dispatchFrameLoad,
    createMockPort
  };
}

/**
 * Extracts `handleBridgeMessage` from McpAppView.ets and runs it directly against production
 * McpApp + MarkdownLinks helpers so native FIFO gating and ui/open-link routing are verified
 * end-to-end against real component code.
 */
async function createNativeBridgeHarness(options = {}) {
  const source = await readFile(new URL('../entry/src/main/ets/components/McpAppView.ets', import.meta.url), 'utf8');
  const start = source.indexOf('private async handleBridgeMessage(raw: string, boundGeneration: number): Promise<void>');
  const end = source.indexOf('private async deliverToolResultOnce(', start);
  assert.ok(start > 0 && end > start, 'expected handleBridgeMessage in McpAppView.ets');

  const methodSrc = source.slice(start, end);
  const bodyStart = methodSrc.indexOf('{');
  const bodyEnd = methodSrc.lastIndexOf('}');
  const jsBody = compile(
    'async function __run(raw: string, boundGeneration: number) {' +
    methodSrc.slice(bodyStart + 1, bodyEnd) +
    '\n}'
  );
  const compiledStart = jsBody.indexOf('{');
  const compiledEnd = jsBody.lastIndexOf('}');
  const compiledBody = jsBody.slice(compiledStart + 1, compiledEnd);

  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const handleBridgeMessage = new AsyncFunction(
    'raw',
    'boundGeneration',
    'parseMcpAppRelayEnvelope',
    'verifyMcpAppDocumentProof',
    'optionalRecord',
    'clampMcpAppInlineHeight',
    'mcpAppJsonRpcResultObject',
    'mcpAppJsonRpcErrorObject',
    'MCP_APP_PROTOCOL_VERSION',
    'MCP_APP_MAX_PENDING_REQUESTS',
    'parseThreadLinkHref',
    'resolveMcpAppOpenLinkTarget',
    'isLoopbackPreviewUrl',
    'mcpAppPinMatches',
    'validateMcpAppMessageText',
    'approvalTextParts',
    'formatToolArgs',
    'normalizeMcpAppToolResult',
    'validateMcpAppModelContextParams',
    'safeMcpErrorMessage',
    compiledBody
  );

  const postedToPage = [];
  const statuses = [];
  const openedThreads = [];
  const openedLocalPreviews = [];
  const openedExternalLinks = [];
  const confirmCalls = [];
  let graceTimerStarted = 0;
  let clearedTimers = 0;
  let clearedHistory = 0;

  const ctx = {
    alive: true,
    relaySecret: options.relaySecret ?? 'relay-secret-abcdef0123456789',
    relayHtmlBase64: 'PGh0bWw+',
    expectedProof: options.expectedProof ?? 'expected-proof-secret-9999',
    generation: options.generation ?? 1,
    environmentId: options.environmentId ?? 'env-a',
    threadId: options.threadId ?? 'thr-current',
    enablePreviewTunnel: options.enablePreviewTunnel ?? true,
    fullscreen: false,
    awaitingUser: false,
    loading: true,
    error: '',
    bridgeMissing: false,
    navigatedAway: false,
    linked: false,
    initializedGen: -1,
    deliveredToolInputGen: -1,
    deliveredToolResultGen: -1,
    deliveredToolResultRevision: '',
    fetchingToolResult: false,
    allowInitialHostDocument: true,
    hostDocumentDispatched: true,
    hostDocumentLoaded: false,
    controllerAttached: true,
    pendingRequests: 0,
    frameHeight: 340,
    webKey: 'mcp-app-item1-1-in',
    entry: {
      id: 'item1',
      itemId: 'item1',
      runId: 'run1',
      revision: 'rev1',
      app: {
        attachmentId: 'att1',
        server: 'demo-server',
        tool: 'viewer',
        resourceUri: 'ui://demo/viewer',
        title: 'Demo Viewer'
      }
    },
    connection: options.connection,
    isValidRequestId(id) {
      return typeof id === 'string' || (typeof id === 'number' && Number.isFinite(id));
    },
    currentPin() {
      return {
        environmentId: this.environmentId,
        threadId: this.threadId,
        itemId: this.entry.itemId,
        generation: this.generation
      };
    },
    clearTimers() {
      clearedTimers += 1;
    },
    startFrameLoadedGraceTimer() {
      graceTimerStarted += 1;
    },
    clearHostHistory() {
      clearedHistory += 1;
    },
    invalidateHost() {
      this.clearTimers();
      this.relaySecret = '';
      this.relayHtmlBase64 = '';
      this.expectedProof = '';
      this.generation += 1;
      this.controllerAttached = false;
      this.linked = false;
      this.initializedGen = -1;
      this.deliveredToolInputGen = -1;
      this.deliveredToolResultGen = -1;
      this.deliveredToolResultRevision = '';
      this.fetchingToolResult = false;
      this.allowInitialHostDocument = false;
      this.hostDocumentDispatched = false;
      this.hostDocumentLoaded = false;
      this.pendingRequests = 0;
      this.webKey = '';
    },
    postToPage(payload, expectedGen) {
      if (!this.alive || !this.controllerAttached || !this.linked || expectedGen !== this.generation) return;
      postedToPage.push(payload);
    },
    hostContext() {
      return { theme: 'dark', displayMode: 'inline' };
    },
    requestFullscreen() {},
    deliverToolResultOnce() {},
    onStatus(msg) {
      statuses.push(msg);
    },
    onOpenThread: options.omitOpenThread ? undefined : (envId, thrId, decodedThrId) => {
      openedThreads.push({ environmentId: envId, threadId: thrId, decodedThreadId: decodedThrId });
    },
    onOpenLocalPreview: options.omitOpenLocalPreview ? undefined : (url) => {
      openedLocalPreviews.push(url);
    },
    onOpenExternalLink(url) {
      openedExternalLinks.push(url);
    },
    async confirmAction(title, subtitle, body, confirmLabel) {
      confirmCalls.push({ title, subtitle, body, confirmLabel });
      if (typeof options.confirmAction === 'function') {
        return options.confirmAction({ title, subtitle, body, confirmLabel }, this);
      }
      return options.confirmApproved !== false;
    }
  };

  const optionalRecord = (v) =>
    v !== undefined && v !== null && typeof v === 'object' && !Array.isArray(v) ? v : undefined;

  const deliver = (raw, boundGen = options.generation ?? 1) =>
    handleBridgeMessage.call(
      ctx,
      raw,
      boundGen,
      McpApp.parseMcpAppRelayEnvelope,
      McpApp.verifyMcpAppDocumentProof,
      optionalRecord,
      McpApp.clampMcpAppInlineHeight,
      McpApp.mcpAppJsonRpcResultObject,
      McpApp.mcpAppJsonRpcErrorObject,
      McpApp.MCP_APP_PROTOCOL_VERSION,
      McpApp.MCP_APP_MAX_PENDING_REQUESTS,
      MarkdownLinks.parseThreadLinkHref,
      McpApp.resolveMcpAppOpenLinkTarget,
      McpApp.isLoopbackPreviewUrl,
      McpApp.mcpAppPinMatches,
      McpApp.validateMcpAppMessageText,
      () => ({ hiddenLength: 0, parts: [], tail: [] }),
      (args) => JSON.stringify(args),
      McpApp.normalizeMcpAppToolResult,
      McpApp.validateMcpAppModelContextParams,
      (_err, fallback) => fallback
    );

  return {
    ctx,
    deliver,
    postedToPage,
    statuses,
    openedThreads,
    openedLocalPreviews,
    openedExternalLinks,
    confirmCalls,
    get graceTimerStarted() {
      return graceTimerStarted;
    },
    get clearedTimers() {
      return clearedTimers;
    },
    get clearedHistory() {
      return clearedHistory;
    }
  };
}

test('constantTimeEqual, verifyMcpAppDocumentProof, and mcpAppAssetResource enforce proof contracts', () => {
  assert.equal(McpApp.constantTimeEqual('proof-abc-123', 'proof-abc-123'), true);
  assert.equal(McpApp.constantTimeEqual('proof-abc-123', 'proof-abc-124'), false);
  assert.equal(McpApp.constantTimeEqual('short', 'longer'), false);
  assert.equal(McpApp.constantTimeEqual('', ''), false);

  assert.equal(McpApp.verifyMcpAppDocumentProof('tok-xyz', 'tok-xyz'), true);
  assert.equal(McpApp.verifyMcpAppDocumentProof('tok-xyz', 'tok-xyZ'), false);
  assert.equal(McpApp.verifyMcpAppDocumentProof('', 'tok-xyz'), false);
  assert.equal(McpApp.verifyMcpAppDocumentProof('tok-xyz', ''), false);
  assert.equal(McpApp.verifyMcpAppDocumentProof('   ', '   '), false);
  assert.equal(McpApp.verifyMcpAppDocumentProof(undefined, 'tok-xyz'), false);
  assert.equal(McpApp.verifyMcpAppDocumentProof('tok-xyz', undefined), false);

  const app = {
    attachmentId: 'att-1',
    server: 'demo',
    tool: 'show',
    resourceUri: 'ui://demo/show',
    title: 'Demo'
  };
  const withoutDocId = McpApp.mcpAppAssetResource(app);
  assert.equal('mcpAppDocumentId' in withoutDocId, false);
  const blankDocId = McpApp.mcpAppAssetResource(app, '   ');
  assert.equal('mcpAppDocumentId' in blankDocId, false);
  const withDocId = McpApp.mcpAppAssetResource(app, '550e8400-e29b-41d4-a716-446655440000');
  assert.equal(withDocId.mcpAppDocumentId, '550e8400-e29b-41d4-a716-446655440000');
  assert.equal(withDocId.renderIntent, 'mcp-app');
});

test('Relay HTML never embeds expectedProof, includes referrerpolicy="no-referrer", and reads receivedProof only on linked', () => {
  const secret = 'relay-secret-0123456789abcdef';
  const expectedProof = 'TOP_SECRET_DOCUMENT_PROOF_DO_NOT_LEAK_8821';
  assert.equal(McpApp.mcpAppRelayDocument.length, 3);
  const html = McpApp.mcpAppRelayDocument('https://host.test/api/assets/t/app.html', 'clipboard-write', secret);

  assert.ok(html.includes('referrerpolicy="no-referrer"'));
  assert.ok(html.includes('<iframe id="app" sandbox="allow-scripts allow-forms" referrerpolicy="no-referrer" allow="clipboard-write"></iframe>'));
  assert.equal(html.includes(expectedProof), false);
  assert.equal(html.includes('expectedProof'), false);

  // parseMcpAppRelayEnvelope reads receivedProof ONLY when control === 'linked'
  const linked = McpApp.parseMcpAppRelayEnvelope(
    JSON.stringify({ secret, active: false, control: 'linked', linked: true, receivedProof: expectedProof }),
    secret, 1, 1
  );
  assert.equal(linked?.receivedProof, expectedProof);

  const frameLoaded = McpApp.parseMcpAppRelayEnvelope(
    JSON.stringify({ secret, active: false, control: 'frame_loaded', linked: true, receivedProof: expectedProof }),
    secret, 1, 1
  );
  assert.equal(frameLoaded?.receivedProof, undefined);

  const nonStringProof = McpApp.parseMcpAppRelayEnvelope(
    JSON.stringify({ secret, active: false, control: 'linked', linked: true, receivedProof: 12345 }),
    secret, 1, 1
  );
  assert.equal(nonStringProof?.receivedProof, undefined);

  const closedDup = McpApp.parseMcpAppRelayEnvelope(
    JSON.stringify({ secret, active: false, control: 'closed', linked: false, reason: 'duplicate_handshake' }),
    secret, 1, 1
  );
  assert.deepEqual(closedDup, {
    kind: 'control',
    control: 'closed',
    linked: false,
    reason: 'duplicate_handshake',
    active: false
  });
});

test('FIFO single-direction native gate: valid proof + immediate ui/initialize processes once with zero dropped frames', async () => {
  const secret = 'fifo-secret-1111';
  const expectedProof = 'proof-valid-9999';
  const native = await createNativeBridgeHarness({ relaySecret: secret, expectedProof, generation: 3 });

  const fifoPromises = [];
  const relay = createRelayHarness('https://host.test/app.html', '', secret, (raw) => {
    fifoPromises.push(native.deliver(raw, 3));
  });
  const port = relay.createMockPort();

  // First frame hands over single MessagePort + valid proof, immediately followed by ui/initialize
  relay.dispatchWindowMessage({
    source: relay.frameContentWindow,
    data: { t3: McpApp.MCP_APP_DOCUMENT_MESSAGE, proof: expectedProof },
    ports: [port]
  });
  relay.dispatchWindowMessage({
    source: relay.frameContentWindow,
    data: { jsonrpc: '2.0', id: 'init-1', method: 'ui/initialize', params: {} }
  });

  // Alive probe queued immediately on the synchronously bound port (zero async frame drop!)
  assert.deepEqual(port.sentToApp, [{ alive: 0 }]);
  port.deliverFromApp({ alive: 0 });

  await Promise.all(fifoPromises);

  assert.equal(native.ctx.linked, true);
  assert.equal(native.ctx.bridgeMissing, false);
  assert.equal(native.ctx.expectedProof, '');
  assert.equal(native.postedToPage.length, 1);
  assert.equal(native.postedToPage[0].id, 'init-1');
  assert.equal(native.postedToPage[0].result.protocolVersion, McpApp.MCP_APP_PROTOCOL_VERSION);
});

test('FIFO native gate fails closed with zero business RPCs on missing proof, wrong proof, duplicate linked, or frame_loaded unlock attempt', async () => {
  const secret = 'fifo-secret-2222';
  const expectedProof = 'proof-real-abcd';

  // Case 1: Missing proof
  {
    const native = await createNativeBridgeHarness({ relaySecret: secret, expectedProof, generation: 2 });
    const fifo = [];
    const relay = createRelayHarness('https://host.test/app.html', '', secret, (raw) => {
      fifo.push(native.deliver(raw, 2));
    });
    const port = relay.createMockPort();
    relay.dispatchWindowMessage({
      source: relay.frameContentWindow,
      data: { t3: McpApp.MCP_APP_DOCUMENT_MESSAGE },
      ports: [port]
    });
    relay.dispatchWindowMessage({
      source: relay.frameContentWindow,
      data: { jsonrpc: '2.0', id: 1, method: 'ui/initialize', params: {} }
    });
    port.deliverFromApp({ alive: 0 });
    await Promise.all(fifo);

    assert.equal(native.ctx.linked, false);
    assert.equal(native.ctx.bridgeMissing, true);
    assert.ok(native.ctx.generation > 2);
    assert.equal(native.ctx.relaySecret, '');
    assert.equal(native.ctx.expectedProof, '');
    assert.equal(native.postedToPage.length, 0);
  }

  // Case 2: Wrong proof
  {
    const native = await createNativeBridgeHarness({ relaySecret: secret, expectedProof, generation: 4 });
    const fifo = [];
    const relay = createRelayHarness('https://host.test/app.html', '', secret, (raw) => {
      fifo.push(native.deliver(raw, 4));
    });
    const port = relay.createMockPort();
    relay.dispatchWindowMessage({
      source: relay.frameContentWindow,
      data: { t3: McpApp.MCP_APP_DOCUMENT_MESSAGE, proof: 'proof-forged-0000' },
      ports: [port]
    });
    relay.dispatchWindowMessage({
      source: relay.frameContentWindow,
      data: { jsonrpc: '2.0', id: 2, method: 'ping' }
    });
    port.deliverFromApp({ alive: 0 });
    await Promise.all(fifo);

    assert.equal(native.ctx.linked, false);
    assert.equal(native.ctx.bridgeMissing, true);
    assert.ok(native.ctx.generation > 4);
    assert.equal(native.postedToPage.length, 0);
  }

  // Case 3: Duplicate linked handshake after initial valid link tears down bridge immediately
  {
    const native = await createNativeBridgeHarness({ relaySecret: secret, expectedProof, generation: 5 });
    await native.deliver(
      JSON.stringify({ secret, active: false, control: 'linked', linked: true, receivedProof: expectedProof }),
      5
    );
    assert.equal(native.ctx.linked, true);

    await native.deliver(
      JSON.stringify({ secret, active: false, control: 'linked', linked: true, receivedProof: expectedProof }),
      5
    );
    assert.equal(native.ctx.linked, false);
    assert.equal(native.ctx.bridgeMissing, true);
    assert.ok(native.ctx.generation > 5);

    await native.deliver(
      JSON.stringify({ secret, active: false, message: { jsonrpc: '2.0', id: 3, method: 'ping' } }),
      5
    );
    assert.equal(native.postedToPage.length, 0);
  }

  // Case 4: frame_loaded MUST NEVER set linked = true (even if linked: true is claimed) and starts grace timer
  {
    const native = await createNativeBridgeHarness({ relaySecret: secret, expectedProof, generation: 6 });
    await native.deliver(
      JSON.stringify({ secret, active: false, control: 'frame_loaded', linked: true }),
      6
    );
    assert.equal(native.ctx.linked, false);
    assert.equal(native.graceTimerStarted, 1);

    await native.deliver(
      JSON.stringify({ secret, active: false, message: { jsonrpc: '2.0', id: 4, method: 'ping' } }),
      6
    );
    assert.equal(native.postedToPage.length, 0);
  }
});

test('B1 integration: full real Relay script -> ArkTS McpAppView destroys bridge on duplicate handshake or secondary port transfer', async () => {
  const secret = 'b1-dup-handshake-secret';
  const expectedProof = 'b1-valid-proof-1234';

  // Case 1: Full Relay -> McpAppView double document handshake with second MessagePort
  {
    const initialGen = 10;
    const native = await createNativeBridgeHarness({
      relaySecret: secret,
      expectedProof,
      generation: initialGen
    });
    const delivered = [];
    const relay = createRelayHarness('https://host.test/app.html', '', secret, (raw) => {
      delivered.push(native.deliver(raw, initialGen));
    });
    const port1 = relay.createMockPort();
    const port2 = relay.createMockPort();

    // First valid handshake links the bridge
    relay.dispatchWindowMessage({
      source: relay.frameContentWindow,
      data: { t3: McpApp.MCP_APP_DOCUMENT_MESSAGE, proof: expectedProof },
      ports: [port1]
    });
    assert.equal(native.ctx.linked, true);
    assert.equal(native.ctx.generation, initialGen);
    assert.equal(port1.closed, false);

    // Queue an unconfirmed RPC in Relay before the duplicate handshake to verify queue wipe
    const savedPort1OnMessage = port1.onmessage;
    relay.dispatchWindowMessage({
      source: relay.frameContentWindow,
      data: { jsonrpc: '2.0', id: 'pending-before-dup', method: 'ping' }
    });
    assert.deepEqual(port1.sentToApp, [{ alive: 0 }]);

    // Second document handshake through the REAL Relay script
    relay.dispatchWindowMessage({
      source: relay.frameContentWindow,
      data: { t3: McpApp.MCP_APP_DOCUMENT_MESSAGE, proof: expectedProof },
      ports: [port2]
    });

    // Synchronous teardown in Relay AND synchronous invalidation in McpAppView before any await
    assert.equal(port1.closed, true);
    assert.equal(port1.closeCalls, 1);
    assert.equal(port1.onmessage, null);
    assert.equal(port2.closed, true);
    assert.equal(port2.closeCalls, 1);
    assert.equal(native.ctx.linked, false);
    assert.ok(native.ctx.generation > initialGen);
    assert.equal(native.ctx.relaySecret, '');
    assert.equal(native.ctx.webKey, '');
    assert.ok(native.ctx.error.length > 0);

    // Verify Relay emitted explicit closed/duplicate_handshake control frame
    assert.equal(relay.hostPosts.length, 2);
    const closeEnv = McpApp.parseMcpAppRelayEnvelope(relay.hostPosts[1], secret, initialGen, initialGen);
    assert.deepEqual(closeEnv, {
      kind: 'control',
      control: 'closed',
      linked: false,
      reason: 'duplicate_handshake',
      active: false
    });

    // Replaying alive probe on saved port1 handler must NOT forward queued message
    savedPort1OnMessage({ data: { alive: 0 } });

    // Subsequent ui/initialize sent via Relay must NOT get queued or responded to
    relay.dispatchWindowMessage({
      source: relay.frameContentWindow,
      data: { jsonrpc: '2.0', id: 'init-after-dup', method: 'ui/initialize', params: {} }
    });
    relay.window.__t3McpAppReceive({ jsonrpc: '2.0', id: 'should-not-deliver', result: {} });
    await Promise.all(delivered);

    assert.equal(relay.hostPosts.length, 2);
    assert.equal(port1.sentToApp.length, 1);
    assert.equal(port2.sentToApp.length, 0);
    assert.equal(native.postedToPage.length, 0);
  }

  // Case 2: Second document handshake without ports (t3 === docMsg only) still destroys bridge
  {
    const initialGen = 20;
    const native = await createNativeBridgeHarness({
      relaySecret: secret,
      expectedProof,
      generation: initialGen
    });
    const delivered = [];
    const relay = createRelayHarness('https://host.test/app.html', '', secret, (raw) => {
      delivered.push(native.deliver(raw, initialGen));
    });
    const port1 = relay.createMockPort();

    relay.dispatchWindowMessage({
      source: relay.frameContentWindow,
      data: { t3: McpApp.MCP_APP_DOCUMENT_MESSAGE, proof: expectedProof },
      ports: [port1]
    });
    assert.equal(native.ctx.linked, true);

    relay.dispatchWindowMessage({
      source: relay.frameContentWindow,
      data: { t3: McpApp.MCP_APP_DOCUMENT_MESSAGE, proof: expectedProof },
      ports: []
    });
    relay.dispatchWindowMessage({
      source: relay.frameContentWindow,
      data: { jsonrpc: '2.0', id: 'init-after-dup-noport', method: 'ui/initialize', params: {} }
    });
    await Promise.all(delivered);

    assert.equal(port1.closed, true);
    assert.equal(port1.closeCalls, 1);
    assert.equal(native.ctx.linked, false);
    assert.ok(native.ctx.generation > initialGen);
    assert.ok(native.ctx.error.length > 0);
    assert.equal(native.postedToPage.length, 0);
  }

  // Case 3: Secondary port transfer with non-handshake payload destroys bridge and closes all ports
  {
    const initialGen = 30;
    const native = await createNativeBridgeHarness({
      relaySecret: secret,
      expectedProof,
      generation: initialGen
    });
    const delivered = [];
    const relay = createRelayHarness('https://host.test/app.html', '', secret, (raw) => {
      delivered.push(native.deliver(raw, initialGen));
    });
    const port1 = relay.createMockPort();
    const port2 = relay.createMockPort();
    const port3 = relay.createMockPort();

    relay.dispatchWindowMessage({
      source: relay.frameContentWindow,
      data: { t3: McpApp.MCP_APP_DOCUMENT_MESSAGE, proof: expectedProof },
      ports: [port1]
    });
    assert.equal(native.ctx.linked, true);

    relay.dispatchWindowMessage({
      source: relay.frameContentWindow,
      data: { jsonrpc: '2.0', id: 'smuggled-ports', method: 'ping' },
      ports: [port2, port3]
    });
    relay.dispatchWindowMessage({
      source: relay.frameContentWindow,
      data: { jsonrpc: '2.0', id: 'init-after-ports', method: 'ui/initialize', params: {} }
    });
    await Promise.all(delivered);

    assert.equal(port1.closed, true);
    assert.equal(port2.closed, true);
    assert.equal(port3.closed, true);
    assert.equal(native.ctx.linked, false);
    assert.ok(native.ctx.generation > initialGen);
    assert.ok(native.ctx.error.length > 0);
    assert.equal(native.postedToPage.length, 0);
  }
});

test('Relay closes all ports on multi-port handshake and tears down on {closed:true}, trusted pagehide, and second load', async () => {
  const secret = 'relay-lifecycle-secret';

  // Multi-port handshake (ports.length !== 1) closes EVERY port and emits unlinked
  {
    const relay = createRelayHarness('https://host.test/app.html', '', secret);
    const portA = relay.createMockPort();
    const portB = relay.createMockPort();
    relay.dispatchWindowMessage({
      source: relay.frameContentWindow,
      data: { t3: McpApp.MCP_APP_DOCUMENT_MESSAGE, proof: 'p1' },
      ports: [portA, portB]
    });
    assert.equal(portA.closeCalls, 1);
    assert.equal(portB.closeCalls, 1);
    assert.equal(relay.hostPosts.length, 1);
    assert.equal(McpApp.parseMcpAppRelayEnvelope(relay.hostPosts[0], secret, 1, 1)?.control, 'unlinked');
  }

  // Inner document { closed: true } closes port, kills pending probes, and emits navigated
  {
    const native = await createNativeBridgeHarness({ relaySecret: secret, expectedProof: 'p2', generation: 7 });
    const relay = createRelayHarness('https://host.test/app.html', '', secret, (raw) => {
      void native.deliver(raw, 7);
    });
    const port = relay.createMockPort();
    relay.dispatchWindowMessage({
      source: relay.frameContentWindow,
      data: { t3: McpApp.MCP_APP_DOCUMENT_MESSAGE, proof: 'p2' },
      ports: [port]
    });
    const savedOnMessage = port.onmessage;
    relay.dispatchWindowMessage({
      source: relay.frameContentWindow,
      data: { jsonrpc: '2.0', id: 1, method: 'ping' }
    });
    savedOnMessage({ data: { closed: true } });
    // Stale alive echo after closed:true must NOT forward
    savedOnMessage({ data: { alive: 0 } });
    relay.window.__t3McpAppReceive({ jsonrpc: '2.0', id: 1, result: {} });

    assert.equal(port.closeCalls, 1);
    assert.equal(port.onmessage, null);
    assert.equal(native.ctx.linked, false);
    assert.equal(native.ctx.navigatedAway, true);
    assert.equal(native.postedToPage.length, 0);
    assert.equal(relay.hostPosts.length, 2);
    assert.equal(McpApp.parseMcpAppRelayEnvelope(relay.hostPosts[1], secret, 7, 7)?.control, 'navigated');
  }

  // Untrusted pagehide is ignored; trusted pagehide emits unlinked before port or navigated after port
  {
    const rUnlinked = createRelayHarness('https://host.test/app.html', '', secret);
    rUnlinked.dispatchWindowPagehide({ isTrusted: false });
    assert.equal(rUnlinked.hostPosts.length, 0);
    rUnlinked.dispatchWindowPagehide({ isTrusted: true });
    assert.equal(rUnlinked.hostPosts.length, 1);
    assert.equal(McpApp.parseMcpAppRelayEnvelope(rUnlinked.hostPosts[0], secret, 1, 1)?.control, 'unlinked');

    const rLinked = createRelayHarness('https://host.test/app.html', '', secret);
    const port = rLinked.createMockPort();
    rLinked.dispatchWindowMessage({
      source: rLinked.frameContentWindow,
      data: { t3: McpApp.MCP_APP_DOCUMENT_MESSAGE, proof: 'p3' },
      ports: [port]
    });
    rLinked.dispatchWindowPagehide({ isTrusted: false });
    assert.equal(port.closeCalls, 0);
    rLinked.dispatchWindowPagehide({ isTrusted: true });
    assert.equal(port.closeCalls, 1);
    assert.equal(McpApp.parseMcpAppRelayEnvelope(rLinked.hostPosts[1], secret, 1, 1)?.control, 'navigated');
  }

  // Second frame load before port emits unlinked; second frame load after port closes port and emits navigated
  {
    const rNoPort = createRelayHarness('https://host.test/app.html', '', secret);
    rNoPort.dispatchFrameLoad();
    rNoPort.dispatchFrameLoad();
    assert.equal(McpApp.parseMcpAppRelayEnvelope(rNoPort.hostPosts[0], secret, 1, 1)?.control, 'frame_loaded');
    assert.equal(McpApp.parseMcpAppRelayEnvelope(rNoPort.hostPosts[1], secret, 1, 1)?.control, 'unlinked');

    const rWithPort = createRelayHarness('https://host.test/app.html', '', secret);
    const port = rWithPort.createMockPort();
    rWithPort.dispatchWindowMessage({
      source: rWithPort.frameContentWindow,
      data: { t3: McpApp.MCP_APP_DOCUMENT_MESSAGE, proof: 'p4' },
      ports: [port]
    });
    rWithPort.dispatchFrameLoad();
    rWithPort.dispatchFrameLoad();
    assert.equal(port.closeCalls, 1);
    assert.equal(McpApp.parseMcpAppRelayEnvelope(rWithPort.hostPosts[2], secret, 1, 1)?.control, 'navigated');
  }
});

test('Old server without documentProof enters non-interactive bridgeMissing state without loading Relay', async () => {
  const source = await readFile(new URL('../entry/src/main/ets/components/McpAppView.ets', import.meta.url), 'utf8');
  assert.ok(source.includes('util.generateRandomUUID(true)'));
  assert.ok(source.includes('conn.mcpAppAssetDocument(this.entry.app, documentId)'));
  assert.ok(source.includes('private expectedProof: string = \'\';'));
  assert.equal(source.includes('@State expectedProof'), false);
  assert.equal(source.includes('currentDocumentId'), false);

  // Execute loadApp() body directly with a mock old server returning missing documentProof
  const start = source.indexOf('private async loadApp(): Promise<void>');
  const end = source.indexOf('private dispatchHostDocument(', start);
  assert.ok(start > 0 && end > start);
  const methodSrc = source.slice(start, end);
  const bodyStart = methodSrc.indexOf('{');
  const bodyEnd = methodSrc.lastIndexOf('}');
  const compiledLoad = compile(
    'async function __load() {' + methodSrc.slice(bodyStart + 1, bodyEnd) + '\n}'
  );
  const jsBody = compiledLoad.slice(compiledLoad.indexOf('{') + 1, compiledLoad.lastIndexOf('}'));

  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const loadAppFn = new AsyncFunction(
    'util',
    'validateMcpAppLinkUrl',
    'generateRelaySecret',
    'mcpAppAllowAttribute',
    'HOST_ALLOWED_MCP_PERMISSIONS',
    'mcpAppRelayDocument',
    'encodeRelayHtmlBase64',
    'webview',
    'McpAppBridgeProxy',
    'safeMcpErrorMessage',
    jsBody
  );

  let relayBuildCalled = false;
  let capturedDocumentId = '';
  const ctx = {
    presentedFullscreen: false,
    fullscreen: false,
    alive: true,
    generation: 0,
    loading: true,
    error: '',
    bridgeMissing: false,
    navigatedAway: false,
    toolDefinition: undefined,
    expectedProof: '',
    relaySecret: '',
    relayHtmlBase64: '',
    webKey: '',
    entry: {
      id: 'item1',
      itemId: 'item1',
      app: { attachmentId: 'att1', server: 'old-srv', tool: 'view', resourceUri: 'ui://old/view', title: 'Old' }
    },
    connection: {
      ready: true,
      async mcpAppAssetDocument(_app, docId) {
        capturedDocumentId = docId;
        return { url: 'https://old-server.test/api/assets/tok/app.html', documentProof: undefined };
      },
      async mcpAppToolInfo() {
        return { callable: true, readOnly: true, title: 'View', tool: undefined };
      }
    },
    invalidateHost() {
      this.relaySecret = '';
      this.relayHtmlBase64 = '';
      this.expectedProof = '';
      this.generation += 1;
      this.webKey = '';
    }
  };

  await loadAppFn.call(
    ctx,
    { generateRandomUUID: () => '550e8400-e29b-41d4-a716-446655440000' },
    McpApp.validateMcpAppLinkUrl,
    () => 'sec',
    McpApp.mcpAppAllowAttribute,
    McpApp.HOST_ALLOWED_MCP_PERMISSIONS,
    () => {
      relayBuildCalled = true;
      return '<html></html>';
    },
    (s) => Buffer.from(s).toString('base64'),
    { WebviewController: class {} },
    class {},
    (_e, fb) => fb
  );

  assert.equal(capturedDocumentId, '550e8400-e29b-41d4-a716-446655440000');
  assert.equal(relayBuildCalled, false);
  assert.equal(ctx.loading, false);
  assert.equal(ctx.bridgeMissing, true);
  assert.equal(ctx.webKey, '');
  assert.equal(ctx.relayHtmlBase64, '');
  assert.equal(ctx.expectedProof, '');
});

test('MarkdownLinks.parseThreadLinkHref allows long threadId up to 2048 chars and rejects > 2048', () => {
  const longId600 = 'thread_' + 'a'.repeat(593);
  assert.equal(longId600.length, 600);
  const maxId2048 = 't' + 'b'.repeat(2047);
  assert.equal(maxId2048.length, 2048);
  const tooLong2049 = 't' + 'c'.repeat(2048);
  assert.equal(tooLong2049.length, 2049);

  assert.deepEqual(MarkdownLinks.parseThreadLinkHref('t3-thread://v1/' + longId600), {
    environmentId: '',
    threadId: longId600,
    decodedThreadId: longId600
  });
  assert.deepEqual(MarkdownLinks.parseThreadLinkHref('t3-thread://v2/env-1/' + longId600), {
    environmentId: 'env-1',
    threadId: longId600,
    decodedThreadId: longId600
  });
  assert.deepEqual(MarkdownLinks.parseThreadLinkHref('https://app.t3.codes/threads/env-1/' + longId600), {
    environmentId: 'env-1',
    threadId: longId600,
    decodedThreadId: longId600
  });

  assert.equal(MarkdownLinks.parseThreadLinkHref('t3-thread://v1/' + maxId2048)?.threadId, maxId2048);
  assert.equal(MarkdownLinks.parseThreadLinkHref('t3-thread://v2/env-1/' + maxId2048)?.threadId, maxId2048);
  assert.equal(MarkdownLinks.parseThreadLinkHref('https://app.t3.codes/threads/env-1/' + maxId2048)?.threadId, maxId2048);

  assert.equal(MarkdownLinks.parseThreadLinkHref('t3-thread://v1/' + tooLong2049), undefined);
  assert.equal(MarkdownLinks.parseThreadLinkHref('t3-thread://v2/env-1/' + tooLong2049), undefined);
  assert.equal(MarkdownLinks.parseThreadLinkHref('https://app.t3.codes/threads/env-1/' + tooLong2049), undefined);
});

test('MarkdownLinks.parseThreadLinkHref aligns with upstream hosted dot segments, single-decode hosted literals, and raw-first custom schemes', async () => {
  // Single parser source of truth: McpApp.ts must not duplicate parseFallbackThreadLinkHref
  const mcpAppSrc = await readFile(new URL('../entry/src/main/ets/protocol/McpApp.ts', import.meta.url), 'utf8');
  assert.equal(mcpAppSrc.includes('parseFallbackThreadLinkHref'), false);
  assert.equal(mcpAppSrc.includes('THREAD_HOSTED_PATH_RE'), false);

  // Dotted hosted thread IDs & environment IDs (upstream HOSTED_SEGMENT rule)
  assert.deepEqual(MarkdownLinks.parseThreadLinkHref('https://app.t3.codes/threads/env-1/thread.v2.abc'), {
    environmentId: 'env-1',
    threadId: 'thread.v2.abc',
    decodedThreadId: 'thread.v2.abc'
  });
  assert.deepEqual(MarkdownLinks.parseThreadLinkHref('https://app.t3.codes/threads/env.prod/task.foo'), {
    environmentId: 'env.prod',
    threadId: 'task.foo',
    decodedThreadId: 'task.foo'
  });
  assert.deepEqual(
    MarkdownLinks.parseThreadLinkHref('https://app.t3.codes/threads/env%2E1/thread%3Adelegated%2Fmcp%253A1%2E'),
    {
      environmentId: 'env.1',
      threadId: 'thread:delegated/mcp%3A1.',
      decodedThreadId: 'thread:delegated/mcp%3A1.'
    }
  );
  // Hosted link encoding a literal `%` (`%253A`) decodes once to `%3A` and never double-decodes
  const hostedLiteral = MarkdownLinks.parseThreadLinkHref('https://app.t3.codes/threads/env-1/task%253A1');
  assert.deepEqual(hostedLiteral, {
    environmentId: 'env-1',
    threadId: 'task%3A1',
    decodedThreadId: 'task%3A1'
  });
  assert.deepEqual(MarkdownLinks.threadLinkCandidates(hostedLiteral), ['task%3A1']);

  // Hosted dot edge rejections & invalid percent escape rejections
  assert.equal(MarkdownLinks.parseThreadLinkHref('https://app.t3.codes/threads/env-1/task.'), undefined);
  assert.equal(MarkdownLinks.parseThreadLinkHref('https://app.t3.codes/threads/.env/task'), undefined);
  assert.equal(MarkdownLinks.parseThreadLinkHref('https://app.t3.codes/threads/env-1/.task'), undefined);
  assert.equal(MarkdownLinks.parseThreadLinkHref('https://app.t3.codes/threads/env-1/task%ZZ'), undefined);
  assert.equal(MarkdownLinks.parseThreadLinkHref('https://app.t3.codes/threads/env-1/thread.v2.abc?prompt=go'), undefined);
  assert.equal(MarkdownLinks.parseThreadLinkHref('https://app.t3.codes/threads/env-1/thread.v2.abc/extra'), undefined);

  // Custom-scheme links preserve raw undecoded ID first (protecting literal `%` IDs)
  const customPctEscaped = MarkdownLinks.parseThreadLinkHref('t3-thread://v1/100%25done');
  assert.deepEqual(customPctEscaped, {
    environmentId: '',
    threadId: '100%25done',
    decodedThreadId: '100%done'
  });
  assert.deepEqual(MarkdownLinks.threadLinkCandidates(customPctEscaped), ['100%25done', '100%done']);

  const customPctLiteral = MarkdownLinks.parseThreadLinkHref('t3-thread://v1/100%done');
  assert.deepEqual(customPctLiteral, {
    environmentId: '',
    threadId: '100%done',
    decodedThreadId: '100%done'
  });
  assert.deepEqual(MarkdownLinks.threadLinkCandidates(customPctLiteral), ['100%done']);

  const customV2Pct = MarkdownLinks.parseThreadLinkHref('t3-thread://v2/env-a/thread:a/b%3A1');
  assert.deepEqual(customV2Pct, {
    environmentId: 'env-a',
    threadId: 'thread:a/b%3A1',
    decodedThreadId: 'thread:a/b:1'
  });
  assert.deepEqual(MarkdownLinks.threadLinkCandidates(customV2Pct), ['thread:a/b%3A1', 'thread:a/b:1']);
});

test('isLoopbackPreviewUrl and resolveMcpAppOpenLinkTarget route thread, loopback preview, blocked, and external URLs', () => {
  // Loopback recognition & wildcard normalization (matches upstream loopbackUrlForDevice)
  assert.equal(McpApp.isLoopbackPreviewUrl('http://localhost:5173/app?x=1'), true);
  assert.equal(McpApp.isLoopbackPreviewUrl('https://localhost:8443/'), true);
  assert.equal(McpApp.isLoopbackPreviewUrl('http://127.0.0.1:3000/'), true);
  assert.equal(McpApp.isLoopbackPreviewUrl('http://[::1]:3000/'), true);
  assert.equal(McpApp.isLoopbackPreviewUrl('http://0.0.0.0:3000/'), true);
  assert.equal(McpApp.isLoopbackPreviewUrl('http://[::]:3000/'), true);
  assert.equal(McpApp.isLoopbackPreviewUrl('http://[::]/'), true);

  assert.equal(McpApp.isLoopbackPreviewUrl('https://example.com/'), false);
  assert.equal(McpApp.isLoopbackPreviewUrl('http://192.168.1.5:3000/'), false);
  assert.equal(McpApp.isLoopbackPreviewUrl('http://localhost.evil.com:3000/'), false);
  assert.equal(McpApp.isLoopbackPreviewUrl('http://localhost@evil.com/'), false);
  assert.equal(McpApp.isLoopbackPreviewUrl('file:///tmp/a.html'), false);
  assert.equal(McpApp.isLoopbackPreviewUrl('ws://localhost:3000/'), false);
  assert.equal(McpApp.isLoopbackPreviewUrl(''), false);

  const resolve = (url, envId, tunnel) =>
    McpApp.resolveMcpAppOpenLinkTarget(url, envId, tunnel, MarkdownLinks.parseThreadLinkHref(url));

  // Same-environment thread links (v1, v2, hosted dotted, long threadId > 512, and raw-first literal `%`)
  const longThreadId = 'thread:delegated:' + 'x'.repeat(600);
  const v2LongUnescaped = 't3-thread://v2/env-a/' + longThreadId;
  assert.deepEqual(resolve(v2LongUnescaped, 'env-a', true), {
    kind: 'thread',
    url: v2LongUnescaped,
    environmentId: 'env-a',
    threadId: longThreadId,
    threadIdCandidates: [longThreadId]
  });

  // Custom-scheme v2 with literal `%3A` prioritizes raw undecoded ID first, decoded second
  const encodedLongThreadId = encodeURIComponent(longThreadId);
  const v2LongEncoded = 't3-thread://v2/env-a/' + encodedLongThreadId;
  assert.deepEqual(resolve(v2LongEncoded, 'env-a', true), {
    kind: 'thread',
    url: v2LongEncoded,
    environmentId: 'env-a',
    threadId: encodedLongThreadId,
    threadIdCandidates: [encodedLongThreadId, longThreadId]
  });

  assert.deepEqual(resolve('t3-thread://v1/thr-local', 'env-a', true), {
    kind: 'thread',
    url: 't3-thread://v1/thr-local',
    environmentId: 'env-a',
    threadId: 'thr-local',
    threadIdCandidates: ['thr-local']
  });
  assert.deepEqual(resolve('t3-thread://v1/100%25done', 'env-a', true), {
    kind: 'thread',
    url: 't3-thread://v1/100%25done',
    environmentId: 'env-a',
    threadId: '100%25done',
    threadIdCandidates: ['100%25done', '100%done']
  });
  assert.deepEqual(resolve('https://app.t3.codes/threads/env-a/thread.v2.abc', 'env-a', true), {
    kind: 'thread',
    url: 'https://app.t3.codes/threads/env-a/thread.v2.abc',
    environmentId: 'env-a',
    threadId: 'thread.v2.abc',
    threadIdCandidates: ['thread.v2.abc']
  });
  assert.deepEqual(resolve('https://app.t3.codes/threads/env-a/task%253A1', 'env-a', true), {
    kind: 'thread',
    url: 'https://app.t3.codes/threads/env-a/task%253A1',
    environmentId: 'env-a',
    threadId: 'task%3A1',
    threadIdCandidates: ['task%3A1']
  });
  // Trailing-dot hosted URL is NOT parsed as a thread link (stays external)
  assert.deepEqual(resolve('https://app.t3.codes/threads/env-a/task.', 'env-a', true), {
    kind: 'external',
    url: 'https://app.t3.codes/threads/env-a/task.'
  });

  // Cross-environment thread links
  assert.deepEqual(resolve('t3-thread://v2/env-b/thr-remote', 'env-a', true), {
    kind: 'blocked',
    url: ''
  });
  assert.deepEqual(resolve('https://app.t3.codes/threads/env-b/thr-remote', 'env-a', true), {
    kind: 'external',
    url: 'https://app.t3.codes/threads/env-b/thr-remote'
  });

  // Loopback URLs with enablePreviewTunnel: true vs false
  assert.deepEqual(
    McpApp.resolveMcpAppOpenLinkTarget('http://localhost:5173/app?x=1', 'env-a', true),
    { kind: 'loopback_preview', url: 'http://localhost:5173/app?x=1' }
  );
  assert.deepEqual(
    McpApp.resolveMcpAppOpenLinkTarget('http://0.0.0.0:3000/dev', 'env-a', true),
    { kind: 'loopback_preview', url: 'http://localhost:3000/dev' }
  );
  assert.deepEqual(
    McpApp.resolveMcpAppOpenLinkTarget('http://[::]:3000/', 'env-a', true),
    { kind: 'loopback_preview', url: 'http://localhost:3000/' }
  );
  assert.equal(
    McpApp.resolveMcpAppOpenLinkTarget('http://localhost:5173/app', 'env-a', false).kind,
    'blocked'
  );
  assert.equal(
    McpApp.resolveMcpAppOpenLinkTarget('http://127.0.0.1:3000/', 'env-a', false).kind,
    'blocked'
  );
  assert.equal(
    McpApp.resolveMcpAppOpenLinkTarget('http://localhost:99999/', 'env-a', true).kind,
    'blocked'
  );

  // External & blocked schemes
  assert.deepEqual(
    McpApp.resolveMcpAppOpenLinkTarget('https://example.com/docs', 'env-a', false),
    { kind: 'external', url: 'https://example.com/docs' }
  );
  assert.deepEqual(
    McpApp.resolveMcpAppOpenLinkTarget('javascript:alert(1)', 'env-a', true),
    { kind: 'blocked', url: '' }
  );
});

test('McpAppView ui/open-link dispatches thread, loopback_preview, external, and rejects blocked links end-to-end', async () => {
  const secret = 'open-link-secret';
  const expectedProof = 'open-link-proof';
  const native = await createNativeBridgeHarness({
    relaySecret: secret,
    expectedProof,
    generation: 1,
    environmentId: 'env-a',
    enablePreviewTunnel: true
  });

  await native.deliver(
    JSON.stringify({ secret, active: false, control: 'linked', linked: true, receivedProof: expectedProof }),
    1
  );
  assert.equal(native.ctx.linked, true);

  // 1. Same-environment long thread link -> onOpenThread
  const longThreadId = 'thr_' + 'z'.repeat(600);
  await native.deliver(
    JSON.stringify({
      secret,
      active: true,
      message: {
        jsonrpc: '2.0',
        id: 'open-thread',
        method: 'ui/open-link',
        params: { url: 't3-thread://v2/env-a/' + longThreadId }
      }
    }),
    1
  );
  assert.deepEqual(native.openedThreads, [{ environmentId: 'env-a', threadId: longThreadId, decodedThreadId: longThreadId }]);
  assert.equal(native.postedToPage[0].id, 'open-thread');
  assert.deepEqual(native.postedToPage[0].result, {});

  // 2. Loopback URL with enablePreviewTunnel: true -> onOpenLocalPreview (with 0.0.0.0 -> localhost normalization)
  await native.deliver(
    JSON.stringify({
      secret,
      active: true,
      message: {
        jsonrpc: '2.0',
        id: 'open-loopback',
        method: 'ui/open-link',
        params: { url: 'http://0.0.0.0:5173/demo' }
      }
    }),
    1
  );
  assert.deepEqual(native.openedLocalPreviews, ['http://localhost:5173/demo']);
  assert.equal(native.postedToPage[1].id, 'open-loopback');
  assert.deepEqual(native.postedToPage[1].result, {});

  // 3. Loopback URL with enablePreviewTunnel: false -> rejected with JSON-RPC error, no external leak
  native.ctx.enablePreviewTunnel = false;
  await native.deliver(
    JSON.stringify({
      secret,
      active: true,
      message: {
        jsonrpc: '2.0',
        id: 'block-loopback',
        method: 'ui/open-link',
        params: { url: 'http://127.0.0.1:5173/demo' }
      }
    }),
    1
  );
  assert.equal(native.openedExternalLinks.length, 0);
  assert.equal(native.openedLocalPreviews.length, 1);
  assert.equal(native.postedToPage[2].id, 'block-loopback');
  assert.ok(native.postedToPage[2].error);

  // 4. Cross-environment t3-thread:// link -> rejected with JSON-RPC error
  await native.deliver(
    JSON.stringify({
      secret,
      active: true,
      message: {
        jsonrpc: '2.0',
        id: 'block-cross-env',
        method: 'ui/open-link',
        params: { url: 't3-thread://v2/env-other/thr-9' }
      }
    }),
    1
  );
  assert.equal(native.openedThreads.length, 1);
  assert.equal(native.openedExternalLinks.length, 0);
  assert.equal(native.postedToPage[3].id, 'block-cross-env');
  assert.ok(native.postedToPage[3].error);

  // 5. External link -> onOpenExternalLink
  await native.deliver(
    JSON.stringify({
      secret,
      active: true,
      message: {
        jsonrpc: '2.0',
        id: 'open-external',
        method: 'ui/open-link',
        params: { url: 'https://example.com/help' }
      }
    }),
    1
  );
  assert.deepEqual(native.openedExternalLinks, ['https://example.com/help']);
  assert.equal(native.postedToPage[4].id, 'open-external');
  assert.deepEqual(native.postedToPage[4].result, {});

  // 6. Hosted dotted thread ID -> onOpenThread with dotted ID intact
  await native.deliver(
    JSON.stringify({
      secret,
      active: true,
      message: {
        jsonrpc: '2.0',
        id: 'open-dotted-hosted',
        method: 'ui/open-link',
        params: { url: 'https://app.t3.codes/threads/env-a/thread.v2.abc' }
      }
    }),
    1
  );
  assert.deepEqual(native.openedThreads[1], { environmentId: 'env-a', threadId: 'thread.v2.abc', decodedThreadId: 'thread.v2.abc' });
  assert.equal(native.postedToPage[5].id, 'open-dotted-hosted');
  assert.deepEqual(native.postedToPage[5].result, {});

  // 7. Custom-scheme thread ID with literal `%` -> onOpenThread receives raw ID AND decoded fallback candidate
  await native.deliver(
    JSON.stringify({
      secret,
      active: true,
      message: {
        jsonrpc: '2.0',
        id: 'open-percent-raw',
        method: 'ui/open-link',
        params: { url: 't3-thread://v2/env-a/task%25done' }
      }
    }),
    1
  );
  assert.deepEqual(native.openedThreads[2], {
    environmentId: 'env-a',
    threadId: 'task%25done',
    decodedThreadId: 'task%done'
  });
  assert.equal(native.postedToPage[6].id, 'open-percent-raw');
  assert.deepEqual(native.postedToPage[6].result, {});

  // 8. R2-M6: Custom-scheme thread link with `%3A` passes BOTH raw and decoded candidates to onOpenThread(envId, rawId, decodedId)
  await native.deliver(
    JSON.stringify({
      secret,
      active: true,
      message: {
        jsonrpc: '2.0',
        id: 'open-encoded-colon',
        method: 'ui/open-link',
        params: { url: 't3-thread://v2/env-a/thread%3Adelegated%2Fsub%3A1' }
      }
    }),
    1
  );
  assert.deepEqual(native.openedThreads[3], {
    environmentId: 'env-a',
    threadId: 'thread%3Adelegated%2Fsub%3A1',
    decodedThreadId: 'thread:delegated/sub:1'
  });
  assert.equal(native.postedToPage[7].id, 'open-encoded-colon');
  assert.deepEqual(native.postedToPage[7].result, {});

  // 9. R2-M6: Custom-scheme v1 with `%3A` also passes both raw and decoded candidates using current environmentId
  await native.deliver(
    JSON.stringify({
      secret,
      active: true,
      message: {
        jsonrpc: '2.0',
        id: 'open-v1-encoded-colon',
        method: 'ui/open-link',
        params: { url: 't3-thread://v1/item%3A42' }
      }
    }),
    1
  );
  assert.deepEqual(native.openedThreads[4], {
    environmentId: 'env-a',
    threadId: 'item%3A42',
    decodedThreadId: 'item:42'
  });
  assert.equal(native.postedToPage[8].id, 'open-v1-encoded-colon');
  assert.deepEqual(native.postedToPage[8].result, {});

  // 10. Hosted single-decode literal `%253A` never double-decodes on either candidate
  await native.deliver(
    JSON.stringify({
      secret,
      active: true,
      message: {
        jsonrpc: '2.0',
        id: 'open-hosted-literal-pct',
        method: 'ui/open-link',
        params: { url: 'https://app.t3.codes/threads/env-a/task%253A1' }
      }
    }),
    1
  );
  assert.deepEqual(native.openedThreads[5], {
    environmentId: 'env-a',
    threadId: 'task%3A1',
    decodedThreadId: 'task%3A1'
  });
  assert.equal(native.postedToPage[9].id, 'open-hosted-literal-pct');
  assert.deepEqual(native.postedToPage[9].result, {});
});
