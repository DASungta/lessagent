import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compile, data } from './load-core.mjs';

const wireUrl = new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url).href;

const agentToolsRawSource = await readFile(
  new URL('../entry/src/main/ets/protocol/AgentTools.ts', import.meta.url),
  'utf8'
);
const agentToolsUrl = data(compile(agentToolsRawSource.replace("'./Wire'", JSON.stringify(wireUrl))));
const AgentTools = await import(agentToolsUrl);

const mcpGatewayRawSource = await readFile(
  new URL('../entry/src/main/ets/protocol/McpGateway.ts', import.meta.url),
  'utf8'
);
const mcpGatewayUrl = data(compile(mcpGatewayRawSource.replace("'./Wire'", JSON.stringify(wireUrl))));
const McpGateway = await import(mcpGatewayUrl);

const mcpToolsPanelSource = await readFile(
  new URL('../entry/src/main/ets/components/McpToolsPanel.ets', import.meta.url),
  'utf8'
);

test('MCP server name constants and validation match upstream McpServerName contract', () => {
  assert.equal(AgentTools.MCP_SERVER_NAME_MAX_CHARS, 48);
  assert.deepEqual(AgentTools.RESERVED_MCP_SERVER_NAMES, ['t3-code', 't3-code-direct']);
  assert.equal(AgentTools.MCP_SERVER_NAME_PATTERN.source, '^[a-z][a-z0-9_-]*$');

  assert.equal(AgentTools.isValidMcpServerName('github'), true);
  assert.equal(AgentTools.isValidMcpServerName('a_1-2'), true);
  assert.equal(AgentTools.isValidMcpServerName('a'.repeat(48)), true);

  assert.equal(AgentTools.isValidMcpServerName(''), false);
  assert.equal(AgentTools.isValidMcpServerName(' github'), false);
  assert.equal(AgentTools.isValidMcpServerName('GitHub'), false);
  assert.equal(AgentTools.isValidMcpServerName('1github'), false);
  assert.equal(AgentTools.isValidMcpServerName('-github'), false);
  assert.equal(AgentTools.isValidMcpServerName('my.server'), false);
  assert.equal(AgentTools.isValidMcpServerName('a'.repeat(49)), false);
  assert.equal(AgentTools.isValidMcpServerName('t3-code'), false);
  assert.equal(AgentTools.isValidMcpServerName('t3-code-direct'), false);
});

test('mcpServerVariableRecord drops redacted empty values and mcpServerTransportSummary hides secrets', () => {
  const vars = [
    { name: 'API_KEY', value: '', sensitive: true, valueRedacted: true },
    { name: 'UPDATED_SECRET', value: 'new-token', sensitive: true, valueRedacted: true },
    { name: 'EMPTY_PLAIN', value: '', sensitive: false },
    { name: 'REGION', value: 'us-east-1', sensitive: false }
  ];
  assert.deepEqual(AgentTools.mcpServerVariableRecord(vars), {
    UPDATED_SECRET: 'new-token',
    EMPTY_PLAIN: '',
    REGION: 'us-east-1'
  });

  const stdioSummary = AgentTools.mcpServerTransportSummary({
    type: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-github'],
    env: [{ name: 'GITHUB_TOKEN', value: 'ghp_supersecret', sensitive: true }]
  });
  assert.equal(stdioSummary, 'npx -y @modelcontextprotocol/server-github');
  assert.equal(stdioSummary.includes('ghp_supersecret'), false);

  const httpSummary = AgentTools.mcpServerTransportSummary({
    type: 'http',
    url: 'https://mcp.example.com/v1',
    headers: [{ name: 'Authorization', value: 'Bearer secret-token', sensitive: true }],
    oauth: {
      clientId: 'client-1',
      clientSecret: { value: 'oauth-secret', sensitive: true }
    }
  });
  assert.equal(httpSummary, 'https://mcp.example.com/v1');
  assert.equal(httpSummary.includes('secret-token'), false);
  assert.equal(httpSummary.includes('oauth-secret'), false);
});

test('suggestMcpServerName and isSuggestedMcpServerName match upstream collisions, reserved names, punctuation, and >48 char truncation', () => {
  // Basic normalization & punctuation
  assert.equal(AgentTools.suggestMcpServerName('GitHub MCP!', new Set()), 'github-mcp');
  assert.equal(AgentTools.suggestMcpServerName('123___My.Server---', []), 'my-server');
  assert.equal(AgentTools.suggestMcpServerName('12345!!!', new Set()), 'server');
  assert.equal(AgentTools.suggestMcpServerName('---', new Set()), 'server');

  // Reserved names always get suffixed and never accepted bare
  assert.equal(AgentTools.suggestMcpServerName('t3-code', new Set()), 't3-code-2');
  assert.equal(AgentTools.suggestMcpServerName('T3-Code-Direct', new Set()), 't3-code-direct-2');
  assert.equal(AgentTools.isSuggestedMcpServerName('t3-code', 't3-code'), false);
  assert.equal(AgentTools.isSuggestedMcpServerName('t3-code-direct', 't3-code-direct'), false);
  assert.equal(AgentTools.isSuggestedMcpServerName('t3-code', 't3-code-2'), true);
  assert.equal(AgentTools.isSuggestedMcpServerName('t3-code-direct', 't3-code-direct-2'), true);

  // Collision resolution with both Set and Array inputs
  assert.equal(AgentTools.suggestMcpServerName('linear', new Set(['linear'])), 'linear-2');
  assert.equal(AgentTools.suggestMcpServerName('linear', ['linear', 'linear-2', 'linear-3']), 'linear-4');
  assert.equal(AgentTools.isSuggestedMcpServerName('linear', 'linear'), true);
  assert.equal(AgentTools.isSuggestedMcpServerName('linear', 'linear-2'), true);
  assert.equal(AgentTools.isSuggestedMcpServerName('linear', 'linear-1'), false);
  assert.equal(AgentTools.isSuggestedMcpServerName('linear', 'linear-02'), false);
  assert.equal(AgentTools.isSuggestedMcpServerName('linear', 'other-2'), false);

  // >48 char truncation with single- and double-digit numeric suffixes
  const longName = 'a'.repeat(60);
  const firstLong = AgentTools.suggestMcpServerName(longName, new Set());
  assert.equal(firstLong, 'a'.repeat(48));
  assert.equal(firstLong.length, 48);
  assert.equal(AgentTools.isValidMcpServerName(firstLong), true);
  assert.equal(AgentTools.isSuggestedMcpServerName(longName, firstLong), true);

  const secondLong = AgentTools.suggestMcpServerName(longName, new Set([firstLong]));
  assert.equal(secondLong, 'a'.repeat(46) + '-2');
  assert.equal(secondLong.length, 48);
  assert.equal(AgentTools.isValidMcpServerName(secondLong), true);
  assert.equal(AgentTools.isSuggestedMcpServerName(longName, secondLong), true);

  const takenMany = new Set([firstLong]);
  for (let i = 2; i <= 9; i += 1) {
    takenMany.add('a'.repeat(46) + '-' + i);
  }
  const tenthLong = AgentTools.suggestMcpServerName(longName, takenMany);
  assert.equal(tenthLong, 'a'.repeat(45) + '-10');
  assert.equal(tenthLong.length, 48);
  assert.equal(AgentTools.isValidMcpServerName(tenthLong), true);
  assert.equal(AgentTools.isSuggestedMcpServerName(longName, tenthLong), true);
});

test('isSkillDisabled, isT3McpServer, and isAgentMcpServerOff follow upstream semantics', () => {
  // Case-insensitive skill matching
  assert.equal(AgentTools.isSkillDisabled(['CodeReview', 'deploy'], 'codereview'), true);
  assert.equal(AgentTools.isSkillDisabled(['CodeReview'], 'CODEREVIEW'), true);
  assert.equal(AgentTools.isSkillDisabled(['CodeReview'], 'review'), false);

  const envServers = {
    github: { enabled: true, transport: { type: 'http', url: 'https://mcp.github.com', headers: [] } }
  };
  const projectOverrides = {
    proj1: {
      mcpServers: {
        // Switch-only override (no transport) does NOT define a T3 server on its own
        inheritedOnly: { enabled: false },
        // Override with transport DOES define a T3 server
        projCustom: { enabled: true, transport: { type: 'stdio', command: 'mcp-custom', args: [], env: [] } }
      }
    }
  };

  assert.equal(AgentTools.isT3McpServer(envServers, projectOverrides, 'github'), true);
  assert.equal(AgentTools.isT3McpServer(envServers, projectOverrides, 'projCustom'), true);
  assert.equal(AgentTools.isT3McpServer(envServers, projectOverrides, 'inheritedOnly'), false);
  assert.equal(AgentTools.isT3McpServer(envServers, projectOverrides, 'agentNative'), false);
  assert.equal(AgentTools.isT3McpServer(envServers, projectOverrides, 'toString'), false);

  const disabledAgent = ['github', 'projCustom', 'agentNative', 'inheritedOnly'];
  // T3-managed servers are never considered off via disabledAgentMcpServers
  assert.equal(AgentTools.isAgentMcpServerOff(disabledAgent, envServers, projectOverrides, 'github'), false);
  assert.equal(AgentTools.isAgentMcpServerOff(disabledAgent, envServers, projectOverrides, 'projCustom'), false);
  // Agent-owned servers listed in disabledAgentMcpServers are off
  assert.equal(AgentTools.isAgentMcpServerOff(disabledAgent, envServers, projectOverrides, 'agentNative'), true);
  assert.equal(AgentTools.isAgentMcpServerOff(disabledAgent, envServers, projectOverrides, 'inheritedOnly'), true);
  assert.equal(AgentTools.isAgentMcpServerOff(disabledAgent, envServers, projectOverrides, 'other'), false);
});

test('threadToolOverridesEqual, mergeDisabledSkills, and applyThreadToolOverrides preserve upstream parity', () => {
  // Absent and empty overrides are equal; key order is ignored
  assert.equal(AgentTools.threadToolOverridesEqual(undefined, undefined), true);
  assert.equal(AgentTools.threadToolOverridesEqual(undefined, {}), true);
  assert.equal(AgentTools.threadToolOverridesEqual({}, { mcpServers: {}, skills: {} }), true);
  assert.equal(
    AgentTools.threadToolOverridesEqual(
      { mcpServers: { a: true, b: false }, skills: { x: false, y: true } },
      { mcpServers: { b: false, a: true }, skills: { y: true, x: false } }
    ),
    true
  );
  assert.equal(
    AgentTools.threadToolOverridesEqual({ mcpServers: { a: true } }, { mcpServers: { a: false } }),
    false
  );
  assert.equal(
    AgentTools.threadToolOverridesEqual({ skills: { a: true } }, { skills: { b: true } }),
    false
  );

  // mergeDisabledSkills: true disables (preserving existing casing), false re-enables (case-insensitive), sorted
  assert.deepEqual(
    AgentTools.mergeDisabledSkills(['CodeReview', 'Deploy'], {
      codereview: false,
      deploy: true,
      Lint: true
    }),
    ['Deploy', 'Lint']
  );

  // applyThreadToolOverrides: thread wins on known servers, ignores undefined servers, negates skills polarity
  const baseServers = {
    github: { enabled: true, transport: { type: 'http', url: 'https://mcp.github.com', headers: [] } },
    linear: { enabled: false, transport: { type: 'http', url: 'https://mcp.linear.app', headers: [] } }
  };
  const baseDisabledSkills = ['Commit', 'Deploy'];

  const unchanged = AgentTools.applyThreadToolOverrides(baseServers, baseDisabledSkills, undefined);
  assert.equal(unchanged.mcpServers, baseServers);
  assert.equal(unchanged.disabledSkills, baseDisabledSkills);

  const applied = AgentTools.applyThreadToolOverrides(baseServers, baseDisabledSkills, {
    mcpServers: { github: false, linear: true, unknownServer: true },
    skills: { commit: true, review: false }
  });
  assert.deepEqual(Object.keys(applied.mcpServers).sort(), ['github', 'linear']);
  assert.equal(applied.mcpServers.github.enabled, false);
  assert.equal(applied.mcpServers.linear.enabled, true);
  // Original config must not be mutated
  assert.equal(baseServers.github.enabled, true);
  assert.equal(baseServers.linear.enabled, false);
  // commit=true re-enabled (removed from disabled), review=false disabled (added), Deploy kept
  assert.deepEqual(applied.disabledSkills, ['Deploy', 'review']);
});

test('AgentTools payload builders, parsers, and thread.tool-overrides.set command match upstream wire schema', () => {
  assert.deepEqual(AgentTools.buildAgentToolsListPayload(), {});
  assert.deepEqual(AgentTools.buildAgentToolsListPayload('  t-1  ', '  '), { threadId: 't-1' });
  assert.deepEqual(AgentTools.buildAgentToolsListPayload(undefined, 'proj-1'), { projectId: 'proj-1' });
  assert.deepEqual(AgentTools.buildAgentToolsListPayload('t-1', 'proj-1'), {
    threadId: 't-1',
    projectId: 'proj-1'
  });

  const parsedTools = AgentTools.parseAgentToolsList({
    mcpServers: [
      {
        name: 'github',
        summary: 'https://mcp.github.com',
        definedBy: 'settings',
        settingsEnabled: true,
        enabled: false
      },
      {
        name: 't3-code',
        summary: 'reserved-invalid',
        definedBy: 'settings',
        settingsEnabled: true,
        enabled: true
      },
      {
        name: 'linear',
        summary: 'npx linear-mcp',
        definedBy: 'project',
        settingsEnabled: false,
        enabled: true
      }
    ],
    skills: [
      {
        name: 'commit',
        description: 'Write commits',
        providers: ['claude', 'codex'],
        settingsEnabled: true,
        enabled: true
      },
      { name: '   ', providers: [], settingsEnabled: true, enabled: true }
    ]
  });
  assert.equal(parsedTools.mcpServers.length, 2);
  assert.equal(parsedTools.mcpServers[0].name, 'github');
  assert.equal(parsedTools.mcpServers[1].definedBy, 'project');
  assert.equal(parsedTools.skills.length, 1);
  assert.deepEqual(parsedTools.skills[0].providers, ['claude', 'codex']);

  const parsedAgentServers = AgentTools.parseAgentMcpServers({
    servers: [
      {
        name: 'Legacy SSE Server',
        unsupported: 'sse',
        valuesToEnter: ['API_KEY'],
        dropped: ['timeout'],
        sources: [{ agent: 'Claude', driver: 'claudeAgent', file: '~/.claude.json', disabled: true }],
        icon: 'javascript:alert(1)'
      },
      {
        name: 'Linear MCP',
        transport: {
          type: 'http',
          url: 'https://mcp.linear.app',
          headers: [{ name: 'Authorization', value: '', sensitive: true, valueRedacted: true }]
        },
        valuesToEnter: [],
        dropped: [],
        sources: [{ agent: 'Codex', driver: 'codex', file: '~/.codex/config.toml', project: '/repo' }],
        icon: 'data:image/png;base64,iVBORw0KGgo='
      }
    ]
  });
  assert.equal(parsedAgentServers.length, 2);
  assert.equal(parsedAgentServers[0].name, 'Legacy SSE Server');
  assert.equal(parsedAgentServers[0].unsupported, 'sse');
  assert.equal(parsedAgentServers[0].icon, undefined);
  assert.equal(parsedAgentServers[0].sources[0].disabled, true);
  assert.equal(parsedAgentServers[1].transport?.type, 'http');
  assert.equal(parsedAgentServers[1].icon, 'data:image/png;base64,iVBORw0KGgo=');

  const cmd = AgentTools.buildThreadToolOverridesCommand(
    ' thread-1 ',
    { mcpServers: { github: false }, skills: { commit: true } },
    ' cmd-1 '
  );
  assert.deepEqual(cmd, {
    type: 'thread.tool-overrides.set',
    commandId: 'cmd-1',
    threadId: 'thread-1',
    toolOverrides: {
      mcpServers: { github: false },
      skills: { commit: true }
    }
  });
  assert.throws(() => AgentTools.buildThreadToolOverridesCommand('  ', {}, 'cmd-1'));
  assert.throws(() => AgentTools.buildThreadToolOverridesCommand('thread-1', {}, ''));
});

test('parseMcpGatewayServers enforces strict projectId scope guard against older servers and cross-project leaks', () => {
  // Environment request (no requestedProjectId)
  const envResult = McpGateway.parseMcpGatewayServers({
    enabled: true,
    servers: [
      {
        name: 'github',
        summary: 'https://mcp.github.com',
        signIn: 'signed-in',
        icon: 'https://github.com/favicon.ico'
      },
      {
        name: 'bad-icon',
        signIn: 'signed-out',
        unavailable: 'insecure-address',
        icon: 'javascript:alert(1)'
      },
      {
        name: 'bad-state',
        signIn: 'bogus-state'
      }
    ]
  });
  assert.equal(envResult.enabled, true);
  assert.equal(envResult.projectScopeMatched, true);
  assert.equal(envResult.projectId, undefined);
  assert.equal(envResult.servers.length, 2);
  assert.equal(envResult.servers[0].icon, 'https://github.com/favicon.ico');
  assert.equal(envResult.servers[1].icon, undefined);
  assert.equal(envResult.servers[1].unavailable, 'insecure-address');

  // Matching projectId succeeds and stamps projectId on rows
  const matchedProject = McpGateway.parseMcpGatewayServers(
    {
      enabled: true,
      projectId: 'proj-alpha',
      servers: [{ name: 'linear', signIn: 'signed-out', summary: 'https://mcp.linear.app' }]
    },
    'proj-alpha'
  );
  assert.equal(matchedProject.enabled, true);
  assert.equal(matchedProject.projectScopeMatched, true);
  assert.equal(matchedProject.projectId, 'proj-alpha');
  assert.equal(matchedProject.servers.length, 1);
  assert.equal(matchedProject.servers[0].projectId, 'proj-alpha');

  // Older server omits raw.projectId when requestedProjectId is set -> MUST drop servers!
  const olderServerResponse = McpGateway.parseMcpGatewayServers(
    {
      enabled: true,
      servers: [{ name: 'env-secret-server', signIn: 'signed-in' }]
    },
    'proj-alpha'
  );
  assert.equal(olderServerResponse.enabled, true);
  assert.equal(olderServerResponse.projectScopeMatched, false);
  assert.deepEqual(olderServerResponse.servers, []);
  assert.equal(olderServerResponse.projectId, undefined);

  // Different raw.projectId than requestedProjectId -> MUST drop servers!
  const wrongProjectResponse = McpGateway.parseMcpGatewayServers(
    {
      enabled: true,
      projectId: 'proj-beta',
      servers: [{ name: 'beta-server', signIn: 'signed-in' }]
    },
    'proj-alpha'
  );
  assert.equal(wrongProjectResponse.enabled, true);
  assert.equal(wrongProjectResponse.projectScopeMatched, false);
  assert.deepEqual(wrongProjectResponse.servers, []);
  assert.equal(wrongProjectResponse.projectId, 'proj-beta');
});

test('parseMcpServerIcons filters unsafe URIs and keeps only safe data:image/ and https:// URLs', () => {
  const icons = McpGateway.parseMcpServerIcons({
    icons: {
      github: 'https://github.com/favicon.ico',
      linear: 'data:image/png;base64,iVBORw0KGgo=',
      svgIcon: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
      xssJs: 'javascript:alert(1)',
      xssMixed: 'JaVaScRiPt:alert(1)',
      plainHttp: 'http://example.com/icon.png',
      htmlData: 'data:text/html,<script>alert(1)</script>',
      fileUri: 'file:///etc/passwd',
      emptyData: 'data:image/png;base64,',
      ctrlChars: 'https://example.com/a\nb.png',
      empty: '   ',
      '   ': 'https://example.com/valid.png'
    }
  });
  assert.deepEqual(icons, {
    github: 'https://github.com/favicon.ico',
    linear: 'data:image/png;base64,iVBORw0KGgo=',
    svgIcon: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='
  });

  // Non-object or malformed icons container degrades safely to empty map
  assert.deepEqual(McpGateway.parseMcpServerIcons({ icons: null }), {});
  assert.deepEqual(McpGateway.parseMcpServerIcons({}), {});
});

test('McpGateway payload builders enforce callbackUrl <= 16384 limit, removingFrom null semantics, and dismissedMcpSignIns patch key', () => {
  assert.deepEqual(McpGateway.buildMcpGatewayServersPayload(), {});
  assert.deepEqual(McpGateway.buildMcpGatewayServersPayload('  proj-1  '), { projectId: 'proj-1' });

  assert.deepEqual(McpGateway.buildMcpGatewaySignInStartPayload(' github '), { server: 'github' });
  assert.deepEqual(McpGateway.buildMcpGatewaySignInStartPayload('github', 'proj-1'), {
    server: 'github',
    projectId: 'proj-1'
  });
  assert.throws(() => McpGateway.buildMcpGatewaySignInStartPayload('   '));

  // Complete payload: valid, exact 16384 boundary, >16384 rejected, empty rejected
  const validComplete = McpGateway.buildMcpGatewaySignInCompletePayload(
    'github',
    '  http://localhost:8787/callback?code=abc  ',
    'proj-1'
  );
  assert.deepEqual(validComplete, {
    server: 'github',
    callbackUrl: 'http://localhost:8787/callback?code=abc',
    projectId: 'proj-1'
  });

  const prefix = 'http://localhost:8787/cb?code=';
  const maxUrl = prefix + 'x'.repeat(16384 - prefix.length);
  assert.equal(maxUrl.length, 16384);
  assert.equal(McpGateway.buildMcpGatewaySignInCompletePayload('github', maxUrl).callbackUrl.length, 16384);

  const tooLongUrl = maxUrl + 'y';
  assert.equal(tooLongUrl.length, 16385);
  assert.throws(() => McpGateway.buildMcpGatewaySignInCompletePayload('github', tooLongUrl));
  assert.throws(() => McpGateway.buildMcpGatewaySignInCompletePayload('github', ''));
  assert.throws(() => McpGateway.buildMcpGatewaySignInCompletePayload('github', '   \t  '));
  assert.deepEqual(
    McpGateway.buildMcpGatewaySignInCompletePayload('github', 'http://localhost/cb?code=1\r\n'),
    { server: 'github', callbackUrl: 'http://localhost/cb?code=1' }
  );
  assert.throws(() => McpGateway.buildMcpGatewaySignInCompletePayload('github', 'http://localhost/cb\r\nX-Inject: 1'));

  // Sign-out payload preserves explicit removingFrom: null vs omitted vs projectId
  assert.deepEqual(McpGateway.buildMcpGatewaySignOutPayload('github'), { server: 'github' });
  assert.deepEqual(McpGateway.buildMcpGatewaySignOutPayload('github', 'proj-1'), {
    server: 'github',
    projectId: 'proj-1'
  });
  const envRemoval = McpGateway.buildMcpGatewaySignOutPayload('github', undefined, null);
  assert.deepEqual(envRemoval, { server: 'github', removingFrom: null });
  assert.equal(Object.prototype.hasOwnProperty.call(envRemoval, 'removingFrom'), true);
  assert.deepEqual(McpGateway.buildMcpGatewaySignOutPayload('github', 'proj-1', 'proj-1'), {
    server: 'github',
    projectId: 'proj-1',
    removingFrom: 'proj-1'
  });

  // Dismiss patch uses exact upstream setting key `dismissedMcpSignIns` and dedupes without mutating input
  const existing = ['linear', 'sentry'];
  const patch1 = McpGateway.buildDismissMcpSignInPatch(existing, 'github');
  assert.deepEqual(patch1, { dismissedMcpSignIns: ['linear', 'sentry', 'github'] });
  assert.deepEqual(existing, ['linear', 'sentry']);

  const patchDup = McpGateway.buildDismissMcpSignInPatch(['linear', 'github'], 'github');
  assert.deepEqual(patchDup, { dismissedMcpSignIns: ['linear', 'github'] });
  assert.throws(() => McpGateway.buildDismissMcpSignInPatch([], '   '));
});

test('McpToolsPanel.ets enforces self-contained lifecycle, permission gates, and strict ArkTS conventions', () => {
  assert.match(mcpToolsPanelSource, /export struct McpToolsPanel/);
  assert.match(mcpToolsPanelSource, /@State busyKey: string = ''/);
  assert.match(mcpToolsPanelSource, /@State localError: string = ''/);
  assert.match(mcpToolsPanelSource, /private alive: boolean = false/);
  assert.match(mcpToolsPanelSource, /aboutToAppear\(\): void/);
  assert.match(mcpToolsPanelSource, /aboutToDisappear\(\): void/);
  assert.match(mcpToolsPanelSource, /@Prop canManageProviders: boolean = false/);
  assert.match(mcpToolsPanelSource, /@Prop canOperate: boolean = false/);
  assert.match(mcpToolsPanelSource, /projectScopeMatched/);
  assert.match(mcpToolsPanelSource, /server\.unsupported === 'sse'/);
  assert.match(mcpToolsPanelSource, /onToggleMcpServer/);
  assert.match(mcpToolsPanelSource, /onToggleSkill/);
  assert.match(mcpToolsPanelSource, /onDismissSignIn/);
  // Must not introduce untyped any/unknown
  assert.doesNotMatch(mcpToolsPanelSource, /:\s*any\b/);
  assert.doesNotMatch(mcpToolsPanelSource, /:\s*unknown\b/);
});
