import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compile, data } from './load-core.mjs';
import { RpcClient, RpcFailure, inspectFailureReason } from '../entry/src/main/ets/protocol/Wire.ts';

const worktreeSource = (await readFile(new URL('../entry/src/main/ets/protocol/WorktreeSettings.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url).href));
const layout = await import(data(compile(worktreeSource)));

test('Wire.inspectFailureReason and RpcClient extract detail from TaskFolderError', async () => {
  const detailText = 'This repository defines t3.json worktreeLayout commands that nobody has approved yet.';
  const inspected = inspectFailureReason({
    _tag: 'Fail',
    error: {
      _tag: 'TaskFolderError',
      operation: 'create',
      detail: '  ' + detailText + '  '
    }
  });
  assert.equal(inspected.tag, 'TaskFolderError');
  assert.equal(inspected.message, detailText);

  // Explicit non-empty message still takes precedence over detail
  const withBoth = inspectFailureReason({
    _tag: 'Fail',
    error: {
      _tag: 'TaskFolderError',
      message: 'primary message',
      detail: 'fallback detail'
    }
  });
  assert.equal(withBoth.message, 'primary message');

  // Detail is capped at 512 chars
  const longDetail = 'x'.repeat(700);
  assert.equal(inspectFailureReason({
    _tag: 'Fail',
    error: { _tag: 'TaskFolderError', detail: longDetail }
  }).message.length, 512);

  // End-to-end RpcClient surfaces TaskFolderError.detail in RpcFailure.errorMessage
  const sent = [];
  const rpc = new RpcClient({ send: async frame => { sent.push(JSON.parse(frame)); } });
  const pending = rpc.request('orchestration.launchThread', {});
  const requestId = sent[0].id;
  rpc.receive(JSON.stringify({
    _tag: 'Exit',
    requestId,
    exit: {
      _tag: 'Failure',
      cause: {
        reasons: [{
          _tag: 'Fail',
          error: {
            _tag: 'TaskFolderError',
            operation: 'create',
            detail: detailText
          }
        }]
      }
    }
  }));
  await assert.rejects(
    pending,
    err => err instanceof RpcFailure && err.known && err.errorTag === 'TaskFolderError' && err.errorMessage === detailText
  );
});

test('worktreeLayoutPolicy, parseWorktreeLayoutCommands and worktreeLayoutBlockMessage enforce policy and approval', () => {
  assert.deepEqual(layout.worktreeLayoutPolicy(undefined), { allowed: true, organization: '组织' });
  assert.deepEqual(
    layout.worktreeLayoutPolicy({ managedPolicy: { organization: 'Acme Corp', limits: { worktreeLayoutCommands: false } } }),
    { allowed: false, organization: 'Acme Corp' }
  );
  assert.deepEqual(
    layout.worktreeLayoutPolicy({ managedPolicy: { organization: '   ', limits: { worktreeLayoutCommands: false } } }),
    { allowed: false, organization: '组织' }
  );
  assert.deepEqual(
    layout.worktreeLayoutPolicy({ managedPolicy: { organization: 'Acme Corp', limits: { worktreeLayoutCommands: true } } }),
    { allowed: true, organization: 'Acme Corp' }
  );

  const parsed = layout.parseWorktreeLayoutCommands({
    commands: [
      { kind: 'create', command: 'pnpm install', approved: false },
      { kind: 'remove', command: 'rm -rf .cache', approved: true },
      { kind: '', command: 'echo ok' },
      { kind: 'create', command: '   ', approved: true },
      null
    ]
  });
  assert.deepEqual(parsed, [
    { kind: 'create', command: 'pnpm install', approved: false },
    { kind: 'remove', command: 'rm -rf .cache', approved: true },
    { kind: 'command', command: 'echo ok', approved: false }
  ]);
  assert.deepEqual(layout.parseWorktreeLayoutCommands({}), []);
  assert.deepEqual(layout.parseWorktreeLayoutCommands(undefined), []);

  const disabledConfig = { managedPolicy: { organization: 'Acme Corp', limits: { worktreeLayoutCommands: false } } };
  const allowedConfig = { managedPolicy: { organization: 'Acme Corp', limits: { worktreeLayoutCommands: true } } };

  // Empty commands never block, even when org policy disables layout commands
  assert.equal(layout.worktreeLayoutBlockMessage([], disabledConfig), '');

  // Only remove command (no create) never blocks launch, even with org policy disabled
  const onlyRemoveCommands = [{ kind: 'remove', command: 'rm -rf .cache', approved: false }];
  assert.equal(layout.worktreeLayoutBlockMessage(onlyRemoveCommands, disabledConfig), '');
  assert.equal(layout.worktreeLayoutBlockMessage(onlyRemoveCommands, allowedConfig), '');

  // Approved create + unapproved remove -> launch allowed
  const approvedCreateUnapprovedRemove = [
    { kind: 'create', command: 'pnpm install', approved: true },
    { kind: 'remove', command: 'rm -rf .cache', approved: false }
  ];
  assert.equal(layout.worktreeLayoutBlockMessage(approvedCreateUnapprovedRemove, allowedConfig), '');

  // Org policy disabled blocks create commands (even approved ones)
  const approvedCreateCommands = [{ kind: 'create', command: 'pnpm install', approved: true }];
  assert.equal(
    layout.worktreeLayoutBlockMessage(approvedCreateCommands, disabledConfig),
    'Acme Corp 的组织策略已禁用项目工作树布局命令（t3.json worktreeLayout）。请改用当前工作区启动，或联系管理员调整策略。'
  );

  // Policy allowed + all create commands approved -> no block
  assert.equal(layout.worktreeLayoutBlockMessage(approvedCreateCommands, allowedConfig), '');

  // Policy allowed + any unapproved create command -> approval guidance
  const unapprovedCreateCommands = [
    { kind: 'create', command: 'pnpm install', approved: true },
    { kind: 'create', command: './scripts/init.sh', approved: false }
  ];
  assert.equal(
    layout.worktreeLayoutBlockMessage(unapprovedCreateCommands, allowedConfig),
    '此项目在 t3.json 中配置了尚未批准的工作树布局命令。请在 T3 Code 桌面端或网页端的项目设置（工作树布局）中审阅并批准后再创建工作树，或改用当前工作区启动。'
  );
});

test('formatWorktreeLayoutError translates TaskFolders refusal errors and ignores unrelated errors', () => {
  const orgConfig = { managedPolicy: { organization: 'TeamX', limits: { worktreeLayoutCommands: false } } };

  assert.equal(
    layout.formatWorktreeLayoutError('Managed policy does not allow t3.json worktreeLayout commands.', orgConfig),
    'TeamX 的组织策略已禁用项目工作树布局命令（t3.json worktreeLayout）。请改用当前工作区启动，或联系管理员调整策略。'
  );
  assert.equal(
    layout.formatWorktreeLayoutError('Organization policy does not allow worktree layout commands.'),
    '组织 的组织策略已禁用项目工作树布局命令（t3.json worktreeLayout）。请改用当前工作区启动，或联系管理员调整策略。'
  );
  assert.equal(
    layout.formatWorktreeLayoutError('This project defines t3.json worktreeLayout commands that nobody has approved yet.'),
    '此项目在 t3.json 中配置了尚未批准的工作树布局命令。请在 T3 Code 桌面端或网页端的项目设置（工作树布局）中审阅并批准后再创建工作树，或改用当前工作区启动。'
  );
  assert.equal(
    layout.formatWorktreeLayoutError('Connection is not permitted to run worktree layout commands.'),
    '当前连接或权限模式无权运行该项目的工作树布局命令（t3.json），请在桌面端/网页端调整权限或改用当前工作区启动。'
  );
  assert.equal(
    layout.formatWorktreeLayoutError('Running t3.json worktreeLayout requires Full access.'),
    '当前连接或权限模式无权运行该项目的工作树布局命令（t3.json），请在桌面端/网页端调整权限或改用当前工作区启动。'
  );
  assert.equal(
    layout.formatWorktreeLayoutError('The t3.json worktreeLayout commands changed while waiting for approval.'),
    '项目工作树布局命令在等待期间发生了变更，请确认后重试。'
  );

  // Unrelated errors return empty string so caller falls back to original message
  assert.equal(layout.formatWorktreeLayoutError('fatal: a branch named feat/x already exists'), '');
  assert.equal(layout.formatWorktreeLayoutError('Full access required for terminal execution'), '');
  assert.equal(layout.formatWorktreeLayoutError(''), '');
});
