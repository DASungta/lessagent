import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ts } from './load-core.mjs';
import {
  KeyboardCommands,
  KEYBOARD_HELP,
  KEY_0,
  KEY_1,
  KEY_2,
  KEY_9,
  KEY_UP,
  KEY_DOWN,
  KEY_B,
  KEY_F,
  KEY_G,
  KEY_K,
  KEY_N,
  KEY_ENTER,
  KEY_LEFT_BRACKET,
  KEY_NUMPAD_ENTER,
  KEY_PAGE_UP,
  KEY_PAGE_DOWN,
  KEY_MOVE_HOME,
  KEY_MOVE_END,
  KEY_ALT_LEFT,
  KEY_SHIFT_LEFT,
  KEY_SLASH,
  KEY_ESCAPE,
  KEY_CTRL_LEFT,
  KEY_CTRL_RIGHT,
  KEY_META_LEFT,
  KEY_META_RIGHT,
  visibleThreadListEntries,
  resolveFocusedThreadEntry,
  stepFocusedThreadEntry,
  findChatSearchMatches,
  stepChatSearchIndex,
  chatMessageListIndex,
  chatScrollStepVp,
  shouldShowListSelectionHighlight,
  isReservedAppShortcutKey,
  parseJumpThreadAction,
  threadFocusKey
} from '../entry/src/main/ets/protocol/Keyboard.ts';

const context = (extra = {}) => ({
  foreground: true,
  composing: false,
  textFocused: false,
  composerFocused: false,
  blocked: false,
  busy: false,
  unknownSubmission: false,
  canSend: true,
  canSearch: true,
  canSearchChat: false,
  canNewTask: true,
  canBack: true,
  canListNavigate: true,
  canJumpThread: true,
  canToggleSidebar: false,
  ...extra
});

const event = (keyCode, extra = {}) => ({
  keyCode,
  down: true,
  keyboard: true,
  deviceId: 1,
  ctrl: false,
  alt: false,
  shift: false,
  meta: false,
  ...extra
});

const handle = (key, mods = {}, ctx = {}) => new KeyboardCommands().handle(event(key, mods), context(ctx));

const makeThread = (id, localId = 'env-1') => ({
  localId,
  id,
  label: 'Thread ' + id
});

const emptyShelves = (extra = {}) => ({
  pinned: [],
  active: [],
  working: [],
  snoozed: [],
  settled: [],
  matches: [],
  workingShelfEnabled: true,
  workingCount: 0,
  snoozedCount: 0,
  settledCount: 0,
  ...extra
});

test('Cmd/Ctrl + F is context-aware between thread list and active chat conversation', () => {
  // List focus -> searches thread list.
  assert.equal(handle(KEY_F, { meta: true }, { focusZone: 'list', canSearchChat: false }), 'search-list');
  assert.equal(handle(KEY_F, { ctrl: true }, { focusZone: 'list', canSearchChat: false }), 'search-list');
  assert.equal(handle(KEY_F, { meta: true }, { focusZone: 'list', searchFocused: true, textFocused: true }), 'search-list');

  // Chat focus (reading, blinking composer, or chat search input) -> searches current conversation.
  assert.equal(handle(KEY_F, { meta: true }, { focusZone: 'chat', canSearchChat: true }), 'search-chat');
  assert.equal(handle(KEY_F, { ctrl: true }, { focusZone: 'chat', canSearchChat: true, composerFocused: true, textFocused: true }), 'search-chat');
  assert.equal(handle(KEY_F, { meta: true }, { focusZone: 'chat', canSearchChat: true, chatSearchOpen: true, chatSearchFocused: true, textFocused: true }), 'search-chat');

  // Cmd/Ctrl + K always jumps to global session list search even from inside chat.
  assert.equal(handle(KEY_K, { meta: true }, { focusZone: 'chat', canSearchChat: true, composerFocused: true, textFocused: true }), 'search-list');
  assert.equal(handle(KEY_K, { ctrl: true }, { focusZone: 'list' }), 'search-list');

  // Unmodified F / N / K never trigger shortcuts.
  for (const key of [KEY_F, KEY_N, KEY_K]) assert.equal(handle(key), '');
  assert.equal(handle(KEY_F, { ctrl: true }, { focusZone: 'list', canSearch: false }), '');
  assert.equal(handle(KEY_N, { ctrl: true }, { canNewTask: false }), '');
});

test('Cmd/Ctrl + 1..9 jumps directly to visible session 0..8 from list or chat composer', () => {
  assert.equal(handle(KEY_1, { meta: true }, { focusZone: 'list' }), 'jump-thread:0');
  assert.equal(handle(KEY_2, { ctrl: true }, { focusZone: 'chat', composerFocused: true, textFocused: true }), 'jump-thread:1');
  assert.equal(handle(KEY_9, { meta: true }, { focusZone: 'chat', chatSearchFocused: true, textFocused: true }), 'jump-thread:8');
  assert.equal(handle(KEY_1, {}, { focusZone: 'list' }), '');
  assert.equal(handle(KEY_1, { meta: true, shift: true }, { focusZone: 'list' }), '');
  assert.equal(handle(KEY_1, { meta: true, alt: true }, { focusZone: 'list' }), '');
  assert.equal(handle(KEY_1, { meta: true }, { canJumpThread: false }), '');

  assert.equal(parseJumpThreadAction('jump-thread:0'), 0);
  assert.equal(parseJumpThreadAction('jump-thread:8'), 8);
  assert.equal(parseJumpThreadAction('jump-thread:9'), -1);
  assert.equal(parseJumpThreadAction('search-list'), -1);
});

test('Esc in chat with blinking composer returns focus to thread list while respecting IME and layered popovers', () => {
  // Blinking cursor in composer -> returns focus to thread list (via Esc, Cmd/Ctrl+[, or Cmd/Ctrl+0).
  assert.equal(
    handle(KEY_ESCAPE, {}, { focusZone: 'chat', composerFocused: true, textFocused: true }),
    'focus-list'
  );
  assert.equal(
    handle(KEY_LEFT_BRACKET, { meta: true }, { focusZone: 'chat', composerFocused: true, textFocused: true }),
    'focus-list'
  );
  assert.equal(
    handle(KEY_LEFT_BRACKET, { ctrl: true }, { focusZone: 'chat', composerFocused: true, textFocused: true }),
    'focus-list'
  );
  assert.equal(
    handle(KEY_0, { meta: true }, { focusZone: 'chat', composerFocused: true, textFocused: true }),
    'focus-list'
  );
  // Already in list with no search open -> consume Esc so it never bubbles to minimize/sheet errors.
  assert.equal(handle(KEY_ESCAPE, {}, { focusZone: 'list', listSearchOpen: false }), 'consume-escape');
  assert.equal(handle(KEY_0, { meta: true }, { focusZone: 'list', listSearchOpen: false }), 'consume-escape');
  assert.equal(isReservedAppShortcutKey(KEY_0), true);
  assert.equal(isReservedAppShortcutKey(KEY_LEFT_BRACKET), true);
  // Reading chat (no input focused) -> returns focus to thread list.
  assert.equal(handle(KEY_ESCAPE, {}, { focusZone: 'chat' }), 'focus-list');

  // IME composing pinyin -> Esc stays with IME.
  assert.equal(
    handle(KEY_ESCAPE, {}, { focusZone: 'chat', composerFocused: true, textFocused: true, composing: true }),
    ''
  );

  // Layered dismissals take priority before leaving chat:
  assert.equal(
    handle(KEY_ESCAPE, {}, { focusZone: 'chat', composerFocused: true, textFocused: true, mentionOpen: true }),
    'close-mention'
  );
  assert.equal(
    handle(KEY_ESCAPE, {}, { focusZone: 'chat', chatSearchOpen: true, chatSearchFocused: true, textFocused: true }),
    'close-chat-search'
  );
  assert.equal(
    handle(KEY_ESCAPE, {}, { focusZone: 'list', searchFocused: true, listSearchOpen: true, textFocused: true }),
    'close-list-search'
  );
  assert.equal(
    handle(KEY_ESCAPE, {}, { focusZone: 'list', listSearchOpen: true }),
    'close-list-search'
  );
  assert.equal(
    handle(KEY_ESCAPE, {}, { panelOpen: true, blocked: false }),
    'dismiss-panel'
  );
  assert.equal(
    handle(KEY_ESCAPE, {}, { panelOpen: true, busy: true }),
    ''
  );

  // Legacy unmodified Escape without explicit focusZone.
  assert.equal(handle(KEY_ESCAPE, {}, { canBack: true }), 'back');
  assert.equal(handle(KEY_ESCAPE, {}, { canBack: false }), '');
});

test('thread list supports Up/Down selection, Enter to open, slash search, and key repeat on arrows only', () => {
  const k = new KeyboardCommands();
  const listCtx = context({ focusZone: 'list' });
  assert.equal(k.handle(event(KEY_DOWN), listCtx), 'list-down');
  // Holding ArrowDown repeats smoothly.
  assert.equal(k.handle(event(KEY_DOWN), listCtx), 'list-down');
  k.handle(event(KEY_DOWN, { down: false }), listCtx);

  assert.equal(k.handle(event(KEY_UP), listCtx), 'list-up');
  assert.equal(k.handle(event(KEY_UP), listCtx), 'list-up');
  k.handle(event(KEY_UP, { down: false }), listCtx);

  assert.equal(k.handle(event(KEY_ENTER), listCtx), 'list-open');
  assert.equal(k.handle(event(KEY_ENTER), listCtx), '');
  k.handle(event(KEY_ENTER, { down: false }), listCtx);
  assert.equal(k.handle(event(KEY_NUMPAD_ENTER), listCtx), 'list-open');
  k.handle(event(KEY_NUMPAD_ENTER, { down: false }), listCtx);

  assert.equal(k.handle(event(KEY_SLASH), listCtx), 'search-list');
  k.handle(event(KEY_SLASH, { down: false }), listCtx);

  // Search box focused: arrows and Enter still navigate/open results, while slash types literally.
  const searchCtx = context({ focusZone: 'list', searchFocused: true, textFocused: true, listSearchOpen: true });
  assert.equal(handle(KEY_DOWN, {}, searchCtx), 'list-down');
  assert.equal(handle(KEY_UP, {}, searchCtx), 'list-up');
  assert.equal(handle(KEY_ENTER, {}, searchCtx), 'list-open');
  assert.equal(handle(KEY_SLASH, {}, searchCtx), '');

  // Composer focused: arrows, Enter, slash never steal text editing.
  const composerCtx = context({ focusZone: 'chat', composerFocused: true, textFocused: true });
  for (const key of [KEY_UP, KEY_DOWN, KEY_ENTER, KEY_SLASH]) {
    assert.equal(handle(key, {}, composerCtx), '');
  }
});

test('in-chat search supports Enter/Shift+Enter, Up/Down, and Cmd/Ctrl+G/Shift+G match stepping', () => {
  const searchCtx = { focusZone: 'chat', chatSearchOpen: true, chatSearchFocused: true, textFocused: true };
  assert.equal(handle(KEY_ENTER, {}, searchCtx), 'chat-search-next');
  assert.equal(handle(KEY_NUMPAD_ENTER, {}, searchCtx), 'chat-search-next');
  assert.equal(handle(KEY_ENTER, { shift: true }, searchCtx), 'chat-search-prev');
  assert.equal(handle(KEY_DOWN, {}, searchCtx), 'chat-search-next');
  assert.equal(handle(KEY_UP, {}, searchCtx), 'chat-search-prev');
  assert.equal(handle(KEY_G, { meta: true }, { focusZone: 'chat', chatSearchOpen: true }), 'chat-search-next');
  assert.equal(handle(KEY_G, { meta: true, shift: true }, { focusZone: 'chat', chatSearchOpen: true }), 'chat-search-prev');
  assert.equal(handle(KEY_G, { ctrl: true }, { focusZone: 'chat', chatSearchOpen: false }), '');
});

test('send requires composer focus, explicit modifier and readiness; ordinary Enter never sends', () => {
  for (const extra of [{}, { shift: true }, { alt: true }, { ctrl: true, shift: true }]) {
    assert.equal(handle(KEY_ENTER, extra, { focusZone: 'chat', composerFocused: true, textFocused: true }), '');
  }
  assert.equal(handle(KEY_ENTER, { ctrl: true }, { focusZone: 'chat' }), '');
  assert.equal(handle(KEY_ENTER, { ctrl: true }, { focusZone: 'chat', composerFocused: true, textFocused: true }), 'send');
  assert.equal(handle(KEY_ENTER, { meta: true }, { focusZone: 'chat', composerFocused: true, textFocused: true }), 'send');
  assert.equal(handle(KEY_NUMPAD_ENTER, { meta: true }, { focusZone: 'chat', composerFocused: true, textFocused: true }), 'send');
  assert.equal(handle(KEY_ENTER, { ctrl: true }, { focusZone: 'chat', composerFocused: true, canSend: false }), '');
});

test('Cmd/Ctrl + B toggles sidebar only when split sidebar toggle is available', () => {
  assert.equal(handle(KEY_B, { meta: true }, { canToggleSidebar: true }), 'toggle-sidebar');
  assert.equal(handle(KEY_B, { ctrl: true }, { canToggleSidebar: true, composerFocused: true, textFocused: true }), 'toggle-sidebar');
  assert.equal(handle(KEY_B, { meta: true }, { canToggleSidebar: false }), '');

  const k = new KeyboardCommands();
  k.handle(event(KEY_META_LEFT), context());
  assert.equal(k.hasPrimaryModifier(event(KEY_B)), true);
  assert.equal(isReservedAppShortcutKey(KEY_B), true);
  assert.equal(isReservedAppShortcutKey(KEY_1), true);
  assert.equal(isReservedAppShortcutKey(KEY_ENTER), false);
  k.handle(event(KEY_META_LEFT, { down: false }), context());
  assert.equal(k.hasPrimaryModifier(event(KEY_B)), false);
});

test('composition, background, blocked surfaces, busy and unknown submission reject every command', () => {
  for (const guard of [{ composing: true }, { foreground: false }, { blocked: true }, { busy: true }, { unknownSubmission: true }]) {
    for (const key of [KEY_F, KEY_N, KEY_1, KEY_ENTER, KEY_ESCAPE, KEY_DOWN]) {
      const mod = key === KEY_ESCAPE || key === KEY_DOWN ? {} : { ctrl: true };
      assert.equal(handle(key, mod, { focusZone: 'chat', composerFocused: true, ...guard }), '');
    }
  }
});

test('extra modifiers and non-keyboard sources never dispatch', () => {
  for (const key of [KEY_F, KEY_N, KEY_1, KEY_ENTER]) {
    assert.equal(handle(key, { ctrl: true, alt: true }, { composerFocused: true }), '');
    assert.equal(handle(key, { ctrl: true, shift: true }, { composerFocused: true }), '');
    assert.equal(handle(key, { ctrl: true, meta: true }, { composerFocused: true }), '');
    assert.equal(handle(key, { ctrl: true, keyboard: false }, { composerFocused: true }), '');
  }
});

test('held non-arrow keys do not repeat commands until released', () => {
  const k = new KeyboardCommands();
  const e = event(KEY_N, { ctrl: true });
  assert.equal(k.handle(e, context()), 'new-task');
  assert.equal(k.handle(e, context()), '');
  assert.equal(k.handle({ ...e, down: false }, context()), '');
  assert.equal(k.handle(e, context()), 'new-task');
});

test('left/right Cmd and Ctrl work via direct flags and tracked key events, clearing on release/reset/device change', () => {
  for (const metaKey of [KEY_META_LEFT, KEY_META_RIGHT]) {
    const k = new KeyboardCommands();
    assert.equal(k.handle(event(metaKey), context({ focusZone: 'list' })), '');
    assert.equal(k.handle(event(KEY_F), context({ focusZone: 'list' })), 'search-list');
    k.handle(event(KEY_F, { down: false }), context({ focusZone: 'list' }));
    assert.equal(k.handle(event(KEY_1), context({ focusZone: 'list' })), 'jump-thread:0');
    k.handle(event(KEY_1, { down: false }), context({ focusZone: 'list' }));
    // Both Ctrl and Meta together are ignored.
    assert.equal(k.handle(event(KEY_N, { ctrl: true }), context()), '');
    k.handle(event(KEY_N, { down: false }), context());
    // Releasing Meta clears modifier.
    k.handle(event(metaKey, { down: false }), context());
    assert.equal(k.handle(event(KEY_N), context()), '');
    // Device switch clears modifier.
    k.reset();
    k.handle(event(metaKey), context());
    assert.equal(k.handle(event(KEY_F, { deviceId: 2 }), context({ focusZone: 'list' })), '');
  }

  for (const ctrlKey of [KEY_CTRL_LEFT, KEY_CTRL_RIGHT]) {
    const k = new KeyboardCommands();
    k.handle(event(ctrlKey), context({ focusZone: 'list' }));
    assert.equal(k.handle(event(KEY_1), context({ focusZone: 'list' })), 'jump-thread:0');
    k.handle(event(KEY_1, { down: false }), context());
    k.handle(event(ctrlKey, { down: false }), context());
    assert.equal(k.handle(event(KEY_1), context({ focusZone: 'list' })), '');
  }

  // Direct meta flag (event.metaKey === 1) works immediately even right after reset().
  const k = new KeyboardCommands();
  k.reset();
  assert.equal(k.handle(event(KEY_1, { meta: true }), context({ focusZone: 'chat' })), 'jump-thread:0');
});

test('visibleThreadListEntries mirrors ThreadList shelves, headers, collapsed shelves, search matches, and exact listIndex', () => {
  const p1 = makeThread('p1');
  const a1 = makeThread('a1');
  const a2 = makeThread('a2');
  const w1 = makeThread('w1');
  const w2 = makeThread('w2');
  const z1 = makeThread('z1');
  const s1 = makeThread('s1');
  const s2 = makeThread('s2');
  const s3 = makeThread('s3');

  const shelves = emptyShelves({
    pinned: [p1],
    active: [a1, a2],
    working: [w1, w2],
    workingCount: 2,
    snoozed: [z1],
    snoozedCount: 1,
    settled: [s1, s2, s3],
    settledCount: 3,
    matches: [a2, s1]
  });

  // The first three rows have no section headings. Working, Snoozed and Settled
  // still consume indices 3, 5 and 6. Only selected w2 survives Working collapse.
  const entries = visibleThreadListEntries(shelves, {
    query: '',
    searchOpen: false,
    hasFilters: false,
    loading: false,
    selectedKey: threadFocusKey('env-1', 'w2'),
    workingShelfExpanded: false,
    snoozedShelfExpanded: false,
    settledShelfExpanded: true,
    settledLimit: 2
  });
  assert.deepEqual(
    entries.map((e) => [e.thread.id, e.listIndex]),
    [['p1', 0], ['a1', 1], ['a2', 2], ['w2', 4], ['s1', 7], ['s2', 8]]
  );

  // Search/filter header is pinned outside List, so opening search or filters never shifts shelf listIndex.
  const searchOpenEntries = visibleThreadListEntries(shelves, {
    query: '',
    searchOpen: true,
    hasFilters: true,
    loading: false,
    selectedKey: threadFocusKey('env-1', 'w2'),
    workingShelfExpanded: false,
    snoozedShelfExpanded: false,
    settledShelfExpanded: true,
    settledLimit: 2
  });
  assert.deepEqual(
    searchOpenEntries.map((e) => [e.thread.id, e.listIndex]),
    [['p1', 0], ['a1', 1], ['a2', 2], ['w2', 4], ['s1', 7], ['s2', 8]]
  );

  // Search open with query: header is pinned outside List, so matches start at idx 0, 1.
  const searchEntries = visibleThreadListEntries(shelves, {
    query: 'fix',
    searchOpen: true,
    hasFilters: false,
    loading: false,
    selectedKey: '',
    workingShelfExpanded: false,
    snoozedShelfExpanded: false,
    settledShelfExpanded: true,
    settledLimit: 10
  });
  assert.deepEqual(searchEntries.map((e) => [e.thread.id, e.listIndex]), [['a2', 0], ['s1', 1]]);

  // Loading returns empty.
  assert.deepEqual(
    visibleThreadListEntries(shelves, {
      query: '',
      searchOpen: false,
      hasFilters: false,
      loading: true,
      selectedKey: '',
      workingShelfExpanded: true,
      snoozedShelfExpanded: true,
      settledShelfExpanded: true,
      settledLimit: 10
    }),
    []
  );

  // Stepping and resolution.
  assert.equal(resolveFocusedThreadEntry(entries, '', threadFocusKey('env-1', 'a2'))?.thread.id, 'a2');
  assert.equal(resolveFocusedThreadEntry(entries, 'missing:key', '')?.thread.id, 'p1');
  assert.equal(stepFocusedThreadEntry(entries, threadFocusKey('env-1', 'p1'), -1)?.thread.id, 'p1');
  assert.equal(stepFocusedThreadEntry(entries, threadFocusKey('env-1', 'p1'), 1)?.thread.id, 'a1');
  assert.equal(stepFocusedThreadEntry(entries, threadFocusKey('env-1', 's2'), 1)?.thread.id, 's2');
  assert.equal(stepFocusedThreadEntry(entries, '', 1, threadFocusKey('env-1', 'a1'))?.thread.id, 'a2');
});

test('in-chat search matches message text and attachment names, steps with wrap-around, and offsets older history item', () => {
  const messages = [
    { id: 'm1', role: 'user', text: 'Check Bluetooth shortcuts', timestamp: '' },
    { id: 'm2', role: 'assistant', text: 'Added Command + F support', timestamp: '' },
    { id: 'm3', role: 'user', text: 'See screenshot', timestamp: '', attachments: [{ id: 'a1', name: 'command-demo.png' }] },
    { id: 'm4', role: 'assistant', text: 'Done', timestamp: '', attachmentNames: ['BLUETOOTH_SPEC.md'] }
  ];

  assert.deepEqual(findChatSearchMatches(messages, ''), []);
  assert.deepEqual(findChatSearchMatches(messages, 'bluetooth'), [
    { messageIndex: 0, messageId: 'm1' },
    { messageIndex: 3, messageId: 'm4' }
  ]);
  assert.deepEqual(findChatSearchMatches(messages, 'COMMAND'), [
    { messageIndex: 1, messageId: 'm2' },
    { messageIndex: 2, messageId: 'm3' }
  ]);

  assert.equal(stepChatSearchIndex(0, -1, 1), -1);
  assert.equal(stepChatSearchIndex(3, 0, 1), 1);
  assert.equal(stepChatSearchIndex(3, 2, 1), 0);
  assert.equal(stepChatSearchIndex(3, 0, -1), 2);
  assert.equal(stepChatSearchIndex(3, -1, 1), 0);
  assert.equal(stepChatSearchIndex(3, -1, -1), 2);

  assert.equal(chatMessageListIndex(0, false), 0);
  assert.equal(chatMessageListIndex(0, true), 1);
  assert.equal(chatMessageListIndex(4, true), 5);
});

test('chat scrolling shortcuts work while focus stays in composer, repeat on hold, and respect guards', () => {
  const inComposer = {
    focusZone: 'chat',
    composerFocused: true,
    textFocused: true,
    canSearchChat: true,
    canScrollChat: true
  };
  // Cmd/Ctrl/Option + Up/Down scrolls chat messages even when cursor is blinking in composer.
  assert.equal(handle(KEY_UP, { meta: true }, inComposer), 'chat-scroll-up');
  assert.equal(handle(KEY_DOWN, { meta: true }, inComposer), 'chat-scroll-down');
  assert.equal(handle(KEY_UP, { ctrl: true }, inComposer), 'chat-scroll-up');
  assert.equal(handle(KEY_DOWN, { ctrl: true }, inComposer), 'chat-scroll-down');
  assert.equal(handle(KEY_UP, { alt: true }, inComposer), 'chat-scroll-up');
  assert.equal(handle(KEY_DOWN, { alt: true }, inComposer), 'chat-scroll-down');
  assert.equal(handle(KEY_UP, { alt: true, shift: true }, inComposer), 'chat-scroll-top');
  assert.equal(handle(KEY_DOWN, { alt: true, shift: true }, inComposer), 'chat-scroll-bottom');
  assert.equal(handle(KEY_MOVE_HOME, { alt: true }, inComposer), 'chat-scroll-top');
  assert.equal(handle(KEY_MOVE_END, { alt: true }, inComposer), 'chat-scroll-bottom');
  // Tracked Alt key down (without direct alt flag) works, and Alt+Cmd or Alt+F never fires.
  const heldAlt = new KeyboardCommands();
  assert.equal(heldAlt.handle(event(KEY_ALT_LEFT), context(inComposer)), '');
  assert.equal(heldAlt.handle(event(KEY_UP), context(inComposer)), 'chat-scroll-up');
  assert.equal(heldAlt.handle(event(KEY_DOWN), context(inComposer)), 'chat-scroll-down');
  assert.equal(handle(KEY_UP, { alt: true, meta: true }, inComposer), '');
  assert.equal(handle(KEY_F, { alt: true }, inComposer), '');

  // Cmd/Ctrl + Shift + Up/Down jumps to top/bottom (works with shift flag or tracked shift key).
  assert.equal(handle(KEY_UP, { meta: true, shift: true }, inComposer), 'chat-scroll-top');
  assert.equal(handle(KEY_DOWN, { ctrl: true, shift: true }, inComposer), 'chat-scroll-bottom');
  const heldShift = new KeyboardCommands();
  assert.equal(heldShift.handle(event(KEY_META_LEFT), context(inComposer)), '');
  assert.equal(heldShift.handle(event(KEY_SHIFT_LEFT), context(inComposer)), '');
  assert.equal(heldShift.handle(event(KEY_UP), context(inComposer)), 'chat-scroll-top');
  assert.equal(heldShift.handle(event(KEY_DOWN), context(inComposer)), 'chat-scroll-bottom');

  // PageUp / PageDown (e.g. Fn + Up/Down) pages chat messages even from composer.
  assert.equal(handle(KEY_PAGE_UP, {}, inComposer), 'chat-scroll-page-up');
  assert.equal(handle(KEY_PAGE_DOWN, {}, inComposer), 'chat-scroll-page-down');

  // Key repeat while holding PageUp or Cmd+Up continues scrolling smoothly.
  const repeater = new KeyboardCommands();
  assert.equal(repeater.handle(event(KEY_PAGE_UP), context(inComposer)), 'chat-scroll-page-up');
  assert.equal(repeater.handle(event(KEY_PAGE_UP), context(inComposer)), 'chat-scroll-page-up');
  assert.equal(repeater.handle(event(KEY_UP, { meta: true }), context(inComposer)), 'chat-scroll-up');
  assert.equal(repeater.handle(event(KEY_UP, { meta: true }), context(inComposer)), 'chat-scroll-up');

  // Bare Home/End respects composer text editing, while Cmd/Ctrl + Home/End or unfocused Home/End jumps chat.
  assert.equal(handle(KEY_MOVE_HOME, {}, inComposer), '');
  assert.equal(handle(KEY_MOVE_END, {}, inComposer), '');
  assert.equal(handle(KEY_MOVE_HOME, { meta: true }, inComposer), 'chat-scroll-top');
  assert.equal(handle(KEY_MOVE_END, { ctrl: true }, inComposer), 'chat-scroll-bottom');
  assert.equal(
    handle(KEY_MOVE_HOME, {}, { focusZone: 'chat', textFocused: false, canScrollChat: true }),
    'chat-scroll-top'
  );
  assert.equal(
    handle(KEY_MOVE_END, {}, { focusZone: 'chat', textFocused: false, canScrollChat: true }),
    'chat-scroll-bottom'
  );

  // Bare Up/Down in composer stays with text caret editing.
  assert.equal(handle(KEY_UP, {}, inComposer), '');
  assert.equal(handle(KEY_DOWN, {}, inComposer), '');

  // Guards: mention popover, IME composition, list focus, draft/disabled, and open panels never scroll chat.
  assert.equal(handle(KEY_UP, { meta: true }, { ...inComposer, mentionOpen: true }), '');
  assert.equal(handle(KEY_PAGE_UP, {}, { ...inComposer, composing: true }), '');
  assert.equal(handle(KEY_UP, { meta: true }, { focusZone: 'list', canScrollChat: true }), '');
  assert.equal(handle(KEY_PAGE_UP, {}, { focusZone: 'list', canScrollChat: true }), '');
  assert.equal(handle(KEY_UP, { meta: true }, { ...inComposer, canScrollChat: false }), '');
  assert.equal(handle(KEY_PAGE_DOWN, {}, { ...inComposer, panelOpen: true }), '');

  // Adaptive scroll step clamps comfortably for compact landscape vs tall portrait viewports.
  assert.equal(chatScrollStepVp(220), 132);
  assert.equal(chatScrollStepVp(140), 120);
  assert.equal(chatScrollStepVp(720), 360);
  assert.equal(chatScrollStepVp(0), 192);
});

test('list selection highlight frame only activates in landscape mode', () => {
  // Portrait / non-landscape mode never displays the list selection highlight box.
  assert.equal(shouldShowListSelectionHighlight(false, true, false, 'list', false), false);
  assert.equal(shouldShowListSelectionHighlight(false, false, true, 'list', false), false);
  assert.equal(shouldShowListSelectionHighlight(false, true, true, 'list', false), false);

  // Landscape mode highlights list selection when list focus is active and no modal panel is open.
  assert.equal(shouldShowListSelectionHighlight(true, true, false, 'list', false), true);
  assert.equal(shouldShowListSelectionHighlight(true, false, true, 'list', false), true);
  assert.equal(shouldShowListSelectionHighlight(true, false, false, 'list', false), false);
  assert.equal(shouldShowListSelectionHighlight(true, true, false, 'chat', false), false);
  assert.equal(shouldShowListSelectionHighlight(true, true, false, 'list', true), false);

  // Verify Index.ets wires the landscape gate into ThreadList and portrait onBackPress never turns on highlight.
  const indexSource = fs.readFileSync(new URL('../entry/src/main/ets/pages/Index.ets', import.meta.url), 'utf8');
  assert.ok(indexSource.includes('shouldShowListSelectionHighlight('));
  assert.ok(indexSource.includes("@Watch('onLandscapeWindowChanged') isLandscapeWindow"));

  const method = indexSource.slice(indexSource.indexOf('  onBackPress()'), indexSource.indexOf('  private projectOptions()'));
  const watchMethod = indexSource.slice(indexSource.indexOf('  private onLandscapeWindowChanged()'), indexSource.indexOf('  private onSettingsSectionChanged()'));
  const compiled = ts.transpileModule(`return class { ${method}\n${watchMethod} }`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const Page = new Function(compiled)();

  let focusListCalled = 0;
  let listFocusedSoonCalled = 0;
  const portraitPage = Object.assign(new Page(), {
    page: 'chat',
    panelOpen: false,
    keyboard: { reset: () => {} },
    isLandscapeWindow: false,
    usesSplitView: () => false,
    composerController: { stopEditing: () => {} },
    composerFocused: true,
    composingText: false,
    composerPreviewText: '',
    keyboardFocusZone: 'chat',
    keyboardNavHighlight: true,
    focusThreadListFromChat: () => { focusListCalled += 1; },
    focusThreadListSoon: () => { listFocusedSoonCalled += 1; }
  });
  assert.equal(portraitPage.onBackPress(), true);
  assert.equal(portraitPage.page, 'sessions');
  assert.equal(portraitPage.keyboardNavHighlight, false);
  assert.equal(focusListCalled, 0);
  assert.equal(listFocusedSoonCalled, 1);

  const landscapePage = Object.assign(new Page(), {
    page: 'chat',
    panelOpen: false,
    keyboard: { reset: () => {} },
    isLandscapeWindow: true,
    usesSplitView: () => true,
    composerFocused: true,
    keyboardFocusZone: 'chat',
    keyboardNavHighlight: true,
    focusThreadListFromChat: () => { focusListCalled += 1; }
  });
  assert.equal(landscapePage.onBackPress(), true);
  assert.equal(landscapePage.page, 'chat');
  assert.equal(focusListCalled, 1);

  // Rotating from landscape back to portrait clears stale keyboardNavHighlight.
  landscapePage.isLandscapeWindow = false;
  landscapePage.onLandscapeWindowChanged();
  assert.equal(landscapePage.keyboardNavHighlight, false);
});

test('KEYBOARD_HELP entries are unique and Index/ThreadList wire pre-IME and focus hosts', () => {
  const actions = KEYBOARD_HELP.map((item) => item.action);
  assert.equal(new Set(actions).size, actions.length);
  assert.ok(KEYBOARD_HELP.some((item) => item.keys.includes('F')));
  assert.ok(KEYBOARD_HELP.some((item) => item.keys.includes('1~9')));
  assert.ok(KEYBOARD_HELP.some((item) => item.keys.includes('Esc')));
  assert.ok(KEYBOARD_HELP.some((item) => item.keys.includes('PageUp')));
  assert.ok(KEYBOARD_HELP.some((item) => item.keys.includes('Shift + ↑ / ↓')));

  const indexSource = fs.readFileSync(new URL('../entry/src/main/ets/pages/Index.ets', import.meta.url), 'utf8');
  const listSource = fs.readFileSync(new URL('../entry/src/main/ets/components/ThreadList.ets', import.meta.url), 'utf8');
  assert.ok(indexSource.includes('meta: event.metaKey === 1'));
  assert.ok(indexSource.includes("this.scrollChatFromKeyboard('up')"));
  assert.ok(indexSource.includes("this.scrollChatFromKeyboard('top')"));
  assert.ok(indexSource.includes(".id('chat-search-input')"));
  assert.ok(indexSource.includes(".id('keyboard-root')"));
  assert.ok(listSource.includes(".id('thread-list-focus')"));
  assert.ok(listSource.includes('.onKeyPreIme((event: KeyEvent): boolean => this.onSearchKeyPreIme(event))'));
});

test('keyboard skips hidden children, counts group headings and keeps a selected Settled row beyond the page', () => {
  const grouped = (id, localId) => ({ ...makeThread(id, localId), group: { id: 'g', name: 'Group' } });
  const shelves = emptyShelves({
    pinned: [grouped('same'), grouped('same', 'env-2')], active: [makeThread('plain')],
    settled: [grouped('first'), makeThread('second'), grouped('third')], settledCount: 3
  });
  const visible = (selectedKey, settledShelfExpanded, toggledThreadGroups) => visibleThreadListEntries(shelves, {
    query: '', selectedKey, settledLimit: 2, settledShelfExpanded, toggledThreadGroups
  }).map(e => [e.key, e.listIndex]);
  assert.deepEqual(visible('env-2:same', true, ['g']),
    [['env-2:same', 1], ['env-1:plain', 2], ['env-1:second', 5]]);
  assert.deepEqual(visible('env-1:third', true, ['g', 'settled:g']),
    [['env-1:plain', 1], ['env-1:first', 4], ['env-1:third', 5], ['env-1:second', 6]]);
  assert.deepEqual(visible('env-1:third', false, ['g']),
    [['env-1:plain', 1], ['env-1:third', 3]]);
});

test('keyboard indexes account for empty folders, preview controls and collapsed folders without entering hidden rows', () => {
  const active = [makeThread('show'), makeThread('hide'), makeThread('selected')];
  const shelves = emptyShelves({ active, snoozedCount: 1, snoozed: [makeThread('sleep')] });
  const projectFolders = [
    { visibleThreads: [], hiddenCount: 0 },
    { visibleThreads: [active[0]], hiddenCount: 1 },
    { visibleThreads: [active[2]], collapsed: true, hiddenCount: 3 }
  ];
  const visible = () => visibleThreadListEntries(shelves, {
    query: '', selectedKey: 'env-1:selected', projectFolders, snoozedShelfExpanded: true
  }).map(e => [e.thread.id, e.listIndex]);
  assert.deepEqual(visible(), [['show', 2], ['selected', 5], ['sleep', 7]]);
  projectFolders[1] = { visibleThreads: active.slice(0, 2), hiddenCount: 0, canShowLess: true };
  assert.deepEqual(visible(), [['show', 2], ['hide', 3], ['selected', 6], ['sleep', 8]]);
});
