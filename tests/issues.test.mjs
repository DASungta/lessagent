import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compile, composerUrl, data, hostPressureUrl, r5Url } from './load-core.mjs';

const wireUrl = data(compile(await readFile(new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url), 'utf8')));
const wire = await import(wireUrl);

const issuesSource = (await readFile(new URL('../entry/src/main/ets/protocol/Issues.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
const issuesUrl = data(compile(issuesSource));
const api = await import(issuesUrl);

const published = new Map();
globalThis.AppStorage = { setOrCreate: (key, value) => published.set(key, value) };
const prefsSource = (await readFile(new URL('../entry/src/main/ets/services/WorkspacePrefs.ets', import.meta.url), 'utf8'))
  .replace("import { fileIo } from '@kit.CoreFileKit';", "const fileIo = { readTextSync: () => { const e = new Error('enoent'); e.code = 13900002; throw e; } };")
  .replace("import { BusinessError } from '@kit.BasicServicesKit';", '')
  .replace("'../protocol/Composer'", JSON.stringify(composerUrl))
  .replace("'../protocol/Issues'", JSON.stringify(issuesUrl))
  .replace("'../protocol/R5'", JSON.stringify(r5Url))
  .replace("'../protocol/HostPressure'", JSON.stringify(hostPressureUrl))
  .replace("'../protocol/Terminal'", JSON.stringify(new URL('../entry/src/main/ets/protocol/Terminal.ts', import.meta.url).href));
const prefs = await import(data(compile(prefsSource)));

const baseRef = {
  projectId: 'proj-1',
  tracker: 'github',
  host: 'github.com',
  scope: 'org/repo',
  key: '42'
};

const baseScopeRef = {
  projectId: 'proj-1',
  tracker: 'github',
  host: 'github.com',
  scope: 'org/repo'
};

const makeCapabilities = (overrides = {}) => ({
  create: true,
  edit: true,
  comment: true,
  labels: true,
  assignees: true,
  reactions: true,
  templates: true,
  linkedPullRequests: true,
  events: true,
  search: true,
  ...overrides
});

const makePermissions = (overrides = {}) => ({
  setState: true,
  comment: true,
  edit: true,
  labels: true,
  assignees: true,
  ...overrides
});

const makeEntry = (overrides = {}) => ({
  tracker: 'github',
  host: 'github.com',
  scope: 'org/repo',
  key: '42',
  displayKey: '#42',
  title: 'Fix sync race',
  url: 'https://github.com/org/repo/issues/42',
  author: { login: 'alice', name: 'Alice', avatarUrl: null },
  state: { category: 'open', name: 'Open' },
  createdAt: '2026-11-20T10:00:00.000Z',
  updatedAt: '2026-11-21T10:00:00.000Z',
  closedAt: null,
  assignees: [],
  labels: [],
  commentCount: 2,
  projectId: 'proj-1',
  projectTitle: 'Repo',
  ...overrides
});

const makeDetail = (overrides = {}) => ({
  ...makeEntry(),
  writable: true,
  capabilities: makeCapabilities(),
  viewerPermissions: makePermissions(),
  states: [
    { category: 'open', name: 'Open' },
    { category: 'closed', name: 'Closed', closeReason: 'completed' },
    { category: 'closed', name: 'Not Planned', closeReason: 'not-planned' }
  ],
  viewer: 'alice',
  body: '    code block preserved',
  comments: [],
  commentsCursor: null,
  events: [],
  linkedPullRequests: [],
  ...overrides
});

test('Wire.inspectFailureReason and RpcClient preserve hyphenated issue reasons and failures', async () => {
  const hyphenated = [
    ['IssueUnavailableError', 'tool-missing'],
    ['IssueUnavailableError', 'tracker-unsupported'],
    ['IssueOperationError', 'not-found'],
    ['IssueOperationError', 'read-only'],
    ['IssueOperationError', 'rate-limited'],
    ['IssueTrackerConnectionError', 'unknown-tracker']
  ];
  for (const [tag, reason] of hyphenated) {
    const inspected = wire.inspectFailureReason({
      _tag: 'Fail',
      error: { _tag: tag, reason, failure: reason, detail: 'Detail for ' + reason }
    });
    assert.equal(inspected.tag, tag);
    assert.equal(inspected.reason, reason);
    assert.equal(inspected.failure, reason);
    assert.equal(inspected.message, 'Detail for ' + reason);
  }

  // End-to-end through RpcClient Exit Failure frame.
  const sent = [];
  const client = new wire.RpcClient({ send: async frame => { sent.push(frame); } });
  const req = client.request('issues.detail', { projectId: 'p1' });
  const reqId = JSON.parse(sent[0]).id;
  client.receive(JSON.stringify({
    _tag: 'Exit',
    requestId: reqId,
    exit: {
      _tag: 'Failure',
      cause: {
        reasons: [{
          _tag: 'Fail',
          error: {
            _tag: 'IssueOperationError',
            operation: 'detail',
            reason: 'rate-limited',
            detail: 'API rate limit exceeded'
          }
        }]
      }
    }
  }));
  await assert.rejects(req, err => {
    assert.ok(err instanceof wire.RpcFailure);
    assert.equal(err.errorTag, 'IssueOperationError');
    assert.equal(err.errorReason, 'rate-limited');
    assert.equal(err.errorMessage, 'API rate limit exceeded');
    return true;
  });
});

test('Wire.ThreadState.apply updates details on thread.issue-synced events', () => {
  const state = new wire.ThreadState('thread-1');
  state.apply({
    kind: 'snapshot',
    snapshotSequence: 1,
    projection: {
      thread: { id: 'thread-1', title: 'Investigate', issues: [] },
      messages: []
    }
  });
  assert.deepEqual(state.details.issues, []);

  const linkedIssue = {
    tracker: 'linear',
    host: 'linear.app',
    scope: 'ENG',
    key: 'ENG-123',
    projectId: 'proj-1',
    url: 'https://linear.app/acme/issue/ENG-123',
    source: 'manual',
    linkedAt: '2026-11-28T10:00:00.000Z',
    displayKey: 'ENG-123',
    title: 'Crash on launch'
  };
  state.apply({
    kind: 'event',
    sequence: 2,
    event: {
      threadId: 'thread-1',
      type: 'thread.issue-synced',
      payload: { id: 'thread-1', title: 'Investigate', issues: [linkedIssue] }
    }
  });
  assert.deepEqual(state.details.issues, [linkedIssue]);
  assert.equal(state.details.title, 'Investigate');

  state.apply({
    kind: 'event',
    sequence: 3,
    event: {
      threadId: 'thread-1',
      type: 'thread.issue-synced',
      payload: { id: 'thread-1', title: 'Investigate', issues: [] }
    }
  });
  assert.deepEqual(state.details.issues, []);
});

test('forward-compatible parsers tolerate unknown fields/states/events and skip malformed rows', () => {
  assert.deepEqual(api.parseIssueListResult(undefined), {
    viewers: {},
    trackers: [],
    entries: [],
    errors: [],
    nextCursors: {},
    scopes: []
  });

  const list = api.parseIssueListResult({
    viewers: { 'github.com': 'alice', '': 'ignored', bad: 123 },
    trackers: [
      {
        tracker: 'future-tracker',
        host: 'future.example',
        projectCount: 2,
        capabilities: { create: true, search: true, internalComments: true },
        configured: true,
        detail: null
      },
      { tracker: '', host: 'bad' },
      null
    ],
    entries: [
      {
        ...makeEntry({
          tracker: 'future-tracker',
          state: { category: 'triage', name: 'Needs Triage', closeReason: 'duplicate' },
          labels: [{ name: 'bug', color: 'ff0000' }, { name: '' }, null],
          assignees: [{ login: 'bob', name: 'Bob', avatarUrl: null, isBot: true }, { login: '' }]
        })
      },
      { tracker: 'github', scope: 'org/repo', key: '', title: 'missing key', projectId: 'p1' },
      'malformed'
    ],
    errors: [
      { projectId: 'p2', projectTitle: 'Broken', message: 'Timed out' },
      { projectId: '', message: 'drop me' }
    ],
    nextCursors: {
      'github.com org/repo': '  opaque-cursor  ',
      'bad\x00key': 'x',
      empty: '   '
    },
    scopes: [
      { projectId: 'p1', tracker: 'linear', host: 'linear.app', scope: 'ENG' },
      { projectId: '', tracker: 'linear', scope: 'ENG' }
    ]
  });

  assert.deepEqual(list.viewers, { 'github.com': 'alice' });
  assert.equal(list.trackers.length, 1);
  assert.equal(list.trackers[0].tracker, 'future-tracker');
  assert.equal(list.trackers[0].capabilities.internalComments, true);
  assert.equal(list.entries.length, 1);
  assert.equal(list.entries[0].state.category, 'triage');
  assert.equal(list.entries[0].labels.length, 1);
  assert.equal(list.entries[0].assignees[0].isBot, true);
  assert.equal(list.errors.length, 1);
  assert.deepEqual(list.nextCursors, { 'github.com org/repo': '  opaque-cursor  ' });
  assert.equal(list.scopes.length, 1);

  const detail = api.parseIssueDetail({
    ...makeDetail(),
    body: '    indented markdown\n\nline 2  ',
    reactions: [{ content: 'rocket', count: 2, actors: ['bob'], viewerHasReacted: true }, { content: '' }],
    commentAudiences: true,
    comments: [
      {
        id: 'c-1',
        author: { login: 'alice', name: null, avatarUrl: null },
        body: '    comment code',
        createdAt: '2026-11-28T00:00:00.000Z',
        url: null,
        internal: true,
        reactions: []
      },
      { id: '' }
    ],
    events: [
      {
        id: 'e-1',
        kind: 'future-milestone-changed',
        actor: null,
        createdAt: '2026-11-28T00:00:00.000Z',
        detail: 'v2.0',
        reference: { repository: 'org/repo', number: 9, kind: 'pull-request', url: 'https://github.com/org/repo/pull/9' }
      },
      {
        id: 'e-2',
        kind: 'referenced',
        actor: null,
        createdAt: '2026-11-28T00:01:00.000Z',
        detail: null,
        reference: { repository: 'org/repo', number: -1, kind: 'issue', url: 'x' }
      }
    ],
    linkedPullRequests: [
      {
        repository: 'org/repo',
        number: 7,
        title: 'PR 7',
        url: 'https://github.com/org/repo/pull/7',
        state: 'queued-future',
        isDraft: false,
        closesIssue: true
      },
      { repository: 'org/repo', number: 0, title: 'bad', url: 'x' }
    ]
  });
  assert.equal(detail.body, '    indented markdown\n\nline 2  ');
  assert.equal(detail.commentAudiences, true);
  assert.equal(detail.reactions.length, 1);
  assert.equal(detail.comments.length, 1);
  assert.equal(detail.comments[0].internal, true);
  assert.deepEqual(detail.comments[0].reactions, []);
  assert.equal(detail.events.length, 2);
  assert.equal(detail.events[0].kind, 'future-milestone-changed');
  assert.equal(detail.events[0].reference.number, 9);
  assert.equal(detail.events[1].reference, undefined);
  assert.equal(detail.linkedPullRequests.length, 1);
  assert.equal(detail.linkedPullRequests[0].state, 'queued-future');
  assert.throws(() => api.parseIssueDetail(undefined));

  const page = api.parseIssueCommentsPage({ comments: [{ id: 'c-0', body: 'hi' }, null], nextCursor: 'cur-2' });
  assert.equal(page.comments.length, 1);
  assert.equal(page.nextCursor, 'cur-2');

  // Older server without externalTemplates or blankIssuesEnabled.
  const templates = api.parseIssueTemplateList({
    templates: [{ key: 'bug', name: 'Bug', about: 'Report', title: '[Bug]', body: '  steps', labels: ['bug'], assignees: [] }]
  });
  assert.equal(templates.templates.length, 1);
  assert.equal(templates.templates[0].body, '  steps');
  assert.deepEqual(templates.externalTemplates, []);
  assert.equal(templates.blankIssuesEnabled, true);

  const candidates = api.parseIssueCandidates({
    labels: [{ name: 'p1', color: 'f00', description: 'urgent' }, null],
    assignees: [{ login: 'alice', name: 'Alice', avatarUrl: null, id: 'u-1' }, { login: 'legacy', name: null, avatarUrl: null }],
    assigneeSearch: true,
    truncated: false
  });
  assert.equal(candidates.labels.length, 1);
  assert.equal(candidates.assignees.length, 2);
  assert.equal(candidates.assignees[1].id, 'legacy');
  assert.equal(candidates.assigneeSearch, true);

  const linked = api.parseIssueLinkedThreadsResult({
    threads: [{ id: 't-1', projectId: 'p-1', title: 'Fix', archivedAt: null, settled: true }, { id: '' }]
  });
  assert.equal(linked.threads.length, 1);
  assert.equal(linked.threads[0].settled, true);

  const trackers = api.parseIssueTrackerConnectionList({
    trackers: [{
      tracker: 'jira',
      displayName: 'Jira',
      host: 'acme.atlassian.net',
      scopeNoun: 'project',
      credential: {
        label: 'API token',
        helpUrl: 'https://id.atlassian.com/manage-profile/security/api-tokens',
        fields: [{ key: 'site', label: 'Site', placeholder: 'acme.atlassian.net' }]
      },
      connected: true,
      account: 'alice@acme.com',
      detail: null,
      scopes: [{ key: 'PROJ', name: 'Project' }],
      fields: { site: 'acme.atlassian.net' }
    }],
    accounts: [{
      tracker: 'linear',
      displayName: 'Linear',
      host: 'linear.app',
      scopeNoun: 'team',
      accountId: 'work-2',
      credential: { label: 'Personal API key', helpUrl: null },
      connected: true,
      account: 'alice@work.com',
      detail: null,
      workspace: 'work',
      scopes: [{ key: 'ENG', name: 'Engineering' }]
    }],
    bindings: { p1: { tracker: 'jira', scope: 'PROJ' } },
    accountBindings: { p2: { tracker: 'linear', accountId: 'work-2', scope: 'ENG', additionalScopes: ['OPS'] } }
  });
  assert.equal(trackers.trackers.length, 1);
  assert.equal(trackers.trackers[0].credential.fields.length, 1);
  assert.deepEqual(trackers.trackers[0].fields, { site: 'acme.atlassian.net' });
  assert.equal(trackers.accounts.length, 1);
  assert.equal(trackers.accounts[0].accountId, 'work-2');
  assert.deepEqual(trackers.accounts[0].fields, {});
  assert.deepEqual(trackers.bindings.p1.additionalScopes, []);
  assert.deepEqual(trackers.accountBindings.p2.additionalScopes, ['OPS']);
});

test('strict payload builders preserve opaque IDs and bodies verbatim while rejecting invalid inputs', () => {
  // Verbatim preservation of opaque values (leading/trailing spaces NOT trimmed).
  const opaqueRef = {
    projectId: ' proj-raw ',
    tracker: 'github',
    host: ' github.example ',
    scope: ' Org/Repo ',
    key: ' KEY-1 '
  };
  assert.deepEqual(api.issueRefPayload(opaqueRef), opaqueRef);

  const listPayload = api.issueListPayload({
    state: 'open',
    involvement: 'assigned',
    projectId: ' p1 ',
    excludeProjectIds: [' p2 '],
    host: ' h1 ',
    limit: 50,
    cursors: { ' h1 s1 ': ' cur-raw ' },
    refresh: true,
    query: '  search term  ',
    labels: [' Needs Review '],
    assignee: ' alice ',
    sort: 'created'
  });
  assert.equal(listPayload.projectId, ' p1 ');
  assert.deepEqual(listPayload.excludeProjectIds, [' p2 ']);
  assert.equal(listPayload.host, ' h1 ');
  assert.deepEqual(listPayload.cursors, { ' h1 s1 ': ' cur-raw ' });
  assert.equal(listPayload.query, 'search term');
  assert.deepEqual(listPayload.labels, [' Needs Review ']);
  assert.equal(listPayload.assignee, ' alice ');

  // Explicit empty cursors: {} is preserved on wire, whereas omitted cursors stays omitted.
  const emptyCursorsPayload = api.issueListPayload({ state: 'open', cursors: {} });
  assert.equal('cursors' in emptyCursorsPayload, true);
  assert.deepEqual(emptyCursorsPayload.cursors, {});
  const omittedCursorsPayload = api.issueListPayload({ state: 'open' });
  assert.equal('cursors' in omittedCursorsPayload, false);

  // Body verbatim preservation (code blocks with leading spaces, empty body on create/update).
  const created = api.issueCreatePayload({
    ...baseScopeRef,
    title: '  Add feature  ',
    body: '    const x = 1;\n',
    labels: [' Bug '],
    assignees: [' uid-1 ']
  });
  assert.equal(created.title, 'Add feature');
  assert.equal(created.body, '    const x = 1;\n');
  assert.deepEqual(created.labels, [' Bug ']);
  assert.deepEqual(created.assignees, [' uid-1 ']);
  assert.equal(api.issueCreatePayload({ ...baseScopeRef, title: 'Title only', body: '', labels: [], assignees: [] }).body, '');

  const comment = api.issueCommentPayload(opaqueRef, '    indented reply\n', 'internal');
  assert.equal(comment.body, '    indented reply\n');
  assert.equal(comment.audience, 'internal');

  const updated = api.issueUpdatePayload(opaqueRef, { body: '', labels: [], assignees: [] });
  assert.equal(updated.body, '');
  assert.deepEqual(updated.labels, []);
  assert.deepEqual(updated.assignees, []);

  const statePayload = api.issueSetStatePayload(opaqueRef, ' In Progress ');
  assert.equal(statePayload.state, ' In Progress ');

  const reactPayload = api.issueReactPayload(opaqueRef, 'thumbs-up', true, ' comment-node-1 ');
  assert.equal(reactPayload.subjectId, ' comment-node-1 ');
  assert.equal(reactPayload.content, 'thumbs-up');
  assert.equal(reactPayload.reacted, true);

  const commentsPage = api.issueCommentsPagePayload(opaqueRef, ' cur-xyz ');
  assert.equal(commentsPage.cursor, ' cur-xyz ');

  assert.equal(api.issueDetailPayload(baseRef, true).refresh, true);
  assert.deepEqual(api.issueTemplatesPayload(baseScopeRef), baseScopeRef);
  assert.equal(api.issueCandidatesPayload(baseScopeRef, '  alice  ').query, 'alice');
  assert.equal(api.issueCandidatesPayload(baseScopeRef, '   ').query, undefined);
  assert.deepEqual(api.issueLinkedThreadsPayload({ tracker: 'linear', host: 'linear.app', scope: 'ENG', key: 'ENG-1' }), {
    tracker: 'linear',
    host: 'linear.app',
    scope: 'ENG',
    key: 'ENG-1'
  });

  // Tracker connect / disconnect / bind / unbind.
  assert.deepEqual(api.issueTrackerConnectPayload({ tracker: 'linear', token: null }), { tracker: 'linear', token: null });
  assert.deepEqual(api.issueTrackerConnectPayload({
    tracker: 'jira',
    addAccount: true,
    token: '  secret-key  ',
    fields: { site: ' acme.atlassian.net ', email: ' a@b.com ' }
  }), {
    tracker: 'jira',
    addAccount: true,
    token: 'secret-key',
    fields: { site: 'acme.atlassian.net', email: 'a@b.com' }
  });
  assert.deepEqual(api.issueTrackerBindProjectPayload({
    projectId: 'p1',
    binding: null,
    accountId: 'acct-2'
  }), { projectId: 'p1', binding: null, accountId: 'acct-2' });
  assert.deepEqual(api.issueTrackerBindProjectPayload({
    projectId: 'p1',
    binding: { tracker: 'linear', accountId: 'acct-2', scope: 'ENG', additionalScopes: [] }
  }), { projectId: 'p1', binding: { tracker: 'linear', accountId: 'acct-2', scope: 'ENG' } });
  const omittedExtrasBind = api.issueTrackerBindProjectPayload({
    projectId: 'p1',
    binding: { tracker: 'linear', scope: 'ENG' }
  });
  assert.deepEqual(omittedExtrasBind, { projectId: 'p1', binding: { tracker: 'linear', scope: 'ENG' } });
  assert.equal('additionalScopes' in omittedExtrasBind.binding, false);
  assert.deepEqual(api.issueTrackerBindProjectPayload({
    projectId: 'p1',
    binding: { tracker: 'linear', scope: 'ENG', additionalScopes: ['OPS'] }
  }), { projectId: 'p1', binding: { tracker: 'linear', scope: 'ENG', additionalScopes: ['OPS'] } });

  const linkCmd = api.threadIssueLinkCommand('cmd-1', 'thr-1', {
    tracker: 'github',
    host: 'github.com',
    scope: 'org/repo',
    key: '42',
    projectId: 'p1',
    url: 'https://github.com/org/repo/issues/42',
    displayKey: '#42',
    title: 'Fix bug',
    source: 'manual'
  });
  assert.equal(linkCmd.type, 'thread.issue.link');
  assert.equal(linkCmd.commandId, 'cmd-1');

  const unlinkCmd = api.threadIssueUnlinkCommand('cmd-2', 'thr-1', {
    tracker: 'github',
    host: 'github.com',
    scope: 'org/repo',
    key: '42'
  });
  assert.equal(unlinkCmd.type, 'thread.issue.unlink');

  // Strict rejections:
  assert.throws(() => api.requireOpaqueValue('   ', 'k', 10));
  assert.throws(() => api.requireOpaqueValue('a\x00b', 'k', 10));
  assert.throws(() => api.requireOpaqueValue('a\nb', 'k', 10));
  assert.throws(() => api.requireOpaqueValue('12345', 'k', 4));
  assert.throws(() => api.requireTrackerKind('GitHub'));
  assert.throws(() => api.requireTrackerKind(' github '));
  assert.throws(() => api.requireTrackerKind('1bad'));
  assert.throws(() => api.requireTrackerKind('a_b'));
  assert.throws(() => api.requireAccountId(' acct-1 '));
  assert.throws(() => api.requireAccountId('BAD'));
  assert.throws(() => api.requireAccountId('-bad'));
  assert.throws(() => api.issueListPayload({ state: 'open', limit: 0 }));
  assert.throws(() => api.issueListPayload({ state: 'open', limit: 201 }));
  assert.throws(() => api.issueListPayload({ state: 'open', limit: 1.5 }));
  assert.throws(() => api.issueListPayload({ state: 'open', query: 'x'.repeat(201) }));
  assert.throws(() => api.issueListPayload({ state: 'open', labels: Array.from({ length: 21 }, (_, i) => 'l' + i) }));
  assert.throws(() => api.issueListPayload({ state: 'open', excludeProjectIds: Array.from({ length: 1001 }, (_, i) => 'p' + i) }));
  assert.throws(() => api.issueCommentPayload(baseRef, '   \n\t  '));
  assert.throws(() => api.issueCommentPayload(baseRef, 'x'.repeat(65537)));
  assert.throws(() => api.issueCommentPayload(baseRef, 'hi', 'secret'));
  assert.throws(() => api.issueUpdatePayload(baseRef, {}));
  assert.throws(() => api.issueCreatePayload({ ...baseScopeRef, title: 'line1\nline2', body: '', labels: [], assignees: [] }));
  assert.throws(() => api.issueReactPayload(baseRef, 'party', true));
  assert.throws(() => api.issueTrackerConnectPayload({ tracker: 'linear', addAccount: true, token: null }));
  assert.throws(() => api.issueTrackerConnectPayload({ tracker: 'linear', addAccount: true, accountId: 'a1', token: 'tok' }));
  assert.throws(() => api.issueTrackerBindProjectPayload({
    projectId: 'p1',
    binding: {
      tracker: 'linear',
      scope: 'ENG',
      additionalScopes: Array.from({ length: 251 }, (_, i) => 'S' + i)
    }
  }));
  assert.throws(() => api.issueTrackerBindProjectPayload({
    projectId: 'p1',
    binding: {
      tracker: 'linear',
      scope: 'ENG',
      additionalScopes: 'OPS'
    }
  }));
  assert.throws(() => api.threadIssueLinkCommand('c1', 't1', {
    tracker: 'github',
    host: 'github.com',
    scope: 'org/repo',
    key: '1',
    projectId: 'p1',
    url: 'javascript:alert(1)',
    displayKey: '#1',
    title: 'XSS',
    source: 'manual'
  }));
});

test('domain helpers handle merging, filtering, write access, picks, URLs, trackers, and agent prompts', () => {
  // issueSafeWebUrl
  assert.equal(api.issueSafeWebUrl('https://github.com/org/repo/issues/1'), 'https://github.com/org/repo/issues/1');
  assert.equal(api.issueSafeWebUrl('HTTP://localhost:3000/issues/1'), 'http://localhost:3000/issues/1');
  assert.equal(api.issueSafeWebUrl('http://[::1]:8080/a'), 'http://[::1]:8080/a');
  assert.equal(api.issueSafeWebUrl('javascript:alert(1)'), null);
  assert.equal(api.issueSafeWebUrl('file:///etc/passwd'), null);
  assert.equal(api.issueSafeWebUrl('https://user:pass@github.com/org/repo'), null);
  assert.equal(api.issueSafeWebUrl('https://github.com\\evil.com/a'), null);
  assert.equal(api.issueSafeWebUrl('https://github.com/a\nb'), null);
  assert.equal(api.issueSafeWebUrl('https://github.com/a b'), null);

  // mergeIssueEntries: dedupe by URL, else identity, incoming wins, sort newest first.
  const e1 = makeEntry({ key: '1', url: 'https://github.com/org/repo/issues/1', title: 'Old', updatedAt: '2026-11-20T00:00:00.000Z', createdAt: '2026-11-10T00:00:00.000Z' });
  const e1New = makeEntry({ key: '1', url: 'https://github.com/org/repo/issues/1', title: 'Updated', updatedAt: '2026-11-22T00:00:00.000Z', createdAt: '2026-11-10T00:00:00.000Z' });
  const e2 = makeEntry({ key: '2', url: '', title: 'No URL', updatedAt: '2026-11-21T00:00:00.000Z', createdAt: '2026-11-25T00:00:00.000Z' });
  const e2Dup = makeEntry({ key: '2', url: '', title: 'No URL v2', updatedAt: '2026-11-21T00:00:00.000Z', createdAt: '2026-11-25T00:00:00.000Z' });
  const mergedUpdated = api.mergeIssueEntries([e1, e2], [e1New, e2Dup], 'updated');
  assert.deepEqual(mergedUpdated.map(e => [e.key, e.title]), [['1', 'Updated'], ['2', 'No URL v2']]);
  const mergedCreated = api.mergeIssueEntries([e1, e2], [e1New, e2Dup], 'created');
  assert.deepEqual(mergedCreated.map(e => e.key), ['2', '1']);

  // tagIssueEntries & row identity
  const tagged = api.tagIssueEntries([e1], 'loc-1', 'env-1', 'Mac');
  assert.equal(tagged[0].localId, 'loc-1');
  assert.equal(tagged[0].environmentId, 'env-1');
  assert.equal(tagged[0].environmentLabel, 'Mac');
  assert.ok(api.issueRowIdentity(tagged[0]).startsWith('loc-1\u0000proj-1\u0000'));

  // filterIssueEntriesFallback
  const ghEntry = makeEntry({ tracker: 'github', host: 'github.com', title: 'Server matched', displayKey: '#10', key: '10' });
  const linEntry1 = makeEntry({ tracker: 'linear', host: 'linear.app', title: 'Login crash', displayKey: 'ENG-5', key: 'ENG-5' });
  const linEntry2 = makeEntry({ tracker: 'linear', host: 'linear.app', title: 'Other task', displayKey: 'ENG-6', key: 'ENG-6' });
  const trackers = [
    { tracker: 'github', host: 'github.com', projectCount: 1, capabilities: makeCapabilities({ search: true }), configured: true, detail: null },
    { tracker: 'linear', host: 'linear.app', projectCount: 1, capabilities: makeCapabilities({ search: false }), configured: true, detail: null }
  ];
  const filtered = api.filterIssueEntriesFallback([ghEntry, linEntry1, linEntry2], trackers, 'ENG-5');
  assert.deepEqual(filtered.map(e => e.key), ['10', 'ENG-5']);

  // hasIssueCursors & mergeIssueComments
  assert.equal(api.hasIssueCursors(undefined), false);
  assert.equal(api.hasIssueCursors({}), false);
  assert.equal(api.hasIssueCursors({ a: 'c1' }), true);
  const mergedComments = api.mergeIssueComments(
    [{ id: 'c1', author: null, body: 'first', createdAt: '', url: null }, { id: 'c2', author: null, body: 'dup', createdAt: '', url: null }],
    [{ id: 'c2', author: null, body: 'second', createdAt: '', url: null }, { id: 'c3', author: null, body: 'third', createdAt: '', url: null }]
  );
  assert.deepEqual(mergedComments.map(c => [c.id, c.body]), [['c1', 'first'], ['c2', 'second'], ['c3', 'third']]);

  // issueWriteAccess
  const full = api.issueWriteAccess(makeDetail(), true, true);
  assert.equal(full.blocked, '');
  assert.equal(full.comment, true);
  assert.equal(full.react, true);
  assert.deepEqual(full.states.map(s => s.name), ['Closed', 'Not Planned']);

  const disconnected = api.issueWriteAccess(makeDetail(), true, false);
  assert.ok(disconnected.blocked.length > 0);
  assert.equal(disconnected.comment, false);
  assert.deepEqual(disconnected.states, []);

  const noWrite = api.issueWriteAccess(makeDetail(), false, true);
  assert.ok(noWrite.blocked.length > 0);
  assert.equal(noWrite.edit, false);

  const foreign = api.issueWriteAccess(makeDetail({ writable: false }), true, true);
  assert.ok(foreign.blocked.length > 0);
  assert.equal(foreign.labels, false);

  // status presentation, reactions, events, displayScopeKey
  assert.deepEqual(api.issueStatusPresentation({ category: 'open', name: 'In Review' }), {
    label: 'In Review', tone: 'success', closedNotPlanned: false
  });
  assert.deepEqual(api.issueStatusPresentation({ category: 'closed', name: 'Done', closeReason: 'completed' }), {
    label: 'Done', tone: 'info', closedNotPlanned: false
  });
  assert.deepEqual(api.issueStatusPresentation({ category: 'closed', name: 'Won\'t Fix', closeReason: 'not-planned' }), {
    label: 'Won\'t Fix', tone: 'neutral', closedNotPlanned: true
  });
  assert.equal(api.issueReactionEmoji('thumbs-up'), '👍');
  assert.equal(api.issueReactionEmoji('unknown-emoji'), 'unknown-emoji');

  for (const kind of ['closed', 'reopened', 'labeled', 'unlabeled', 'assigned', 'unassigned', 'renamed', 'referenced', 'state-changed', 'future-kind']) {
    const sentence = api.issueEventSentence({ id: '1', kind, actor: null, createdAt: '', detail: 'x' });
    assert.ok(sentence.length > 0);
  }
  assert.equal(api.issueDisplayScopeKey('ENG', 'ENG-123'), 'ENG-123');
  assert.equal(api.issueDisplayScopeKey('org/repo', '#42'), 'org/repo#42');
  assert.equal(api.issueDisplayScopeKey('team', 'ITEM-1'), 'team · ITEM-1');

  // issueLabelsAfterPicks & issueAssigneesAfterPicks
  assert.deepEqual(
    api.issueLabelsAfterPicks([{ name: 'bug', color: null }, { name: 'p1', color: null }], ['p1', 'docs']),
    ['p1', 'docs']
  );
  assert.deepEqual(
    api.issueAssigneesAfterPicks(
      [{ login: 'alice', name: 'Alice', avatarUrl: null }],
      ['alice', 'bob', 'charlie'],
      [
        { login: 'alice', name: 'Alice', avatarUrl: null, id: 'uid-alice' },
        { login: 'bob', name: 'Bob', avatarUrl: null, id: 'uid-bob' }
      ]
    ),
    ['alice', 'uid-bob', 'charlie']
  );

  // mergeIssueCandidates
  const mergedCand = api.mergeIssueCandidates([
    { labels: [{ name: 'z', color: null, description: null }], assignees: [{ login: 'zoe', name: null, avatarUrl: null, id: '2' }], assigneeSearch: false, truncated: false },
    { labels: [{ name: 'a', color: null, description: null }, { name: 'z', color: 'f00', description: null }], assignees: [{ login: 'amy', name: null, avatarUrl: null, id: '1' }], assigneeSearch: true, truncated: true }
  ]);
  assert.deepEqual(mergedCand.labels.map(l => l.name), ['a', 'z']);
  assert.deepEqual(mergedCand.assignees.map(a => a.login), ['amy', 'zoe']);
  assert.equal(mergedCand.assigneeSearch, true);
  assert.equal(mergedCand.truncated, true);

  // saved views matching
  const view = {
    id: 'v1',
    name: 'My Bugs',
    query: 'Crash',
    state: 'open',
    involvement: 'assigned',
    sort: 'updated',
    labels: ['p1', 'bug'],
    assignee: { login: 'Alice', name: 'Alice' }
  };
  assert.equal(api.issueSavedViewMatches(view, 'open', 'assigned', 'updated', '  crash ', ['bug', 'p1'], 'alice'), true);
  assert.equal(api.issueSavedViewMatches(view, 'closed', 'assigned', 'updated', 'crash', ['bug', 'p1'], 'alice'), false);

  // tracker helpers
  const linearConn = {
    tracker: 'linear',
    displayName: 'Linear',
    host: 'linear.app',
    scopeNoun: 'team',
    accountId: 'work',
    credential: { label: 'Personal API key', helpUrl: null, fields: [] },
    connected: true,
    account: 'alice@work.com',
    detail: null,
    scopes: [{ key: 'ENG', name: 'Engineering' }, { key: 'OPS', name: 'Operations' }],
    fields: {}
  };
  assert.equal(api.issueTrackerAccountKey('linear'), 'linear');
  assert.equal(api.issueTrackerAccountKey('linear', 'work'), 'linear:work');
  const binding = api.issueTrackerBindingFor(linearConn, ['OPS', 'ENG'], ['ENG', 'OPS', 'DES']);
  assert.deepEqual(binding, { tracker: 'linear', accountId: 'work', scope: 'OPS', additionalScopes: ['ENG', 'DES'] });
  assert.equal(api.issueTrackerBindingFor(linearConn, ['OPS'], []), null);
  assert.deepEqual(api.issueTrackerBoundScopes(linearConn, binding), ['OPS', 'ENG', 'DES']);
  assert.deepEqual(api.issueTrackerBoundScopes(linearConn, { tracker: 'linear', accountId: 'work', scope: 'ENG' }), ['ENG']);
  assert.deepEqual(api.issueTrackerBoundScopes({ ...linearConn, accountId: undefined }, binding), []);

  // isGitHostIssueTracker
  for (const tracker of ['github', 'gitlab', 'azure-devops', 'forgejo', 'tanstack-source', 'GitHub', ' gitlab ']) {
    assert.equal(api.isGitHostIssueTracker(tracker), true, `expected ${tracker} to be a git-host tracker`);
  }
  for (const tracker of ['linear', 'jira', '', '   ', 'shortcut', 'custom-tracker', undefined, null]) {
    assert.equal(api.isGitHostIssueTracker(tracker), false, `expected ${String(tracker)} not to be a git-host tracker`);
  }

  const flat = api.issueTrackerFlatAccounts({
    trackers: [{ ...linearConn, accountId: undefined }],
    accounts: [linearConn],
    bindings: { p1: { tracker: 'linear', scope: 'ENG', additionalScopes: [] } },
    accountBindings: { p2: binding }
  });
  assert.equal(flat.length, 2);
  const allB = api.issueTrackerAllBindings({
    trackers: [],
    accounts: [],
    bindings: { p1: { tracker: 'linear', scope: 'ENG', additionalScopes: [] } },
    accountBindings: { p2: binding }
  });
  assert.deepEqual(Object.keys(allB).sort(), ['p1', 'p2']);

  const opts = api.issueTrackerScopeOptions(linearConn, ['ENG', 'LEGACY']);
  assert.deepEqual(opts.map(o => [o.key, o.addable]), [['ENG', true], ['OPS', true], ['LEGACY', true]]);
  assert.ok(api.issueTrackerSummaryText(linearConn, 2).includes('2'));
  assert.ok(api.issueTrackerSummaryText({ ...linearConn, connected: false }, 0).includes('Personal API key'));

  // agent tasks & prompt
  const taskOpts = api.issueAgentTaskOptions(makeDetail());
  assert.deepEqual(taskOpts.map(o => o.task), ['solve', 'investigate', 'plan']);
  for (const task of ['solve', 'investigate', 'plan']) {
    const prompt = api.issueAgentPrompt(task, makeDetail({ scope: 'ENG', displayKey: 'ENG-42', title: 'Broken cache' }));
    assert.ok(prompt.includes('ENG-42'));
    assert.ok(prompt.includes('Broken cache'));
  }
});

test('error classification distinguishes authorization from issue domain errors without false positives', () => {
  // False-positive guards: IssueOperationError with Forbidden/permission wording is NOT an auth error!
  const notFoundForbiddenTitle = new wire.RpcFailure(
    'rpc failed', true, 'IssueOperationError', 'not-found', 'Forbidden issue title: Fix permission check'
  );
  assert.equal(api.isIssueAuthorizationError(notFoundForbiddenTitle), false);
  assert.equal(api.isIssueNotFoundError(notFoundForbiddenTitle), true);
  assert.ok(api.issueErrorMessage(notFoundForbiddenTitle).includes('未找到'));

  const readOnly = new wire.RpcFailure('rpc failed', true, 'IssueOperationError', 'read-only', 'Repository is read-only');
  assert.equal(api.isIssueAuthorizationError(readOnly), false);
  assert.equal(api.isIssueReadOnlyError(readOnly), true);
  assert.ok(api.issueErrorMessage(readOnly).includes('只读'));

  const rateLimited = new wire.RpcFailure('rpc failed', true, 'IssueOperationError', 'rate-limited', 'Too many requests');
  assert.equal(api.isIssueAuthorizationError(rateLimited), false);
  assert.equal(api.isIssueRateLimitedError(rateLimited), true);
  assert.ok(api.issueErrorMessage(rateLimited).includes('频率限制'));

  const unauthTracker = new wire.RpcFailure('rpc failed', true, 'IssueUnavailableError', 'unauthenticated', 'Missing gh auth');
  assert.equal(api.isIssueAuthorizationError(unauthTracker), false);
  assert.equal(api.isIssueUnavailableError(unauthTracker), true);
  assert.ok(api.issueErrorMessage(unauthTracker).includes('凭据'));

  const toolMissing = new wire.RpcFailure('rpc failed', true, 'IssueUnavailableError', 'tool-missing', 'gh not installed');
  assert.equal(api.isIssueUnavailableError(toolMissing), true);
  assert.ok(api.issueErrorMessage(toolMissing).includes('命令行工具'));

  const connErr = new wire.RpcFailure('rpc failed', true, 'IssueTrackerConnectionError', 'rejected', 'Forbidden by Linear API');
  assert.equal(api.isIssueAuthorizationError(connErr), false);
  assert.ok(api.issueErrorMessage(connErr).includes('凭据被拒绝'));

  const plainPermissionTitle = new Error('Could not parse issue: Fix permission dialog layout');
  assert.equal(api.isIssueAuthorizationError(plainPermissionTitle), false);

  // True positives for authorization errors:
  assert.equal(api.isIssueAuthorizationError(new wire.RpcFailure('rpc failed', true, 'EnvironmentAuthorizationError', 'missing-scope', 'Missing scope')), true);
  assert.equal(api.isIssueAuthorizationError({ _tag: 'Forbidden', message: 'Denied' }), true);
  assert.equal(api.isIssueAuthorizationError({ _tag: 'Unauthorized', message: 'Denied' }), true);
  assert.equal(api.isIssueAuthorizationError({ _tag: 'MissingScope', message: 'Need write scope' }), true);
  assert.ok(api.issueErrorMessage({ _tag: 'EnvironmentAuthorizationError', message: 'Forbidden' }).includes('权限'));
});

test('WorkspacePrefs migrates legacy files and persists issueSavedViews and homeReviewSubTab atomically', async () => {
  const legacy = {
    schemaVersion: 1,
    projectGroupingMode: 'repository',
    environmentFilter: '',
    projectFilterKey: '',
    threadSortOrder: 'updated_at',
    archivedSortOrder: 'newest'
  };
  const migrated = prefs.workspacePreferences(legacy);
  assert.deepEqual(migrated.issueSavedViews, []);
  assert.equal(migrated.homeReviewSubTab, 'pulls');
  assert.equal(prefs.workspacePreferences({ ...legacy, homeReviewSubTab: 'issues' }).homeReviewSubTab, 'issues');
  assert.equal(prefs.workspacePreferences({ ...legacy, homeReviewSubTab: 'future-tab' }).homeReviewSubTab, 'pulls');

  await prefs.prepareWorkspacePreferences('/synthetic');
  const savedSnapshots = [];
  prefs.workspacePrefsStore.save = async value => { savedSnapshots.push(value); };

  const view = {
    id: 'iv-1',
    name: 'Assigned Bugs',
    query: 'crash',
    state: 'open',
    involvement: 'assigned',
    sort: 'updated',
    labels: ['bug'],
    assignee: { login: 'alice', name: 'Alice' }
  };
  const afterSave = await prefs.saveIssueSavedView(view);
  assert.equal(afterSave.length, 1);
  assert.deepEqual(prefs.localIssueSavedViews(), [view]);

  await prefs.setHomeReviewSubTab('issues');
  assert.equal(prefs.workspacePrefs.homeReviewSubTab, 'issues');
  assert.equal(savedSnapshots.length, 2);
  assert.equal(savedSnapshots[1].homeReviewSubTab, 'issues');

  // Disk failure leaves in-memory state unchanged.
  prefs.workspacePrefsStore.save = async () => { throw new Error('disk full'); };
  await assert.rejects(prefs.setHomeReviewSubTab('pulls'), /disk full/);
  assert.equal(prefs.workspacePrefs.homeReviewSubTab, 'issues');
  await assert.rejects(prefs.deleteIssueSavedView('iv-1'), /disk full/);
  assert.equal(prefs.localIssueSavedViews().length, 1);
  await assert.rejects(prefs.setHomeReviewSubTab('invalid'), /无效/);

  prefs.workspacePrefsStore.save = async value => { savedSnapshots.push(value); };
  const afterDelete = await prefs.deleteIssueSavedView('iv-1');
  assert.deepEqual(afterDelete, []);
  assert.deepEqual(prefs.localIssueSavedViews(), []);
});

test('issueSessionIdentityKey handles unauthenticated inputs and detects identity/authorization changes', () => {
  assert.equal(api.ISSUE_SAVED_VIEWS_MAX, 32);
  assert.equal(api.issueSessionIdentityKey(undefined), '');
  assert.equal(api.issueSessionIdentityKey(null), '');
  assert.equal(api.issueSessionIdentityKey('session'), '');
  assert.equal(api.issueSessionIdentityKey(123), '');
  assert.equal(api.issueSessionIdentityKey([]), '');
  assert.equal(api.issueSessionIdentityKey({}), '');
  assert.equal(api.issueSessionIdentityKey({ authenticated: false, sessionId: 's-1' }), '');
  assert.equal(api.issueSessionIdentityKey({ authenticated: 'true', sessionId: 's-1' }), '');

  const base = {
    authenticated: true,
    sessionId: 'sess-1',
    subject: 'sub-1',
    userId: 'user-1',
    deviceId: 'dev-1',
    role: 'owner',
    permissions: ['source-control:write', 'orchestration:read'],
    scopes: ['orchestration:operate', 'orchestration:read']
  };
  const baseKey = api.issueSessionIdentityKey(base);
  assert.ok(baseKey.length > 0);

  // Order-insensitive permissions and scopes produce identical keys.
  assert.equal(
    api.issueSessionIdentityKey({
      ...base,
      permissions: ['orchestration:read', 'source-control:write', 'orchestration:read'],
      scopes: ['orchestration:read', 'orchestration:operate']
    }),
    baseKey
  );

  // Changing any identity or authorization field produces a distinct key.
  const variants = [
    { ...base, sessionId: 'sess-2' },
    { ...base, subject: 'sub-2' },
    { ...base, userId: 'user-2' },
    { ...base, deviceId: 'dev-2' },
    { ...base, role: 'guest' },
    { ...base, permissions: ['orchestration:read'] },
    { ...base, permissions: [] },
    { ...base, permissions: undefined },
    { ...base, scopes: ['orchestration:read'] },
    { ...base, scopes: [] },
    { ...base, scopes: undefined }
  ];
  const seen = new Set([baseKey]);
  for (const variant of variants) {
    const key = api.issueSessionIdentityKey(variant);
    assert.ok(key.length > 0);
    assert.notEqual(key, baseKey);
    seen.add(key);
  }
  assert.equal(seen.size, variants.length + 1);
});

test('issueSessionPrincipalKey and issueHasVerifiedSessionPrincipal require a verified non-empty principal identifier', () => {
  for (const invalid of [
    undefined,
    null,
    'session',
    123,
    [],
    {},
    { authenticated: false, sessionId: 's-1' },
    { authenticated: 'true', sessionId: 's-1' }
  ]) {
    assert.equal(api.issueSessionPrincipalKey(invalid), '');
    assert.equal(api.issueHasVerifiedSessionPrincipal(invalid), false);
  }

  // Authenticated session without principal IDs still has an identity key, but NOT a verified principal key.
  const withoutPrincipal = {
    authenticated: true,
    permissions: ['orchestration:read', 'source-control:write']
  };
  assert.ok(api.issueSessionIdentityKey(withoutPrincipal).length > 0);
  assert.equal(api.issueSessionPrincipalKey(withoutPrincipal), '');
  assert.equal(api.issueHasVerifiedSessionPrincipal(withoutPrincipal), false);

  const roleAndScopesOnly = {
    authenticated: true,
    role: 'owner',
    permissions: ['orchestration:read'],
    scopes: ['orchestration:read']
  };
  assert.ok(api.issueSessionIdentityKey(roleAndScopesOnly).length > 0);
  assert.equal(api.issueSessionPrincipalKey(roleAndScopesOnly), '');
  assert.equal(api.issueHasVerifiedSessionPrincipal(roleAndScopesOnly), false);

  // Whitespace-only or non-string principal IDs are not accepted as verified principals.
  const whitespaceSessionId = {
    authenticated: true,
    sessionId: '   ',
    permissions: ['orchestration:read', 'source-control:write']
  };
  assert.equal(api.issueSessionPrincipalKey(whitespaceSessionId), '');
  assert.equal(api.issueHasVerifiedSessionPrincipal(whitespaceSessionId), false);

  const allWhitespacePrincipals = {
    authenticated: true,
    sessionId: '',
    subject: '\t\n ',
    userId: '   ',
    deviceId: ' '
  };
  assert.equal(api.issueSessionPrincipalKey(allWhitespacePrincipals), '');
  assert.equal(api.issueHasVerifiedSessionPrincipal(allWhitespacePrincipals), false);

  const nonStringPrincipals = {
    authenticated: true,
    sessionId: 123,
    subject: true,
    userId: 456,
    deviceId: {}
  };
  assert.equal(api.issueSessionPrincipalKey(nonStringPrincipals), '');
  assert.equal(api.issueHasVerifiedSessionPrincipal(nonStringPrincipals), false);

  // Any single non-empty trimmed string principal (sessionId, subject, userId, deviceId) succeeds,
  // remains distinct across principals, and stays stable when only permissions/scopes/role change.
  const principalCases = [
    { authenticated: true, sessionId: 'sess-1', permissions: ['orchestration:read'] },
    { authenticated: true, sessionId: 'sess-2', permissions: ['orchestration:read'] },
    { authenticated: true, subject: 'sub-1', permissions: ['orchestration:read'] },
    { authenticated: true, userId: 'user-1', permissions: ['orchestration:read'] },
    { authenticated: true, deviceId: 'dev-1', permissions: ['orchestration:read'] },
    { authenticated: true, sessionId: 'same-id', permissions: ['orchestration:read'] },
    { authenticated: true, subject: 'same-id', permissions: ['orchestration:read'] },
    { authenticated: true, userId: 'same-id', permissions: ['orchestration:read'] },
    { authenticated: true, deviceId: 'same-id', permissions: ['orchestration:read'] }
  ];
  const keys = new Set();
  for (const sample of principalCases) {
    const key = api.issueSessionPrincipalKey(sample);
    assert.ok(key.length > 0);
    assert.equal(api.issueHasVerifiedSessionPrincipal(sample), true);
    keys.add(key);
  }
  assert.equal(keys.size, principalCases.length);

  // Trimmed principal and permission-downgraded principal match the same stable principal key,
  // while issueSessionIdentityKey changes when permissions change.
  const padded = { authenticated: true, sessionId: '  sess-1  ', permissions: ['orchestration:read', 'source-control:write'] };
  assert.equal(api.issueHasVerifiedSessionPrincipal(padded), true);
  assert.equal(api.issueSessionPrincipalKey(padded), api.issueSessionPrincipalKey(principalCases[0]));
  assert.notEqual(api.issueSessionIdentityKey(padded), api.issueSessionIdentityKey(principalCases[0]));
});

test('parseIssueSavedViews caps parsed entries at ISSUE_SAVED_VIEWS_MAX', () => {
  const raw = Array.from({ length: api.ISSUE_SAVED_VIEWS_MAX + 5 }, (_, i) => ({
    id: `view-${i + 1}`,
    name: `View ${i + 1}`,
    query: '',
    state: 'open',
    involvement: 'all',
    sort: 'updated',
    labels: [],
    assignee: null
  }));
  const parsed = api.parseIssueSavedViews(raw);
  assert.equal(parsed.length, api.ISSUE_SAVED_VIEWS_MAX);
  assert.equal(parsed[0].id, 'view-1');
  assert.equal(parsed[parsed.length - 1].id, `view-${api.ISSUE_SAVED_VIEWS_MAX}`);
});

test('parseIssueSavedViews preserves valid owners metadata and drops malformed owner entries', () => {
  const parsed = api.parseIssueSavedViews([
    {
      id: 'v-owned',
      name: 'Owned View',
      query: 'secret',
      state: 'open',
      involvement: 'all',
      sort: 'updated',
      labels: ['bug'],
      assignee: { login: 'alice', name: 'Alice' },
      owners: [
        { localId: 'loc-a', environmentId: 'env-a', principal: '[true,"s1","u1","",""]' },
        { localId: 'loc-a', environmentId: 'env-a', principal: '[true,"s1","u1","",""]' },
        { localId: 'loc-bad', environmentId: 'env-bad', principal: '' }
      ],
      queryOwners: [{ localId: 'loc-a', environmentId: 'env-a', principal: '[true,"s1","u1","",""]' }],
      labelOwners: {
        bug: [{ localId: 'loc-a', environmentId: 'env-a', principal: '[true,"s1","u1","",""]' }],
        unreferenced: [{ localId: 'loc-a', environmentId: 'env-a', principal: '[true,"s1","u1","",""]' }]
      },
      assigneeOwners: [{ localId: 'loc-a', environmentId: 'env-a', principal: '[true,"s1","u1","",""]' }]
    }
  ]);
  assert.equal(parsed.length, 1);
  assert.deepEqual(parsed[0].owners, [
    { localId: 'loc-a', environmentId: 'env-a', principal: '[true,"s1","u1","",""]' }
  ]);
  assert.deepEqual(parsed[0].queryOwners, parsed[0].owners);
  assert.deepEqual(parsed[0].labelOwners, [{ label: 'bug', owners: parsed[0].owners }]);
  assert.deepEqual(parsed[0].assigneeOwners, parsed[0].owners);
});

test('Batch 7B Round 16 P1 #1/#2: enrichVerifiedSessionAccess derives stable verified principals from real server tokens and cloud accounts; parseIssueSavedViews preserves nameOwners', () => {
  const b64u = (obj) => Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  const tokenA1 = `${b64u({ v: 1, kind: 'session', sid: 'sid-alpha', sub: 'pairing-link', jkt: 'thumb-1', iat: 100, exp: 200 })}.sigA1`;
  const tokenA2Renewed = `${b64u({ v: 1, kind: 'session', sid: 'sid-alpha', sub: 'pairing-link', jkt: 'thumb-1', iat: 300, exp: 400 })}.sigA2`;
  const tokenB = `${b64u({ v: 1, kind: 'session', sid: 'sid-beta', sub: 'pairing-link', jkt: 'thumb-2', iat: 100, exp: 200 })}.sigB`;

  // Exact upstream /api/auth/session AuthSessionState shape (no sessionId/subject/userId/deviceId).
  const rawServerSession = {
    authenticated: true,
    auth: { policy: 'loopback-and-pairing' },
    scopes: ['orchestration:read', 'source-control:write'],
    permissions: { 'orchestration:read': true, 'source-control:write': true },
    sessionMethod: 'dpop-access-token',
    expiresAt: '2026-12-31T00:00:00.000Z'
  };

  assert.equal(api.issueHasVerifiedSessionPrincipal(rawServerSession), false);

  const enrichedA1 = api.enrichVerifiedSessionAccess(rawServerSession, 'env-1', tokenA1, '');
  const enrichedA2 = api.enrichVerifiedSessionAccess(rawServerSession, 'env-1', tokenA2Renewed, '');
  const enrichedB = api.enrichVerifiedSessionAccess(rawServerSession, 'env-1', tokenB, '');
  assert.equal(api.issueHasVerifiedSessionPrincipal(enrichedA1), true);
  assert.equal(api.issueSessionPrincipalKey(enrichedA1), api.issueSessionPrincipalKey(enrichedA2));
  assert.notEqual(api.issueSessionPrincipalKey(enrichedA1), api.issueSessionPrincipalKey(enrichedB));
  assert.equal(enrichedA1.sessionId, 'sid-alpha');
  assert.equal(enrichedA1.subject, 'pairing-link');
  assert.equal(enrichedA1.deviceId, 'thumb-1');

  // T3 Connect cloud accountId takes priority and stays stable across relay token re-exchanges.
  const cloudA = api.enrichVerifiedSessionAccess(rawServerSession, 'env-1', tokenA1, 'acct-A');
  const cloudAReExchanged = api.enrichVerifiedSessionAccess(rawServerSession, 'env-1', tokenB, 'acct-A');
  const cloudB = api.enrichVerifiedSessionAccess(rawServerSession, 'env-1', tokenA1, 'acct-B');
  assert.equal(api.issueSessionPrincipalKey(cloudA), api.issueSessionPrincipalKey(cloudAReExchanged));
  assert.notEqual(api.issueSessionPrincipalKey(cloudA), api.issueSessionPrincipalKey(cloudB));

  // Opaque verified bearer token gets a one-way SHA-256 sessionId without leaking the raw token.
  const opaqueA = api.enrichVerifiedSessionAccess(rawServerSession, 'env-1', 'secret-opaque-token-A', '');
  const opaqueB = api.enrichVerifiedSessionAccess(rawServerSession, 'env-1', 'secret-opaque-token-B', '');
  assert.equal(api.issueHasVerifiedSessionPrincipal(opaqueA), true);
  assert.ok(opaqueA.sessionId.startsWith('tok:'));
  assert.equal(opaqueA.sessionId.includes('secret-opaque-token-A'), false);
  assert.notEqual(api.issueSessionPrincipalKey(opaqueA), api.issueSessionPrincipalKey(opaqueB));

  // Unauthenticated or empty credentials stay fail-closed.
  const unauth = api.enrichVerifiedSessionAccess({ authenticated: false }, 'env-1', tokenA1, 'acct-A');
  assert.equal(api.issueHasVerifiedSessionPrincipal(unauth), false);
  const noCreds = api.enrichVerifiedSessionAccess(rawServerSession, 'env-1', '', '');
  assert.equal(api.issueHasVerifiedSessionPrincipal(noCreds), false);

  // parseIssueSavedViews preserves nameOwners and isSystemGeneratedSavedViewName distinguishes defaults.
  const parsedWithNameOwners = api.parseIssueSavedViews([
    {
      id: 'v-named',
      name: 'My triage',
      query: '',
      state: 'open',
      involvement: 'all',
      sort: 'updated',
      labels: [],
      assignee: null,
      nameOwners: [{ localId: 'loc-a', environmentId: 'env-a', principal: api.issueSessionPrincipalKey(enrichedA1) }]
    }
  ]);
  assert.equal(parsedWithNameOwners.length, 1);
  assert.equal(parsedWithNameOwners[0].nameOwners.length, 1);
  assert.equal(api.isSystemGeneratedSavedViewName('视图 1'), true);
  assert.equal(api.isSystemGeneratedSavedViewName('视图 32'), true);
  assert.equal(api.isSystemGeneratedSavedViewName('指派给我的议题'), true);
  assert.equal(api.isSystemGeneratedSavedViewName('我创建的议题'), true);
  assert.equal(api.isSystemGeneratedSavedViewName('My triage'), false);
  assert.equal(api.isSystemGeneratedSavedViewName('视图 0'), false);
  assert.equal(api.isSystemGeneratedSavedViewName('视图 01'), false);
  assert.equal(api.isSystemGeneratedSavedViewName('视图 33'), false);
  assert.equal(api.isSystemGeneratedSavedViewName('视图 20261129'), false);
});

test('Batch 7B Round 19 P2 #4: pruneIssueSavedViewsForRemovedEnvironment frees 32-view quota for removed slot while preserving registered offline slots', async () => {
  await prefs.prepareWorkspacePreferences('/synthetic');
  prefs.workspacePrefsStore.save = async () => {};
  await prefs.pruneIssueSavedViews(() => false);
  const ownerA = [{ localId: 'loc-removed-a', environmentId: 'env-a', principal: '[true,"s-a","","",""]' }];
  const ownerB = [{ localId: 'loc-offline-b', environmentId: 'env-b', principal: '[true,"s-b","","",""]' }];

  // Fill 31 views for loc-removed-a + 1 view for registered offline loc-offline-b = 32 (cap)
  for (let i = 1; i <= 31; i += 1) {
    await prefs.saveIssueSavedView({
      id: `a-${i}`,
      name: `A View ${i}`,
      query: `qa-${i}`,
      state: 'open',
      involvement: 'all',
      sort: 'updated',
      labels: [],
      assignee: null,
      owners: ownerA,
      nameOwners: ownerA,
      queryOwners: ownerA
    });
  }
  await prefs.saveIssueSavedView({
    id: 'b-1',
    name: 'Offline B View',
    query: 'qb',
    state: 'open',
    involvement: 'all',
    sort: 'updated',
    labels: [],
    assignee: null,
    owners: ownerB,
    nameOwners: ownerB,
    queryOwners: ownerB
  });
  assert.equal(prefs.localIssueSavedViews().length, 32);

  // Explicitly removing loc-removed-a prunes all 31 of its views and preserves offline B's view
  const remaining = await prefs.pruneIssueSavedViewsForRemovedEnvironment('loc-removed-a');
  assert.deepEqual(remaining.map((v) => v.id), ['b-1']);

  // Re-added environment with fresh localId can immediately save a new view
  const ownerA2 = [{ localId: 'loc-new-a2', environmentId: 'env-a', principal: '[true,"s-a2","","",""]' }];
  const afterNew = await prefs.saveIssueSavedView({
    id: 'a2-1',
    name: 'Re-added A View',
    query: 'qa2',
    state: 'open',
    involvement: 'all',
    sort: 'updated',
    labels: [],
    assignee: null,
    owners: ownerA2,
    nameOwners: ownerA2,
    queryOwners: ownerA2
  });
  assert.deepEqual(afterNew.map((v) => v.id), ['b-1', 'a2-1']);
});

test('Batch 7B Round 20 P2 #2: Removing A then B sequentially frees 32 multi-owner [A, B] views while preserving offline C views', async () => {
  await prefs.prepareWorkspacePreferences('/synthetic');
  prefs.workspacePrefsStore.save = async () => {};
  await prefs.pruneIssueSavedViews(() => false);
  const ownersAB = [
    { localId: 'loc-a', environmentId: 'env-a', principal: '[true,"s-a","","",""]' },
    { localId: 'loc-b', environmentId: 'env-b', principal: '[true,"s-b","","",""]' }
  ];
  const ownerC = [{ localId: 'loc-c', environmentId: 'env-c', principal: '[true,"s-c","","",""]' }];

  for (let i = 1; i <= 31; i += 1) {
    await prefs.saveIssueSavedView({
      id: `ab-${i}`,
      name: `AB View ${i}`,
      query: `q-${i}`,
      state: 'open',
      involvement: 'all',
      sort: 'updated',
      labels: [],
      assignee: null,
      owners: ownersAB,
      nameOwners: ownersAB,
      queryOwners: ownersAB
    });
  }
  await prefs.saveIssueSavedView({
    id: 'c-1',
    name: 'Offline C View',
    query: 'qc',
    state: 'open',
    involvement: 'all',
    sort: 'updated',
    labels: [],
    assignee: null,
    owners: ownerC,
    nameOwners: ownerC,
    queryOwners: ownerC
  });
  assert.equal(prefs.localIssueSavedViews().length, 32);

  // Removing A while B and offline C remain registered keeps [A, B] views and C's view
  const afterRemoveA = await prefs.pruneIssueSavedViewsForRemovedEnvironment('loc-a', ['loc-b', 'loc-c']);
  assert.equal(afterRemoveA.length, 32);

  // Removing B while only offline C remains registered prunes all 31 [A, B] views and keeps C's view
  const afterRemoveB = await prefs.pruneIssueSavedViewsForRemovedEnvironment('loc-b', ['loc-c']);
  assert.deepEqual(afterRemoveB.map((v) => v.id), ['c-1']);
});

test('Batch 7B Round 21 P2 #2/#3: Removing A strips A from [A, B] owners so B replacement can clean up, and failed initial prefs load propagates from prune until readable', async () => {
  await prefs.prepareWorkspacePreferences('/synthetic');
  prefs.workspacePrefsStore.save = async () => {};
  await prefs.pruneIssueSavedViews(() => false);

  const ownersAB = [
    { localId: 'loc-a', environmentId: 'env-a', principal: '[true,"s-a","","",""]' },
    { localId: 'loc-b', environmentId: 'env-b', principal: '[true,"s-b","","",""]' }
  ];
  await prefs.saveIssueSavedView({
    id: 'shared-1',
    name: 'Shared AB',
    query: 'q-ab',
    state: 'open',
    involvement: 'all',
    sort: 'updated',
    labels: ['bug'],
    assignee: null,
    owners: ownersAB,
    nameOwners: ownersAB,
    queryOwners: ownersAB,
    labelOwners: [{ label: 'bug', owners: ownersAB }]
  });

  // P2 #2: Removing A strips loc-a from owners/nameOwners/queryOwners/labelOwners, leaving only loc-b
  const afterStrip = await prefs.pruneIssueSavedViewsForRemovedEnvironment('loc-a', ['loc-b']);
  assert.equal(afterStrip.length, 1);
  assert.deepEqual(afterStrip[0].owners.map((o) => o.localId), ['loc-b']);
  assert.deepEqual(afterStrip[0].nameOwners.map((o) => o.localId), ['loc-b']);
  assert.deepEqual(afterStrip[0].queryOwners.map((o) => o.localId), ['loc-b']);
  assert.deepEqual(api.findIssueSavedViewLabelOwners(afterStrip[0].labelOwners, 'bug').map((o) => o.localId), ['loc-b']);

  // P2 #3: Simulate transient read failure at prepareWorkspacePreferences -> prune MUST retry load and propagate error instead of succeeding on empty defaults
  const savedOnDisk = prefs.workspacePreferences({
    ...prefs.workspacePrefs,
    issueSavedViews: [
      {
        id: 'disk-only-a',
        name: 'Disk View A',
        query: 'q',
        state: 'open',
        involvement: 'all',
        sort: 'updated',
        labels: [],
        assignee: null,
        owners: [{ localId: 'loc-a', environmentId: 'env-a', principal: '[true,"s-a","","",""]' }],
        nameOwners: [{ localId: 'loc-a', environmentId: 'env-a', principal: '[true,"s-a","","",""]' }]
      }
    ]
  });
  let loadFailCount = 2;
  const origProtoLoad = prefs.WorkspacePrefsStore.prototype.load;
  prefs.WorkspacePrefsStore.prototype.load = async function () {
    if (loadFailCount > 0) {
      loadFailCount -= 1;
      throw new Error('R3 偏好记录不可读或损坏，已使用默认值');
    }
    return structuredClone(savedOnDisk);
  };
  try {
    await prefs.prepareWorkspacePreferences('/synthetic-fail');
    prefs.workspacePrefsStore.save = async () => {};
    // Still failing on retry -> must reject so tombstone is NOT consumed
    await assert.rejects(
      () => prefs.pruneIssueSavedViewsForRemovedEnvironment('loc-a', []),
      /偏好记录不可读/
    );
    // Next retry succeeds -> loads disk-only-a and prunes it!
    const pruned = await prefs.pruneIssueSavedViewsForRemovedEnvironment('loc-a', []);
    assert.deepEqual(pruned, []);
  } finally {
    prefs.WorkspacePrefsStore.prototype.load = origProtoLoad;
  }
});

test('Batch 7B Round 22 P1 #2 & P2 #3/#4: saveIssueSavedView rejects owner loss on oversized principal, setHomeReviewSubTab reloads before write after transient read failure, and cold-start prune loads from filesDir', async () => {
  await prefs.prepareWorkspacePreferences('/synthetic');
  let diskSnapshot = prefs.workspacePreferences({
    ...prefs.workspacePrefs,
    issueSavedViews: [
      {
        id: 'view-a',
        name: 'View A',
        query: 'qa',
        state: 'open',
        involvement: 'all',
        sort: 'updated',
        labels: [],
        assignee: null,
        owners: [{ localId: 'loc-a', environmentId: 'env-a', principal: '[true,"s-a","","",""]' }],
        nameOwners: [{ localId: 'loc-a', environmentId: 'env-a', principal: '[true,"s-a","","",""]' }]
      },
      {
        id: 'view-b',
        name: 'View B',
        query: 'qb',
        state: 'open',
        involvement: 'all',
        sort: 'updated',
        labels: [],
        assignee: null,
        owners: [{ localId: 'loc-b', environmentId: 'env-b', principal: '[true,"s-b","","",""]' }],
        nameOwners: [{ localId: 'loc-b', environmentId: 'env-b', principal: '[true,"s-b","","",""]' }]
      }
    ]
  });

  // P1 #2: Oversized (>512 chars) queryOwners principal must reject save instead of broadening query to view.owners
  prefs.workspacePrefsStore.save = async (v) => { diskSnapshot = structuredClone(v); };
  await assert.rejects(
    () => prefs.saveIssueSavedView({
      id: 'oversized-query-owner',
      name: '视图 1',
      query: 'secret-b-query',
      state: 'open',
      involvement: 'all',
      sort: 'updated',
      labels: [],
      assignee: null,
      owners: [{ localId: 'loc-a', environmentId: 'env-a', principal: '[true,"s-a","","",""]' }],
      queryOwners: [{ localId: 'loc-b', environmentId: 'env-b', principal: 'x'.repeat(600) }]
    }),
    /归属信息无效/
  );

  // P2 #3: Fail initial read once, restore storage, switch tab to issues, then remove A -> B MUST survive!
  let failOnce = true;
  const origLoad = prefs.WorkspacePrefsStore.prototype.load;
  const origSave = prefs.WorkspacePrefsStore.prototype.save;
  prefs.WorkspacePrefsStore.prototype.load = async function () {
    if (failOnce) {
      failOnce = false;
      throw new Error('transient read error');
    }
    return structuredClone(diskSnapshot);
  };
  prefs.WorkspacePrefsStore.prototype.save = async function (v) {
    diskSnapshot = structuredClone(v);
  };
  try {
    await prefs.prepareWorkspacePreferences('/synthetic-r22');
    await prefs.setHomeReviewSubTab('issues');
    const afterRemoveA = await prefs.pruneIssueSavedViewsForRemovedEnvironment('loc-a', ['loc-b']);
    assert.deepEqual(afterRemoveA.map((v) => v.id), ['view-b'], 'switching review tab after transient read failure must not erase B views');
    assert.deepEqual(diskSnapshot.issueSavedViews.map((v) => v.id), ['view-b']);

    // P2 #4: Cold-start prune with filesDir before prepareWorkspacePreferences initializes store & prunes disk
    const freshPrefs = await import(data(compile(prefsSource) + '\n//' + Math.random()));
    freshPrefs.WorkspacePrefsStore.prototype.load = async () => structuredClone(diskSnapshot);
    freshPrefs.WorkspacePrefsStore.prototype.save = async (v) => { diskSnapshot = structuredClone(v); };
    const afterColdPrune = await freshPrefs.pruneIssueSavedViewsForRemovedEnvironment('loc-b', [], '/synthetic-cold');
    assert.deepEqual(afterColdPrune, []);
    assert.deepEqual(diskSnapshot.issueSavedViews, []);
  } finally {
    prefs.WorkspacePrefsStore.prototype.load = origLoad;
    prefs.WorkspacePrefsStore.prototype.save = origSave;
  }
});

test('Batch 7B Round 23 P1 #1 & P2 #2/#3: __proto__ label preserves sole owner across JSON round-trip, setCodeFontSize reloads after transient failure without erasing views, and concurrent prune+tab writes serialize cleanly', async () => {
  const ownerA = { localId: 'loc-a', environmentId: 'env-a', principal: '[true,"s-a","","",""]' };
  const ownerB = { localId: 'loc-b', environmentId: 'env-b', principal: '[true,"s-b","","",""]' };

  // P1 #1: __proto__ label owned solely by B survives JSON round-trip without falling back to [A, B]
  const rawView = {
    id: 'proto-view',
    name: 'Proto View',
    query: '',
    state: 'open',
    involvement: 'all',
    sort: 'updated',
    labels: ['__proto__'],
    assignee: null,
    owners: [ownerA, ownerB],
    nameOwners: [ownerA, ownerB],
    labelOwners: [{ label: '__proto__', owners: [ownerB] }]
  };
  const roundTripped = api.parseIssueSavedViews(JSON.parse(JSON.stringify([rawView])));
  assert.equal(roundTripped.length, 1);
  assert.deepEqual(roundTripped[0].labels, ['__proto__']);
  assert.deepEqual(api.findIssueSavedViewLabelOwners(roundTripped[0].labelOwners, '__proto__'), [ownerB]);

  // P2 #2: Transient startup read failure followed by setCodeFontSize(17) preserves existing saved view
  let diskSnapshot = prefs.workspacePreferences({
    ...prefs.defaultWorkspacePreferences(),
    issueSavedViews: [
      {
        id: 'view-b-only',
        name: 'View B',
        query: 'qb',
        state: 'open',
        involvement: 'all',
        sort: 'updated',
        labels: [],
        assignee: null,
        owners: [ownerB],
        nameOwners: [ownerB]
      }
    ]
  });
  let failOnce = true;
  const origLoad = prefs.WorkspacePrefsStore.prototype.load;
  const origSave = prefs.WorkspacePrefsStore.prototype.save;
  prefs.WorkspacePrefsStore.prototype.load = async function () {
    if (failOnce) {
      failOnce = false;
      throw new Error('transient startup read error');
    }
    return structuredClone(diskSnapshot);
  };
  prefs.WorkspacePrefsStore.prototype.save = async function (v) {
    // Yield a microtask so concurrent writers would race if not serialized
    await new Promise((r) => setTimeout(r, 15));
    diskSnapshot = structuredClone(v);
  };
  try {
    await prefs.prepareWorkspacePreferences('/synthetic-r23');
    await prefs.setCodeFontSize(17);
    assert.equal(diskSnapshot.codeFontSize, 17);
    assert.deepEqual(diskSnapshot.issueSavedViews.map((v) => v.id), ['view-b-only'], 'setCodeFontSize must not erase saved views after transient startup read failure');

    // P2 #3: Concurrent pruneIssueSavedViewsForRemovedEnvironment + setHomeReviewSubTab serialize cleanly
    const p1 = prefs.pruneIssueSavedViewsForRemovedEnvironment('loc-b', []);
    const p2 = prefs.setHomeReviewSubTab('issues');
    await Promise.all([p1, p2]);
    assert.deepEqual(prefs.localIssueSavedViews(), []);
    assert.equal(prefs.workspacePrefs.homeReviewSubTab, 'issues');
    assert.deepEqual(diskSnapshot.issueSavedViews, [], 'concurrent tab write must not restore removed environment views on disk');
    assert.equal(diskSnapshot.homeReviewSubTab, 'issues');
  } finally {
    prefs.WorkspacePrefsStore.prototype.load = origLoad;
    prefs.WorkspacePrefsStore.prototype.save = origSave;
  }
});

test('Batch 7B Round 24 P1 #1 & P2 #2/#3: legacy __proto__ without explicit owners is dropped, patched saveWorkspacePreferences persists after transient startup read failure, and retry republishes AppStorage display prefs', async () => {
  const ownerA = { localId: 'loc-a', environmentId: 'env-a', principal: '[true,"s-a","","",""]' };
  const ownerB = { localId: 'loc-b', environmentId: 'env-b', principal: '[true,"s-b","","",""]' };

  // P1 #1: legacy object labelOwners where JSON dropped "__proto__" must drop unowned "__proto__" label
  const legacyRaw = JSON.parse(JSON.stringify([{
    id: 'legacy-proto',
    name: 'Legacy Proto',
    query: '',
    state: 'open',
    involvement: 'all',
    sort: 'updated',
    labels: ['bug', '__proto__'],
    assignee: null,
    owners: [ownerA, ownerB],
    nameOwners: [ownerA, ownerB],
    labelOwners: { bug: [ownerA] }
  }]));
  const parsedLegacy = api.parseIssueSavedViews(legacyRaw);
  assert.equal(parsedLegacy.length, 1);
  assert.deepEqual(parsedLegacy[0].labels, ['bug']);
  assert.deepEqual(api.findIssueSavedViewLabelOwners(parsedLegacy[0].labelOwners, 'bug'), [ownerA]);
  assert.equal(api.findIssueSavedViewLabelOwners(parsedLegacy[0].labelOwners, '__proto__'), undefined);

  // P2 #2 & P2 #3: after transient startup read failure, saveWorkspacePreferences(patch) reloads disk prefs,
  // republishes AppStorage display prefs (codeFontSize, codeWordBreak, pullRequestHideTestFiles), and persists patch
  let diskSnapshot = prefs.workspacePreferences({
    ...prefs.defaultWorkspacePreferences(),
    codeFontSize: 16,
    codeWordBreak: true,
    pullRequestHideTestFiles: true,
    issueSavedViews: [
      {
        id: 'view-b-only',
        name: 'View B',
        query: 'qb',
        state: 'open',
        involvement: 'all',
        sort: 'updated',
        labels: [],
        assignee: null,
        owners: [ownerB],
        nameOwners: [ownerB]
      }
    ]
  });
  let failOnce = true;
  let saveResolved;
  const savedPromise = new Promise((resolve) => { saveResolved = resolve; });
  const origLoad = prefs.WorkspacePrefsStore.prototype.load;
  const origSave = prefs.WorkspacePrefsStore.prototype.save;
  prefs.WorkspacePrefsStore.prototype.load = async function () {
    if (failOnce) {
      failOnce = false;
      throw new Error('transient startup read error');
    }
    return structuredClone(diskSnapshot);
  };
  prefs.WorkspacePrefsStore.prototype.save = async function (v) {
    diskSnapshot = structuredClone(v);
    saveResolved();
  };
  try {
    await prefs.prepareWorkspacePreferences('/synthetic-r24');
    // Startup failed, so AppStorage currently has defaults
    assert.equal(published.get('t3CodeFontSize'), prefs.DEFAULT_CODE_FONT_SIZE);
    assert.equal(published.get('t3CodeWordBreak'), false);
    assert.equal(published.get('t3HideTestFiles'), false);

    // Home-screen preference change via saveWorkspacePreferences(patch) must reload, republish AppStorage, and save
    prefs.workspacePrefs.threadSortOrder = 'created_at';
    prefs.saveWorkspacePreferences({ threadSortOrder: 'created_at' });
    await savedPromise;
    await new Promise(setImmediate);

    assert.equal(diskSnapshot.threadSortOrder, 'created_at', 'patched home-screen pref must persist after transient read failure');
    assert.deepEqual(diskSnapshot.issueSavedViews.map((v) => v.id), ['view-b-only'], 'persisted saved views must survive reload + patch');
    assert.equal(prefs.workspacePrefs.threadSortOrder, 'created_at');
    assert.equal(published.get('t3CodeFontSize'), 16, 'AppStorage t3CodeFontSize must republish on retry load');
    assert.equal(published.get('t3CodeWordBreak'), true, 'AppStorage t3CodeWordBreak must republish on retry load');
    assert.equal(published.get('t3HideTestFiles'), true, 'AppStorage t3HideTestFiles must republish on retry load');
  } finally {
    prefs.WorkspacePrefsStore.prototype.load = origLoad;
    prefs.WorkspacePrefsStore.prototype.save = origSave;
  }
});

test('M7 IssuesPanel: provenance-checked cache lookup matches tracker/scope/key case-insensitively via issueIdentityKey while preserving displayKey and provenance guards', async () => {
  const panelSource = await readFile(
    new URL('../entry/src/main/ets/components/IssuesPanel.ets', import.meta.url),
    'utf8'
  );
  assert.ok(panelSource.includes('issueIdentityKey'), 'IssuesPanel.ets must import and use issueIdentityKey');

  const controllerSlice = panelSource.slice(
    panelSource.indexOf('export class IssuesPanelController'),
    panelSource.indexOf('export interface IssueOpenTarget')
  ).replace(/\bexport\s+class\s+/g, 'class ');
  const helperSlice = panelSource.slice(
    panelSource.indexOf('const STATE_OPTIONS'),
    panelSource.indexOf('@Component\nexport struct IssuesPanel')
  );
  const methodsSlice = panelSource.slice(
    panelSource.indexOf('  aboutToAppear(): void'),
    panelSource.indexOf('  @Builder\n')
  );
  const compiled = compile(
    controllerSlice + '\n' + helperSlice + '\nreturn class { ' + methodsSlice + ' };'
  );

  const buildHarness = (injectIdentityKey) => {
    const paramNames = [
      'filterIssueEntriesFallback',
      'findIssueSavedViewLabelOwners',
      'hasIssueCursors',
      'isIssueAuthorizationError',
      'isIssueUnavailableError',
      'isSystemGeneratedSavedViewName',
      'ISSUE_CREATE_MAX_BODY',
      'ISSUE_CREATE_MAX_TITLE',
      'ISSUE_LIST_DEFAULT_LIMIT',
      'ISSUE_LIST_MAX_LABELS',
      'ISSUE_SAVED_VIEW_MAX_NAME',
      'issueAssigneesAfterPicks',
      'issueDisplayScopeKey',
      'issueErrorMessage',
      ...(injectIdentityKey ? ['issueIdentityKey'] : []),
      'issueRowIdentity',
      'issueSafeWebUrl',
      'issueSavedViewMatches',
      'issueSessionIdentityKey',
      'issueSessionPrincipalKey',
      'issueStatusPresentation',
      'mergeIssueCandidates',
      'mergeIssueEntries',
      'tagIssueEntries',
      'relativeTime',
      'pullRequestProjectChoices',
      'configEnvironmentId',
      'deleteIssueSavedView',
      'localIssueSavedViews',
      'pruneIssueSavedViews',
      'saveIssueSavedView',
      'subscribeWorkspacePrefs'
    ];
    const paramValues = [
      api.filterIssueEntriesFallback,
      api.findIssueSavedViewLabelOwners,
      api.hasIssueCursors,
      api.isIssueAuthorizationError,
      api.isIssueUnavailableError,
      api.isSystemGeneratedSavedViewName,
      api.ISSUE_CREATE_MAX_BODY,
      api.ISSUE_CREATE_MAX_TITLE,
      api.ISSUE_LIST_DEFAULT_LIMIT,
      api.ISSUE_LIST_MAX_LABELS,
      api.ISSUE_SAVED_VIEW_MAX_NAME,
      api.issueAssigneesAfterPicks,
      api.issueDisplayScopeKey,
      api.issueErrorMessage,
      ...(injectIdentityKey ? [api.issueIdentityKey] : []),
      api.issueRowIdentity,
      api.issueSafeWebUrl,
      api.issueSavedViewMatches,
      api.issueSessionIdentityKey,
      api.issueSessionPrincipalKey,
      api.issueStatusPresentation,
      api.mergeIssueCandidates,
      api.mergeIssueEntries,
      api.tagIssueEntries,
      () => '刚刚',
      () => [],
      wire.configEnvironmentId,
      async () => [],
      () => [],
      async () => [],
      async () => [],
      () => () => {}
    ];
    return new Function(...paramNames, compiled)(...paramValues);
  };

  for (const injectIdentityKey of [true, false]) {
    const Panel = buildHarness(injectIdentityKey);
    const sessionAccess = { authenticated: true, sessionId: 'sess-a', userId: 'u-a', permissions: ['orchestration:read'] };
    const sessionSig = api.issueSessionIdentityKey(sessionAccess);
    const conn = {
      ready: true,
      config: { environment: { environmentId: 'env-1' } },
      sessionAccess,
      generationValue: () => 7,
      currentEnvironmentId: () => 'env-1',
      supportsIssues: () => true,
      canScope: (s) => s === 'orchestration:read'
    };
    const cachedEng1 = makeEntry({
      tracker: 'linear',
      host: 'Linear.App',
      scope: 'ENG',
      key: 'ENG-1',
      displayKey: 'ENG-1',
      title: 'Cached ENG-1 Detail',
      url: 'https://linear.app/acme/issue/ENG-1/cached',
      projectId: 'proj-1',
      projectTitle: 'Acme',
      localId: 'loc-1',
      environmentId: 'env-1',
      environmentLabel: 'Mac'
    });
    const consumedNonces = [];
    const panel = Object.assign(new Panel(), {
      alive: true,
      connection: conn,
      environments: [{ localId: 'loc-1', label: 'Mac', environmentId: 'env-1', enabled: true }],
      projects: [{ key: 'loc-1::proj-1', localId: 'loc-1', environmentId: 'env-1', environmentLabel: 'Mac', id: 'proj-1', label: 'Acme' }],
      activeLocalId: 'loc-1',
      connectionFor: (id) => (id === 'loc-1' ? conn : undefined),
      projectId: '',
      projectLabel: '',
      openTarget: undefined,
      lastOpenTargetNonce: 0,
      onConsumeOpenTarget: (n) => consumedNonces.push(n),
      onDetailChange: () => {},
      onDetailNavigate: () => {},
      onStatus: () => {},
      error: '',
      filterSheetOpen: false,
      creating: false,
      createSheetInstanceId: 0,
      createSubmitSeq: 0,
      createSubmitting: false,
      detailStack: [],
      detailNavNonce: 0,
      listNeedsRefreshOnDetailClose: false,
      listStaleWhileDetailOpen: false,
      selected: undefined,
      selectedInitialSummary: undefined,
      selectedInitialSummaryOwner: undefined,
      stateFilter: 'open',
      involvementFilter: 'all',
      sortOrder: 'updated',
      query: '',
      requestedQuery: '',
      labelFilters: [],
      assigneeFilter: null,
      selectedEnvLocalId: '',
      selectedProjectKey: '',
      savedViews: [],
      activeSavedViewId: '',
      saveViewName: '',
      filterAssigneeSearchQuery: '',
      entries: [cachedEng1],
      entriesByTarget: new Map([['loc-1', [cachedEng1]]]),
      cursorsByTarget: new Map(),
      trackersByTarget: new Map(),
      errorsByTarget: new Map(),
      scopesByTarget: new Map(),
      targetLocalByKey: new Map([['loc-1', 'loc-1']]),
      targetMetaByKey: new Map([[
        'loc-1',
        {
          localId: 'loc-1',
          environmentId: 'env-1',
          clientEnvironmentId: 'env-1',
          generation: 7,
          sessionSig,
          sessionRef: sessionAccess,
          projectId: '',
          appliedQuery: false,
          appliedLabels: false,
          appliedAssignee: false
        }
      ]]),
      lastLoadedTargetSessionRefs: new Map(),
      inFlightListTargetSessionRefs: new Map(),
      envFilterCandidates: new Map(),
      createKnownAssignees: new Map(),
      queryOwnerTargets: [],
      submittedQueryOwnerTargets: [],
      labelOwnersByName: new Map(),
      assigneeFilterOwnerTargets: [],
      saveViewNameOwnerTargets: [],
      panelSessionTargets: [],
      filterCandidatesError: '',
      filterCandidatesErrorOwners: [],
      filterAssigneeSearchOwners: [],
      filterAssigneeSearchOwnerTargets: [],
      filterCandidateLabelOwners: new Map(),
      filterCandidateAssigneeOwners: new Map(),
      filterCandidatesPurgedSinceOpen: false,
      filterCandidatesSeq: 0,
      filterAssigneeSearchSeq: 0,
      lastFilterScopesSig: '',
      filterCandidatesLoading: false,
      syncViewState: () => {},
      notifyDetailVisibility: () => {}
    });

    // 1. Direct lookup with lowercase/mixed-case deep-link variant hits cached ENG-1 with full provenance
    const hit = panel.findCachedEntryWithProvenance('loc-1', 'env-1', 'proj-1', 'LINEAR', 'eng', 'eng-1', 'linear.app');
    assert.ok(hit !== undefined, `injectIdentityKey=${injectIdentityKey}: eng-1 must hit cached ENG-1`);
    assert.equal(hit.entry.key, 'ENG-1');
    assert.equal(hit.entry.displayKey, 'ENG-1', 'original canonical displayKey must be preserved');
    assert.equal(hit.entry.title, 'Cached ENG-1 Detail');
    assert.equal(hit.owner.environmentId, 'env-1');
    assert.equal(hit.owner.generation, 7);
    assert.equal(hit.owner.sessionSig, sessionSig);

    // 2. Deep-link openTargetChanged with lowercase eng-1 opens cached ENG-1 entry & initialSummaryOwner
    panel.openTarget = {
      localId: 'loc-1',
      environmentId: 'env-1',
      projectId: 'proj-1',
      tracker: 'Linear',
      host: 'linear.app',
      scope: 'eng',
      key: 'eng-1',
      nonce: 11
    };
    panel.openTargetChanged();
    assert.deepEqual(consumedNonces, [11]);
    assert.equal(panel.selected?.displayKey, 'ENG-1');
    assert.equal(panel.selected?.title, 'Cached ENG-1 Detail');
    assert.equal(panel.selectedInitialSummary, cachedEng1);
    assert.equal(panel.selectedInitialSummaryOwner?.generation, 7);

    // 3. Navigating from ENG-1 to another referenced issue and back via handleDetailBack restores cached ENG-1
    // even when the stacked locator carries lowercase eng-1 / eng / LINEAR
    panel.detailStack = [{
      localId: 'loc-1',
      environmentId: 'env-1',
      environmentLabel: 'Mac',
      projectId: 'proj-1',
      tracker: 'LINEAR',
      host: 'linear.app',
      scope: 'eng',
      key: 'eng-1',
      displayKey: 'eng-1'
    }];
    panel.selected = makeEntry({ key: 'ENG-2', displayKey: 'ENG-2', title: 'Other' });
    panel.selectedInitialSummary = undefined;
    panel.selectedInitialSummaryOwner = undefined;
    panel.handleDetailBack();
    assert.equal(panel.selected?.displayKey, 'ENG-1');
    assert.equal(panel.selectedInitialSummary, cachedEng1);
    assert.equal(panel.selectedInitialSummaryOwner?.environmentId, 'env-1');

    // 4. Provenance & boundary checks remain fail-closed
    assert.equal(panel.findCachedEntryWithProvenance('loc-other', 'env-1', 'proj-1', 'linear', 'eng', 'eng-1', 'linear.app'), undefined);
    assert.equal(panel.findCachedEntryWithProvenance('loc-1', 'env-other', 'proj-1', 'linear', 'eng', 'eng-1', 'linear.app'), undefined);
    assert.equal(panel.findCachedEntryWithProvenance('loc-1', 'env-1', 'proj-other', 'linear', 'eng', 'eng-1', 'linear.app'), undefined);
    assert.equal(panel.findCachedEntryWithProvenance('loc-1', 'env-1', 'proj-1', 'linear', 'eng', 'eng-1', 'other.app'), undefined);
    assert.equal(panel.findCachedEntryWithProvenance('loc-1', 'env-1', 'proj-1', 'linear', 'eng', 'eng-1', ''), undefined);

    // Switched account/session invalidates cached provenance match
    conn.sessionAccess = { authenticated: true, sessionId: 'sess-b', userId: 'u-b', permissions: ['orchestration:read'] };
    assert.equal(
      panel.findCachedEntryWithProvenance('loc-1', 'env-1', 'proj-1', 'linear', 'eng', 'eng-1', 'linear.app'),
      undefined,
      'cache lookup must fail closed when session/account provenance changes'
    );
  }
});
