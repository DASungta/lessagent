import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { agentFeedbackUrl, capabilitiesUrl, compile, data } from './load-core.mjs';

const source = (await readFile(new URL('../entry/src/main/ets/protocol/LabsSettings.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url).href))
  .replace("'./AgentFeedback'", JSON.stringify(agentFeedbackUrl))
  .replace("'./Capabilities'", JSON.stringify(capabilitiesUrl));
const api = await import(data(compile(source)));
const linked = 'linkedEnvironmentsEnabled';
const fast = 'fastWorktreeCheckout';
const config = (environmentId, capabilities = { peerLinks: true, fastWorktreeCheckout: true }) => ({
  environment: { environmentId, capabilities },
  settings: { [linked]: false, [fast]: false }
});

test('Labs exposes only typed fields with their own advertised capability and policy', () => {
  const state = config('a', { peerLinks: true });
  state.managedPolicy = { organization: 'Team', lockedSettings: [linked + '.child'] };
  const result = api.labsSettings(state, 'a');
  assert.deepEqual(result[linked], { value: false, locked: true });
  assert.deepEqual(result[fast], { value: undefined, locked: false });
  assert.equal(result.managedBy, 'Team');
  assert.throws(() => api.labsSettings(state, 'b'), /身份/);
  state.environment.capabilities = { peerLinks: 'true', fastWorktreeCheckout: true };
  state.settings[fast] = 'true';
  const partial = api.labsSettings(state, 'a');
  assert.equal(partial[linked].value, undefined);
  assert.equal(partial[fast].value, undefined);
  delete state.environment.capabilities;
  assert.equal(api.labsSettings(state, 'a')[linked].value, undefined);
});

test('Labs switches independently read and write only their target environment and field', async () => {
  const a = config('a');
  const b = config('b', { peerLinks: true });
  const calls = [];
  const connectionFor = state => ({
    ready: true,
    canScope: scope => scope === 'settings:write',
    rpcRequest: async (method, payload, timeout, fatal) => {
      calls.push({ id: state.environment.environmentId, method, payload, fatal });
      if (method === 'server.updateSettings') Object.assign(state.settings, payload.patch);
      return state;
    }
  });
  const connectionA = connectionFor(a);
  const connectionB = connectionFor(b);
  assert.equal((await api.writeLabsSetting(connectionB, 'b', linked, true))[linked].value, true);
  assert.equal((await api.writeLabsSetting(connectionA, 'a', fast, true))[fast].value, true);
  assert.deepEqual(calls, [
    { id: 'b', method: 'server.getConfig', payload: {}, fatal: false },
    { id: 'b', method: 'server.updateSettings', payload: { patch: { [linked]: true } }, fatal: false },
    { id: 'b', method: 'server.getConfig', payload: {}, fatal: false },
    { id: 'a', method: 'server.getConfig', payload: {}, fatal: false },
    { id: 'a', method: 'server.updateSettings', payload: { patch: { [fast]: true } }, fatal: false },
    { id: 'a', method: 'server.getConfig', payload: {}, fatal: false }
  ]);
  assert.equal(a.settings[linked], false);
  assert.equal(b.settings[fast], false);
  await assert.rejects(api.writeLabsSetting(connectionB, 'a', linked, false), /身份/);
  await assert.rejects(api.writeLabsSetting(connectionB, 'b', fast, true), /支持/);
  await assert.rejects(api.writeLabsSetting(connectionB, 'b', 'guestSharingEnabled', true), /支持/);
  await assert.rejects(api.writeLabsSetting(connectionB, 'b', linked, 'false'), /支持/);
  assert.equal(calls.filter(call => call.method === 'server.updateSettings').length, 2);
});

test('fresh policy, revoked scope and dropped connection suppress mutation', async () => {
  const state = config('a');
  let writable = true;
  let revoke = false;
  let disconnect = false;
  const connection = {
    ready: true,
    canScope: () => writable,
    rpcRequest: async method => {
      assert.equal(method, 'server.getConfig');
      if (revoke) writable = false;
      if (disconnect) connection.ready = false;
      return state;
    }
  };
  state.managedPolicy = { organization: 'Team', lockedSettings: [fast] };
  await assert.rejects(api.writeLabsSetting(connection, 'a', fast, true), /组织/);
  revoke = true;
  await assert.rejects(api.writeLabsSetting(connection, 'a', linked, true), /权限/);
  writable = true;
  revoke = false;
  disconnect = true;
  await assert.rejects(api.writeLabsSetting(connection, 'a', linked, true), /断开/);
});

test('writes have no replay on RPC failure or mismatched readback', async () => {
  let writes = 0;
  let fail = true;
  const connection = {
    ready: true, canScope: () => true,
    rpcRequest: async method => {
      if (method === 'server.updateSettings') {
        writes++;
        if (fail) throw new Error('timeout');
      }
      return config('a');
    }
  };
  await assert.rejects(api.writeLabsSetting(connection, 'a', fast, true), /timeout/);
  assert.equal(writes, 1);
  fail = false;
  await assert.rejects(api.writeLabsSetting(connection, 'a', fast, true), /回读/);
  assert.equal(writes, 2);
});

test('Labs workflowsEnabled reads directly from settings, handles older servers, locks, and readback', async () => {
  const wf = 'workflowsEnabled';
  // Older server omits workflowsEnabled -> value is undefined and writes are refused.
  const older = config('old', {});
  const olderView = api.labsSettings(older, 'old');
  assert.deepEqual(olderView.workflowsEnabled, { value: undefined, locked: false });

  // Modern server exposes boolean workflowsEnabled even with empty capabilities.
  const state = {
    environment: { environmentId: 'a', capabilities: {} },
    settings: { [linked]: false, [fast]: false, [wf]: false }
  };
  assert.deepEqual(api.labsSettings(state, 'a').workflowsEnabled, { value: false, locked: false });

  // Non-boolean value from malformed server degrades to undefined.
  const malformed = {
    environment: { environmentId: 'a', capabilities: {} },
    settings: { [wf]: 'true' }
  };
  assert.equal(api.labsSettings(malformed, 'a').workflowsEnabled.value, undefined);

  // Organization lock blocks mutation.
  const lockedState = {
    environment: { environmentId: 'a', capabilities: {} },
    settings: { [wf]: false },
    managedPolicy: { organization: 'Acme', lockedSettings: [wf] }
  };
  assert.deepEqual(api.labsSettings(lockedState, 'a').workflowsEnabled, { value: false, locked: true });
  const lockedConn = {
    ready: true,
    canScope: () => true,
    rpcRequest: async method => {
      assert.equal(method, 'server.getConfig');
      return lockedState;
    }
  };
  await assert.rejects(api.writeLabsSetting(lockedConn, 'a', wf, true), /组织/);

  // Successful write + readback verification.
  const calls = [];
  const conn = {
    ready: true,
    canScope: scope => scope === 'settings:write',
    rpcRequest: async (method, payload, _timeout, fatal) => {
      calls.push({ method, payload, fatal });
      if (method === 'server.updateSettings') Object.assign(state.settings, payload.patch);
      return state;
    }
  };
  const enabled = await api.writeLabsSetting(conn, 'a', wf, true);
  assert.deepEqual(enabled.workflowsEnabled, { value: true, locked: false });
  assert.deepEqual(calls, [
    { method: 'server.getConfig', payload: {}, fatal: false },
    { method: 'server.updateSettings', payload: { patch: { [wf]: true } }, fatal: false },
    { method: 'server.getConfig', payload: {}, fatal: false }
  ]);

  // Older server missing field refuses writes without sending updateSettings.
  const olderCalls = [];
  const olderConn = {
    ready: true,
    canScope: () => true,
    rpcRequest: async (method, payload) => {
      olderCalls.push({ method, payload });
      return older;
    }
  };
  await assert.rejects(api.writeLabsSetting(olderConn, 'old', wf, true), /支持/);
  assert.equal(olderCalls.filter(call => call.method === 'server.updateSettings').length, 0);

  // Mismatched readback fails closed.
  const mismatchConn = {
    ready: true,
    canScope: () => true,
    rpcRequest: async () => ({
      environment: { environmentId: 'a', capabilities: {} },
      settings: { [wf]: false }
    })
  };
  await assert.rejects(api.writeLabsSetting(mismatchConn, 'a', wf, true), /回读/);
});

test('writeLabsSetting and writeAgentFeedbackMode fail closed when session scope is pending or failed (undefined)', async () => {
  const wf = 'workflowsEnabled';
  // 1. Delayed /api/auth/session response: canScope returns undefined until session resolves
  const pendingCalls = [];
  let sessionScope = undefined;
  const liveState = {
    environment: { environmentId: 'a', capabilities: { peerLinks: true, agentFeedback: true } },
    settings: { [linked]: false, [wf]: false, agentFeedback: { mode: 'off' } }
  };
  const delayedConn = {
    ready: true,
    canScope: () => sessionScope,
    rpcRequest: async (method, payload) => {
      pendingCalls.push({ method, payload });
      if (method === 'server.updateSettings') {
        Object.assign(liveState.settings, payload.patch);
      }
      return liveState;
    }
  };
  await assert.rejects(api.writeLabsSetting(delayedConn, 'a', wf, true), /权限/);
  await assert.rejects(api.writeAgentFeedbackMode(delayedConn, 'a', 'auto'), /权限/);
  assert.equal(pendingCalls.length, 0);

  // Once session resolves to true, writes succeed normally
  sessionScope = true;
  assert.equal((await api.writeLabsSetting(delayedConn, 'a', wf, true)).workflowsEnabled.value, true);
  assert.equal((await api.writeAgentFeedbackMode(delayedConn, 'a', 'auto')).agentFeedback.value, 'auto');

  // 2. Failed /api/auth/session fetch leaves canScope() === undefined permanently
  const failedCalls = [];
  const failedConn = {
    ready: true,
    canScope: () => undefined,
    rpcRequest: async (method, payload) => {
      failedCalls.push({ method, payload });
      return liveState;
    }
  };
  await assert.rejects(api.writeLabsSetting(failedConn, 'a', linked, true), /权限/);
  await assert.rejects(api.writeAgentFeedbackMode(failedConn, 'a', 'on-request'), /权限/);
  assert.equal(failedCalls.length, 0);

  // 3. Re-check after readLabsSettings also fails closed if scope becomes undefined mid-flight
  let midScope = true;
  const midCalls = [];
  const midFlightState = {
    environment: { environmentId: 'a', capabilities: { peerLinks: true, agentFeedback: true } },
    settings: { [linked]: false, [wf]: false, agentFeedback: { mode: 'off' } }
  };
  const midDropConn = {
    ready: true,
    canScope: () => midScope,
    rpcRequest: async (method, payload) => {
      midCalls.push({ method, payload });
      if (method === 'server.getConfig') {
        midScope = undefined;
      }
      return midFlightState;
    }
  };
  await assert.rejects(api.writeLabsSetting(midDropConn, 'a', wf, true), /权限/);
  midScope = true;
  await assert.rejects(api.writeAgentFeedbackMode(midDropConn, 'a', 'auto'), /权限/);
  assert.equal(midCalls.filter(call => call.method === 'server.updateSettings').length, 0);
});

test('Thread groups require a machine capability, typed flag and fresh policy, independent of local sidebar options', async () => {
  const key = 'threadGroupsEnabled';
  const state = config('a', { threadGroups: true });
  state.settings[key] = false;
  state.settings.workflowsEnabled = true;
  const calls = [];
  const connection = {
    ready: true, canScope: scope => scope === 'settings:write',
    rpcRequest: async (method, payload, timeout, fatal) => {
      assert.equal(fatal, false);
      calls.push(method);
      if (method === 'server.updateSettings') {
        assert.deepEqual(payload, { patch: { threadGroupsEnabled: true } });
        Object.assign(state.settings, payload.patch);
      }
      return state;
    }
  };
  assert.deepEqual(api.labsSettings(state, 'a')[key], { value: false, locked: false });
  for (const [capability, value] of [[false, true], ['true', true], [true, 'true'], [true, undefined]]) {
    const other = config('b', { threadGroups: capability });
    other.settings[key] = value;
    assert.equal(api.labsSettings(other, 'b')[key].value, undefined);
  }
  await assert.rejects(api.writeLabsSetting(connection, 'b', key, true), /身份/);
  for (const setting of [key, key + '.child']) {
    state.managedPolicy = { lockedSettings: [setting] };
    assert.equal(api.labsSettings(state, 'a')[key].locked, true);
    await assert.rejects(api.writeLabsSetting(connection, 'a', key, true), /组织/);
  }
  for (const local of ['boringSidebarEnabled', 'sidebarThreadGroupTint']) {
    await assert.rejects(api.writeLabsSetting(connection, 'a', local, true), /支持/);
  }
  delete state.managedPolicy;
  assert.ok(calls.every(method => method === 'server.getConfig'));
  calls.length = 0;
  const result = await api.writeLabsSetting(connection, 'a', key, true);
  assert.deepEqual(result[key], { value: true, locked: false });
  assert.deepEqual(calls, ['server.getConfig', 'server.updateSettings', 'server.getConfig']);
  calls.length = 0;
  await api.writeLabsSetting(connection, 'a', key, true);
  assert.deepEqual(calls, ['server.getConfig']);
});

test('Labs panel toggles only the selected machine, syncs readback and drops a stale refresh', async () => {
  const panel = await readFile(new URL('../entry/src/main/ets/components/LabsSettingsPanel.ets', import.meta.url), 'utf8');
  const methods = panel.slice(panel.indexOf('  private machines()'), panel.indexOf('  @Builder'));
  const Panel = new Function('readLabsSettings', 'writeLabsSetting', compile('return class { ' + methods + ' }'))(
    api.readLabsSettings, api.writeLabsSetting);
  const writes = [];
  const makeMachine = (id, enabled) => {
    const state = config(id, { threadGroups: true });
    state.settings.threadGroupsEnabled = enabled;
    state.settings.workflowsEnabled = false;
    return {
      ready: true, canScope: () => true, workflowsEnabled: false, threadGroupsEnabled: enabled,
      onUpdate() {},
      rpcRequest: async (method, payload) => {
        if (method === 'server.updateSettings') {
          writes.push([id, payload.patch]);
          Object.assign(state.settings, payload.patch);
        }
        return state;
      }
    };
  };
  const machines = { a: makeMachine('env-a', true), b: makeMachine('env-b', false) };
  const labs = Object.assign(new Panel(), {
    environments: Object.keys(machines).map(localId => ({ localId, environmentId: 'env-' + localId, enabled: true })),
    connectionFor: id => machines[id], selectedLocalId: 'a', busy: false, needsRefresh: false, epoch: 0
  });
  await labs.refresh();
  assert.equal(labs.field('threadGroupsEnabled').value, true);
  await labs.toggleSetting('threadGroupsEnabled');
  assert.deepEqual(writes, [['env-a', { threadGroupsEnabled: false }]]);
  assert.equal(machines.a.threadGroupsEnabled, false);
  assert.equal(labs.snapshot.threadGroupsEnabled.value, false);
  labs.selectedLocalId = 'b';
  await labs.toggleSetting('threadGroupsEnabled');
  assert.equal(writes.length, 1, 'old snapshot must not enable writes to the new selection');
  await labs.refresh();
  await labs.toggleSetting('threadGroupsEnabled');
  assert.equal(machines.a.threadGroupsEnabled, false);
  assert.equal(machines.b.threadGroupsEnabled, true);
  const previous = labs.snapshot;
  let finish;
  machines.b.rpcRequest = () => new Promise(resolve => { finish = resolve; });
  const pending = labs.refresh();
  machines.b = makeMachine('env-b', true);
  finish({ environment: { environmentId: 'env-b', capabilities: { threadGroups: true } },
    settings: { threadGroupsEnabled: false } });
  await pending;
  assert.equal(labs.snapshot, previous);
  assert.equal(machines.b.threadGroupsEnabled, true);
});

test('Local sidebar switches work without a machine and recover after a rejected write', async () => {
  const panel = await readFile(new URL('../entry/src/main/ets/components/LabsSettingsPanel.ets', import.meta.url), 'utf8');
  const methods = panel.slice(panel.indexOf('  private async toggleBoringSidebar('), panel.indexOf('  private isFirstBetaSetting('));
  const prefs = { boringSidebarEnabled: false, sidebarThreadGroupTint: false };
  let fail = true;
  const Page = new Function('workspacePrefs', 'setBoringSidebarEnabled', 'setSidebarThreadGroupTint',
    compile('return class { ' + methods + ' }'))(prefs, async value => { prefs.boringSidebarEnabled = value; },
    async value => {
      if (fail) throw Error('disk');
      prefs.sidebarThreadGroupTint = value;
    });
  const labs = Object.assign(new Page(), prefs);
  await labs.toggleBoringSidebar();
  assert.equal(labs.boringSidebarEnabled, true);
  await labs.toggleSidebarGroupTint();
  assert.equal(labs.sidebarThreadGroupTint, false);
  assert.ok(labs.localMessage);
  assert.equal(labs.savingLocalPref, false);
  fail = false;
  await labs.toggleSidebarGroupTint();
  assert.equal(labs.sidebarThreadGroupTint, true);
  assert.deepEqual(prefs, { boringSidebarEnabled: true, sidebarThreadGroupTint: true });
  assert.equal(labs.localMessage, '');
});
