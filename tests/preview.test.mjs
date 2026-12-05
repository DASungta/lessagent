import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compile, data } from './load-core.mjs';
import { previewViewport, previewPoint, previewControl, previewCanSend, isPreviewLatencyProbe, previewJpeg,
  previewKey, previewMouse, previewNavigation, previewTabs, previewHistory, PREVIEW_MAX_FRAME_BYTES,
  PREVIEW_MAX_MESSAGE_CHARS, PREVIEW_MAX_SELECT_MESSAGE_CHARS, PREVIEW_MAX_SELECT_OPTIONS,
  PREVIEW_MAX_SELECT_LABEL_CHARS, PREVIEW_MAX_DIALOG_TEXT_CHARS, PREVIEW_SELECT_MENU_OVERSIZED_NOTICE,
  previewDialog, previewDialogChanged, previewDialogDraftReset, previewDialogResponse,
  previewSelectMenu, parsePreviewSelectMenuSafe, previewJsonMessageType, previewSelectMenuClosedId, previewSelectMenuResponse,
  PREVIEW_RESIZE_CHOICES, previewResizeInput, verifyPreviewResize, previewFrameMatchesViewport, previewDecodeSize,
  emptyThreadPreviewTabsState, applyPreviewListResult, applyPreviewEvent, latestPreviewTab } from '../entry/src/main/ets/protocol/Preview.ts';

test('preview coordinates account for letterboxing and reject outside taps', () => {
 const viewport = previewViewport(800,600);
 assert.deepEqual(previewPoint(200,200,400,400,viewport),{x:400,y:300});
 assert.equal(previewPoint(200,20,400,400,viewport),undefined);
 assert.equal(previewPoint(400,200,400,400,viewport),undefined);
 assert.equal(previewPoint(NaN,0,400,400,viewport),undefined);
 assert.throws(()=>previewViewport(0,600)); assert.throws(()=>previewViewport(3840,3840));
});
test('preview requires explicit server control before input; takeover is separate', () => {
 assert.equal(previewCanSend(undefined,'mouse'),false);
 const control = previewControl({canOperate:true,controller:'agent',generation:4,dialog:null});
 assert.equal(previewCanSend(control,'mouse'),false); assert.equal(previewCanSend(control,'takeControl'),true);
 assert.equal(previewCanSend({...control,controller:'another-viewer'},'takeControl'),false);
 assert.equal(previewCanSend({...control,controller:'you'},'mouse'),true);
 assert.equal(previewCanSend({...control,canOperate:false},'takeControl'),false);
 assert.throws(()=>previewControl({canOperate:true,controller:'bad',generation:4}));
});
test('preview input follows upstream key/mouse and JPEG limits', () => {
 assert.deepEqual(previewMouse({x:10,y:20},true),{type:'mouse',action:'down',x:10,y:20,button:'left',buttons:1,clickCount:1,modifiers:0});
 assert.equal(previewKey('Enter',true).text,'\r'); assert.equal(previewKey('Enter',false).text,undefined);
 assert.throws(()=>previewKey('unknown',true));
 assert.throws(()=>previewNavigation('javascript:alert(1)'));
 assert.equal(previewNavigation('http://localhost:3000').url,'http://localhost:3000');
 previewJpeg(Uint8Array.from([255,216,255,217]).buffer);
 assert.throws(()=>previewJpeg(new ArrayBuffer(PREVIEW_MAX_FRAME_BYTES+1)));
 assert.throws(()=>previewJpeg(Uint8Array.from([255,216,0,0]).buffer));
});

const state = { sockets:[], released:0, sourcesReleased:0, decodeGate:null, imageSize:{width:720,height:1280}, throwSource:false, mimeType:'image/jpeg', outputSize:null, outputGate:null, decodeOptions:[] };
class FakeSocket {
 handlers = {}; sent=[]; closed=false;
 on(type,callback) { this.handlers[type]=callback; }
 async connect() { return true; }
 async send(value) { if (this.closed) throw new Error('closed'); this.sent.push(value); return true; }
 async close() { this.closed=true; }
 emit(type,value) { this.handlers[type]?.(undefined,value); }
}
globalThis.__previewTest = {
 webSocket: { createWebSocket() { const socket = new FakeSocket(); state.sockets.push(socket); return socket; } },
 image: { createImageSource() {
  if(state.throwSource) throw new Error('native decoder failed');
  return { async getImageInfo() { return {size:state.imageSize,mimeType:state.mimeType}; },
    async createPixelMap(options) {
      state.decodeOptions.push(options);
      const outputSize = state.outputSize ?? options.desiredSize;
      const gate=state.decodeGate; if(gate) await gate;
      return { async getImageInfo() {
        if (state.outputGate) await state.outputGate;
        return { size: outputSize };
      }, async release() { state.released++; } };
    },
    async release() { state.sourcesReleased++; } };
 } }
};
const wireUrl = new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url).href;
const hostsUrl = new URL('../entry/src/main/ets/protocol/Hosts.ts', import.meta.url).href;
const protocolUrl = new URL('../entry/src/main/ets/protocol/Preview.ts', import.meta.url).href;
const source = (await readFile(new URL('../entry/src/main/ets/services/PreviewStream.ets',import.meta.url),'utf8'))
 .replace("import { webSocket } from '@kit.NetworkKit';",'const webSocket = globalThis.__previewTest.webSocket;')
 .replace("import { image } from '@kit.ImageKit';",'const image = globalThis.__previewTest.image;')
 .replace("'../protocol/Wire'",JSON.stringify(wireUrl))
 .replace("'../protocol/Hosts'",JSON.stringify(hostsUrl))
 .replace("'../protocol/Preview'",JSON.stringify(protocolUrl));
const { PreviewStream } = await import(data(compile(source)));
const tick = () => new Promise(resolve=>setImmediate(resolve));
const jpeg = () => Uint8Array.from([255,216,255,217]).buffer;
const controller = (socket, who='you') => socket.emit('message',JSON.stringify({type:'control',canOperate:true,controller:who,generation:1,dialog:null}));

test('native preview adapter decodes continuous JPEGs, acknowledges and refuses revoked control',async()=>{
 let alive=true; const frames=[]; const failures=[];
 const stream = new PreviewStream(()=>alive); stream.onFrame=f=>frames.push(f); stream.onFailure=m=>failures.push(m);
 await stream.start('wss://example.invalid/api/preview-stream/ws?wsTicket=fixture');
 const socket = state.sockets.at(-1);
 await assert.rejects(stream.send({type:'text',text:'test'}),/控制权/);
 controller(socket); await stream.send({type:'text',text:'test'});
 await stream.send(previewHistory(-1)); await stream.send(previewHistory(1));
 assert.deepEqual(socket.sent.map(value=>JSON.parse(value)).filter(value=>value.type==='history').map(value=>value.delta),[-1,1]);
 socket.emit('message',jpeg()); await tick(); socket.emit('message',jpeg()); await tick();
 assert.equal(frames.length,2); assert.equal(socket.sent.filter(s=>s==='{"type":"ack"}').length,2);
 controller(socket,'agent'); await assert.rejects(stream.send({type:'reload'}),/控制权/);
 alive=false; await assert.rejects(stream.send({type:'takeControl'}),/失效/); assert.equal(socket.closed,true);
 assert.equal(failures.length,0); for(const frame of frames) await frame.release(); stream.stop();
});
test('preview keeps only latest pending frame and discards late decoded frames after stop',async()=>{
 let release; state.decodeGate=new Promise(resolve=>{release=resolve;});
 const stream=new PreviewStream(()=>true); let frames=0; stream.onFrame=()=>{frames++;};
 await stream.start('wss://example.invalid/ws'); const socket=state.sockets.at(-1);
 socket.emit('message',jpeg()); await tick();
 socket.emit('message',jpeg()); socket.emit('message',jpeg());
 assert.equal(socket.sent.filter(s=>s==='{"type":"ack"}').length,1);
 const before=state.released; stream.stop(); release(); state.decodeGate=null; await tick();
 assert.equal(frames,0); assert.equal(state.released,before+1);
});
test('preview rejects oversized decoded image and native decoder exceptions without leaking URLs',async()=>{
 const stream=new PreviewStream(()=>true); const failures=[]; stream.onFailure=m=>failures.push(m);
 state.imageSize={width:8000,height:8000};
 await stream.start('wss://example.invalid/ws?wsTicket=do-not-leak');
 for(let index=0;index<3;index++){state.sockets.at(-1).emit('message',jpeg());await tick();}
 assert.match(failures[0],/尺寸连续超限/); assert.equal(failures.join('').includes('do-not-leak'),false);
 state.imageSize={width:720,height:1280}; state.throwSource=true;
 await stream.start('wss://example.invalid/ws'); state.sockets.at(-1).emit('message',jpeg()); await tick();
 assert.equal(failures.length,2); state.throwSource=false; stream.stop();
});
test('reconnecting a preview ignores all old socket messages and does not replay input',async()=>{
 const stream=new PreviewStream(()=>true); const controls=[]; const failures=[];
 stream.onControl=c=>controls.push(c); stream.onFailure=m=>failures.push(m);
 await stream.start('wss://example.invalid/old'); const old=state.sockets.at(-1); controller(old);
 await stream.send({type:'text',text:'once'});
 await stream.start('wss://example.invalid/new'); const current=state.sockets.at(-1);
 controller(old); old.emit('close',{code:4401,reason:'old'}); old.emit('message',jpeg());
 assert.equal(controls.length,1); assert.equal(failures.length,0); assert.equal(current.sent.length,0);
 await assert.rejects(stream.send({type:'text',text:'other'}),/控制权/);
 stream.stop();
});
const panelSource = (await readFile(new URL('../entry/src/main/ets/components/PreviewPanel.ets',import.meta.url),'utf8'))
 .split('  build() {')[0] + '}';
const panelJs = panelSource.replace("import { image } from '@kit.ImageKit';", '')
 .replace(/^import\s+[^\n]*?from\s+['"](?:\.\/ui\/|\.\.\/common\/Theme)[^'"]*['"];\n/gm, '')
 .replace("'../services/PreviewStream'", JSON.stringify(data(compile(source))))
 .replace("'../protocol/Preview'", JSON.stringify(protocolUrl)).replace(/@(?:Prop|State)\s+/g,'').replace(/@(?:StorageLink|Watch)\([^)]*\)\s*/g,'')
 .replace('@Component\nexport struct PreviewPanel','export class PreviewPanel');
const { PreviewPanel } = await import(data(compile(panelJs)));
test('closing remote preview clears the tab only after confirmed success, never retries failures',async()=>{
 const p=new PreviewPanel(); const tabs=[]; let closes=0; let stops=0;
 p.tabId='tab-a'; p.isCurrent=()=>true; p.onTab=id=>tabs.push(id); p.stream={stop(){stops++;}};
 p.closeTab=async id=>{assert.equal(id,'tab-a');closes++;throw new Error('timeout');};
 await p.closeConfirmed('tab-a');
 assert.equal(closes,1); assert.equal(p.tabId,'tab-a'); assert.equal(stops,0); assert.deepEqual(tabs,[]);
 assert.match(p.error,/不会自动重试/); assert.equal(p.busy,false);
 p.closeTab=async()=>{closes++;}; await p.closeConfirmed('tab-a');
 assert.equal(closes,2); assert.equal(p.tabId,''); assert.equal(stops,1); assert.deepEqual(tabs,['']);
 assert.equal(p.status,'远端页面已关闭');
});
test('closing obsolete tab or late close acknowledgement cannot clear a new environment tab',async()=>{
 const p=new PreviewPanel(); p.tabId='tab-a'; p.isCurrent=()=>true;
 let closes=0; let finish; const tabs=[]; p.onTab=id=>tabs.push(id);
 p.closeTab=async()=>{closes++;await new Promise(resolve=>{finish=resolve;});};
 await p.closeConfirmed('other'); assert.equal(closes,0);
 const closing=p.closeConfirmed('tab-a'); p.generation++; p.tabId='tab-b'; finish(); await closing;
 assert.equal(p.tabId,'tab-b'); assert.deepEqual(tabs,[]);
 p.isCurrent=()=>false; await p.closeConfirmed('tab-b'); assert.equal(closes,1);
});


test('preview tab list only admits server tabs belonging to the requested thread', () => {
 const session={threadId:'thread-a',tabId:'tab-a',runtime:'server',navStatus:{url:'http://localhost:3000',title:'Fixture'}};
 assert.deepEqual(previewTabs({sessions:[session,{...session,threadId:'other',tabId:'other'},{...session,runtime:'desktop',tabId:'desktop'}]},'thread-a'),
  [{tabId:'tab-a',url:'http://localhost:3000',title:'Fixture',zoomFactor:1,viewport:{_tag:'fill'}}]);
 assert.throws(()=>previewTabs({sessions:[session,session]},'thread-a'),/重复/);
 assert.throws(()=>previewTabs({sessions:[{...session,tabId:''}]},'thread-a'),/标识/);
 assert.throws(()=>previewTabs({},'thread-a'),/列表/);
 assert.deepEqual(previewHistory(1),{type:'history',delta:1});
 assert.deepEqual(previewHistory(-1),{type:'history',delta:-1});
 assert.throws(()=>previewHistory(0));
});
test('switching tabs stops old stream and input, never closes remote tabs or takes control',()=>{
 const p=new PreviewPanel(); const selected=[]; let stops=0;
 p.isCurrent=()=>true; p.tabId='a'; p.tabs=[{tabId:'a',url:'http://localhost/a',title:'A'},{tabId:'b',url:'http://localhost/b',title:'B'}];
 p.stream={stop(){stops++;}}; p.input='do not replay'; p.controlling=true; p.canOperate=true;
 p.onTab=id=>selected.push(id); p.selectTab('outside'); assert.equal(stops,0);
 p.selectTab('b'); assert.equal(stops,1); assert.equal(p.tabId,'b'); assert.equal(p.address,'http://localhost/b');
 assert.equal(p.input,''); assert.equal(p.controlling,false); assert.equal(p.stream,undefined); assert.deepEqual(selected,['b']);
 p.newTab(); assert.equal(p.tabId,''); assert.equal(p.address,''); assert.equal(p.tabs.length,2);
 p.foreground=false; p.selectTab('a'); assert.equal(p.tabId,'');
});
test('refresh discards late cross-environment lists and preserves selection on failure',async()=>{
 const p=new PreviewPanel(); p.isCurrent=()=>true; p.tabId='a'; p.tabs=[{tabId:'a',title:'A',url:''}];
 let finish; p.listTabs=()=>new Promise(resolve=>{finish=resolve;});
 const pending=p.refreshTabs(); p.disconnect(); p.tabId='b'; finish([{tabId:'late',title:'Late',url:''}]); await pending;
 assert.equal(p.tabId,'b'); assert.equal(p.tabs[0].tabId,'a');
 p.listTabs=async()=>{throw new Error('offline');}; await p.refreshTabs();
 assert.equal(p.tabId,'b'); assert.equal(p.tabs[0].tabId,'a'); assert.match(p.error,/offline/);
 p.listTabs=async()=>[]; await p.refreshTabs(); assert.equal(p.tabId,''); assert.equal(p.busy,false);
});

test('navigation events read current title and address but preserve unfinished address edits',async()=>{
 const p=new PreviewPanel(); p.isCurrent=()=>true; p.tabId='a'; p.address='http://localhost/alpha';
 let changed; let stopped=0; let url='http://localhost/beta';
 p.watchTabs=callback=>{changed=callback;return()=>{stopped++;};};
 p.listTabs=async()=>[{tabId:'a',title:url.endsWith('beta')?'Beta':'Gamma',url}];
 await p.refreshTabs(); assert.equal(p.address,url); assert.equal(p.tabs[0].title,'Beta');
 p.address='http://localhost/unfinished'; p.addressDirty=true; url='http://localhost/gamma';
 changed(); await tick(); assert.equal(p.address,'http://localhost/unfinished'); assert.equal(p.tabs[0].title,'Gamma');
 p.addressDirty=false; p.addressEditing=true; p.syncAddress(); assert.equal(p.address,url);
 p.addressEditing=false; p.syncAddress(); assert.equal(p.address,url);
 p.disconnect(); assert.equal(stopped,1); url='http://localhost/late'; changed(); await tick();
 assert.equal(p.address,'http://localhost/gamma');
});
test('navigation events during a list read coalesce into one fresh read without publishing stale metadata',async()=>{
 const p=new PreviewPanel(); p.isCurrent=()=>true; p.tabId='a'; p.address='http://localhost/initial';
 let changed; let finish; let reads=0;
 p.watchTabs=callback=>{changed=callback;return()=>{};};
 p.listTabs=async()=>{reads++; if(reads===1) return await new Promise(resolve=>{finish=resolve;});
  return [{tabId:'a',title:'Latest',url:'http://localhost/latest'}];};
 const pending=p.refreshTabs(); changed(); changed(); changed();
 finish([{tabId:'a',title:'Stale',url:'http://localhost/stale'}]); await pending; await tick();
 assert.equal(reads,2); assert.equal(p.address,'http://localhost/latest'); assert.equal(p.tabs[0].title,'Latest');
 assert.equal(p.listing,false); assert.equal(p.listAgain,false);
});

test('resize sends exactly an upstream-compatible viewport and verifies scoped snapshot and CSS zoom', () => {
  const [phone, tablet, desktop] = PREVIEW_RESIZE_CHOICES.map(choice => choice.viewport);
  assert.deepEqual(previewResizeInput('thread', 'tab', phone), {
    threadId: 'thread', tabId: 'tab', viewport: { _tag: 'preset', presetId: 'iphone-12-pro', width: 390, height: 844 }
  });
  assert.equal(tablet.presetId, 'ipad-mini');
  assert.equal(desktop._tag, 'freeform');
  for (const invalid of [{ ...phone, height: 740 }, { ...desktop, width: 239 }, { ...desktop, width: 380.5 }]) {
    assert.throws(() => previewResizeInput('thread', 'tab', invalid), /尺寸/);
  }
  const snapshot = { threadId: 'thread', tabId: 'tab', runtime: 'server', viewport: phone, zoomFactor: 1.25 };
  assert.deepEqual(verifyPreviewResize(snapshot, 'thread', 'tab', phone), { width: 312, height: 675 });
  assert.throws(() => verifyPreviewResize(snapshot, 'thread', 'other', phone), /已变化/);
  assert.throws(() => verifyPreviewResize({ ...snapshot, viewport: tablet }, 'thread', 'tab', phone), /尚未确认/);
  assert.equal(previewFrameMatchesViewport({ width: 312, height: 675 }, phone), true);
  assert.equal(previewFrameMatchesViewport({ width: 1280, height: 800 }, phone), false);
});

test('a viewport event drops an old async decoded frame but still acknowledges it', async () => {
  const stream = new PreviewStream(() => true);
  let release;
  state.decodeGate = new Promise(resolve => { release = resolve; });
  const frames = [];
  stream.onFrame = frame => frames.push(frame);
  await stream.start('wss://example.invalid/ws');
  const socket = state.sockets.at(-1);
  socket.emit('message', jpeg());
  await tick();
  socket.emit('message', JSON.stringify({ type: 'viewport', width: 390, height: 844 }));
  const before = state.released;
  release();
  state.decodeGate = null;
  await tick();
  assert.equal(frames.length, 0);
  assert.equal(state.released, before + 1);
  assert.deepEqual(socket.sent, ['{"type":"ack"}']);
  socket.emit('message', jpeg());
  await tick();
  assert.equal(frames.length, 1);
  for (const frame of frames) await frame.release();
  stream.stop();
});

test('resize freezes touch and reconnects media, waiting for both new viewport and matching JPEG', async () => {
  const panel = new PreviewPanel();
  panel.tabId = 'tab';
  panel.isCurrent = () => true;
  panel.listTabs = async () => [{ tabId: 'tab', url: '', title: 'Fixture' }];
  panel.streamUrl = async () => 'wss://example.invalid/ws';
  await panel.connect();
  const oldSocket = state.sockets.at(-1);
  controller(oldSocket);
  panel.hasTouch = true;
  let finish;
  panel.resizeTab = async (tabId, viewport) => {
    assert.equal(tabId, 'tab');
    assert.equal(viewport.width, 390);
    return await new Promise(resolve => { finish = resolve; });
  };
  const switching = panel.applyResize();
  assert.equal(panel.hasTouch, false);
  assert.equal(panel.busy, true);
  assert.equal(oldSocket.closed, false);
  finish({ width: 390, height: 844 });
  await switching;
  assert.equal(oldSocket.closed, true);
  const socket = state.sockets.at(-1);
  assert.notEqual(socket, oldSocket);
  controller(socket);
  socket.emit('message', JSON.stringify({ type: 'viewport', width: 1280, height: 800 }));
  socket.emit('message', jpeg());
  await tick();
  assert.equal(panel.viewportPending, true);
  socket.emit('message', JSON.stringify({ type: 'viewport', width: 390, height: 844 }));
  assert.equal(panel.viewportPending, true);
  socket.emit('message', jpeg());
  await tick();
  assert.equal(panel.viewportPending, true);
  const originalSize = state.imageSize;
  state.imageSize = { width: 390, height: 844 };
  socket.emit('message', jpeg());
  await tick();
  state.imageSize = originalSize;
  assert.equal(panel.viewportPending, false);
  assert.equal(panel.frameCount, 1);
  assert.equal(panel.viewportLabel, '390 × 844');
  panel.disconnect();
});

test('first-frame timeout offers manual recovery without creating another media connection', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const panel = new PreviewPanel();
  panel.tabId = 'tab';
  panel.isCurrent = () => true;
  panel.streamUrl = async () => 'wss://example.invalid/ws';
  panel.listTabs = async () => [{ tabId: 'tab', title: 'Fixture', url: '' }];
  await panel.connect();
  const socket = state.sockets.at(-1);
  const socketCount = state.sockets.length;
  assert.equal(panel.waitingForFrame, true);
  controller(socket);
  t.mock.timers.tick(12000);
  assert.equal(panel.firstFrameTimedOut, true);
  assert.equal(state.sockets.length, socketCount);
  socket.emit('message', jpeg());
  await tick();
  assert.equal(panel.waitingForFrame, false);
  assert.equal(panel.firstFrameTimedOut, false);
  assert.equal(panel.frameCount, 1);
  panel.disconnect();
});

function newPreviewAttempt() {
  const panel = new PreviewPanel();
  const calls = { tabs: 0, media: 0, prepare: 0 };
  panel.isCurrent = () => true;
  panel.prepareConnection = () => { calls.prepare++; };
  panel.address = 'http://localhost:3000';
  panel.createTab = async () => { calls.tabs++; return 'new'; };
  panel.streamUrl = async id => {
    assert.equal(id, 'new');
    calls.media++;
    return 'wss://example.invalid/ws';
  };
  panel.listTabs = async () => [{ tabId: 'new', title: 'New', url: panel.address }];
  panel.navigate();
  return { panel, calls };
}

test('a newly created tab automatically reattaches its media once without replaying commands', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { panel, calls } = newPreviewAttempt();
  await tick();
  const initialSocket = state.sockets.at(-1);
  controller(initialSocket);
  const preparations = calls.prepare;
  t.mock.timers.tick(3499);
  assert.equal(calls.media, 1);
  t.mock.timers.tick(1);
  await tick();
  const retrySocket = state.sockets.at(-1);
  assert.equal(initialSocket.closed, true);
  assert.notEqual(retrySocket, initialSocket);
  assert.deepEqual({ tabs: calls.tabs, media: calls.media }, { tabs: 1, media: 2 });
  // The only extra prepare is the ordinary metadata refresh after a socket attaches.
  assert.equal(calls.prepare, preparations + 1);
  assert.deepEqual(initialSocket.sent, []);
  assert.deepEqual(retrySocket.sent, []);
  assert.equal(panel.firstFrameRetryTimer, 0);
  t.mock.timers.tick(12000);
  assert.equal(panel.firstFrameTimedOut, true);
  assert.equal(calls.media, 2);
  panel.disconnect();
  assert.equal(panel.firstFrameTimer, 0);
});

test('first frame, failed media, background, changed context and released controls prevent automatic reattach', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const cancel = [
    (_panel, socket) => { socket.emit('message', jpeg()); },
    (_panel, socket) => { socket.emit('error'); },
    panel => { panel.foreground = false; panel.foregroundChanged(); },
    panel => { panel.isCurrent = () => false; },
    panel => { panel.aboutToDisappear(); },
    (_panel, socket) => { controller(socket, 'another-viewer'); },
    (panel, socket) => { controller(socket); return panel.send({ type: 'releaseControl' }); },
  ];
  for (const stop of cancel) {
    const { panel, calls } = newPreviewAttempt();
    await tick();
    assert.ok(panel.firstFrameRetryTimer);
    await stop(panel, state.sockets.at(-1));
    await tick();
    t.mock.timers.tick(3500);
    await tick();
    assert.equal(calls.media, 1);
    assert.equal(panel.firstFrameRetryTimer, 0);
    panel.disconnect();
    assert.equal(panel.firstFrameTimer, 0);
  }
});

test('live frames preserve control labels and stale taps never cross viewer leases', async () => {
  const panel = new PreviewPanel();
  panel.tabId = 'tab'; panel.isCurrent = () => true;
  panel.streamUrl = async () => 'wss://example.invalid/ws';
  panel.listTabs = async () => [{ tabId: 'tab', title: 'Fixture', url: '' }];
  const originalSize = state.imageSize;
  const originalTouchType = globalThis.TouchType;
  globalThis.TouchType = { Down: 0, Up: 1, Cancel: 2 };
  const point = { x: 100, y: 100 };
  const touch = type => ({ type, touches: [point], changedTouches: [point] });
  const transfer = (socket, who, generation, canOperate = true) => socket.emit('message',
    JSON.stringify({ type:'control', canOperate, controller:who, generation, dialog:null }));
  try {
    await panel.connect();
    const socket = state.sockets.at(-1);
    panel.displayWidth = 390; panel.displayHeight = 740;
    socket.emit('message', JSON.stringify({ type: 'viewport', width: 390, height: 740 }));
    state.imageSize = { width: 390, height: 740 };
    transfer(socket, 'another-viewer', 2);
    socket.emit('message', jpeg());
    await tick();
    assert.equal(panel.status, '实时画面');
    assert.equal(panel.controlStatus(), '另一查看器正在控制');
    transfer(socket, 'unclaimed', 3, false);
    socket.emit('message', jpeg());
    await tick();
    assert.equal(panel.controlStatus(), '只读观看');
    transfer(socket, 'you', 4);
    await panel.touch(touch(TouchType.Down));
    transfer(socket, 'another-viewer', 5);
    transfer(socket, 'you', 6);
    await panel.touch(touch(TouchType.Up));
    assert.deepEqual(socket.sent.map(JSON.parse).filter(event => event.type === 'mouse'), []);
    let resolveDown;
    const send = socket.send.bind(socket);
    socket.send = async value => {
      const result = await send(value);
      if (JSON.parse(value).action === 'down') await new Promise(resolve => { resolveDown = resolve; });
      return result;
    };
    await panel.touch(touch(TouchType.Down));
    const pending = panel.touch(touch(TouchType.Up));
    await tick();
    transfer(socket, 'another-viewer', 7);
    transfer(socket, 'you', 8);
    resolveDown();
    await pending;
    assert.deepEqual(socket.sent.map(JSON.parse).filter(event => event.type === 'mouse').map(event => event.action), ['down']);
    socket.send = send;
    await panel.touch(touch(TouchType.Down));
    await panel.touch(touch(TouchType.Up));
    assert.deepEqual(socket.sent.map(JSON.parse).filter(event => event.type === 'mouse').map(event => event.action), ['down', 'down', 'up']);
  } finally {
    panel.disconnect();
    state.imageSize = originalSize;
    globalThis.TouchType = originalTouchType;
  }
});

test('ordinary attach displays a valid frame while mismatched CSS geometry keeps touch and zoom blocked', async () => {
  const panel = new PreviewPanel();
  panel.tabId = 'tab';
  panel.isCurrent = () => true;
  panel.streamUrl = async () => 'wss://example.invalid/ws';
  panel.listTabs = async () => [{ tabId: 'tab', title: 'Fixture', url: '', zoomFactor: 1, viewport: { _tag: 'fill' } }];
  const oldSize = state.imageSize;
  try {
    await panel.connect();
    const socket = state.sockets.at(-1);
    controller(socket);
    socket.emit('message', JSON.stringify({ type: 'viewport', width: 390, height: 740 }));
    state.imageSize = { width: 390, height: 700 };
    socket.emit('message', jpeg());
    await tick();
    assert.ok(panel.frame);
    assert.equal(panel.frameCount, 1);
    assert.equal(panel.viewportPending, true);
    assert.equal(panel.canZoom(), false);
    assert.equal(panel.viewportLabel, '触控坐标待同步');
  } finally {
    panel.disconnect();
    state.imageSize = oldSize;
  }
});

test('oversized frames retain the last valid picture and allow changing zoom before a fresh matching frame', async () => {
  const panel = new PreviewPanel();
  panel.tabId = 'tab'; panel.isCurrent = () => true;
  let zoomFactor = 0.25;
  panel.streamUrl = async () => 'wss://example.invalid/ws';
  panel.listTabs = async () => [{ tabId: 'tab', title: 'Fixture', url: '', zoomFactor,
    viewport: { _tag: 'freeform', width: 390, height: 740 } }];
  const previousSize = state.imageSize;
  try {
    await panel.connect();
    const initial = state.sockets.at(-1);
    controller(initial);
    initial.emit('message', JSON.stringify({ type: 'viewport', width: 1560, height: 2960 }));
    state.imageSize = { width: 675, height: 1280 };
    initial.emit('message', jpeg());
    await tick();
    const lastGood = panel.frame;
    assert.ok(lastGood);
    const releases = state.released;
    state.imageSize = { width: 3120, height: 5920 };
    initial.emit('message', jpeg());
    await tick();
    assert.equal(panel.frame, lastGood);
    assert.equal(state.released, releases);
    assert.equal(panel.frameCount, 1);
    assert.equal(panel.frameSkipped, true);
    assert.equal(panel.inputSuspended(), true);
    assert.equal(panel.canZoom(), true);
    panel.zoomTab = async (_id, requested, css) => {
      assert.deepEqual(css, { width: 1560, height: 2960 });
      zoomFactor = requested;
      return { zoomFactor, viewport: { width: 780, height: 1480 } };
    };
    await panel.applyZoom(0.5);
    assert.equal(panel.frame, lastGood);
    assert.equal(panel.frameCount, 0);
    const changed = state.sockets.at(-1);
    controller(changed);
    changed.emit('message', JSON.stringify({ type: 'viewport', width: 1560, height: 2960 }));
    state.imageSize = { width: 675, height: 1280 };
    changed.emit('message', jpeg());
    await tick();
    assert.equal(panel.frame, lastGood);
    assert.equal(panel.frameSkipped, true);
    changed.emit('message', JSON.stringify({ type: 'viewport', width: 780, height: 1480 }));
    changed.emit('message', jpeg());
    await tick();
    assert.notEqual(panel.frame, lastGood);
    assert.equal(panel.frameSkipped, false);
    assert.equal(panel.inputSuspended(), false);
    assert.equal(panel.viewportPending, false);
  } finally {
    panel.disconnect();
    state.imageSize = previousSize;
  }
});

test('tab zoom uses the confirmed CSS viewport and freezes input until a fresh matching stream frame', async () => {
  const panel = new PreviewPanel();
  const tab = { tabId: 'tab', title: 'Zoom', url: 'http://localhost:3000', viewport: { _tag: 'fill' }, zoomFactor: 1 };
  panel.tabId = tab.tabId;
  panel.isCurrent = () => true;
  panel.streamUrl = async () => 'wss://example.invalid/ws';
  let confirmed = 1;
  panel.listTabs = async () => [{ ...tab, zoomFactor: confirmed }];
  const previousSize = state.imageSize;
  const previousTouchType = globalThis.TouchType;
  globalThis.TouchType = { Down: 0, Up: 1, Cancel: 2 };
  const touch = (type, x, y) => ({ type, touches: [{ x, y }], changedTouches: [{ x, y }] });
  try {
    await panel.connect();
    const previous = state.sockets.at(-1);
    controller(previous, 'unclaimed');
    previous.emit('message', JSON.stringify({ type: 'viewport', width: 800, height: 600 }));
    state.imageSize = { width: 400, height: 300 };
    previous.emit('message', jpeg());
    await tick();
    assert.equal(panel.canZoom(), true);
    assert.equal(panel.canResize(), false);
    panel.zoomTab = async (id, zoom, measured) => {
      assert.equal(id, 'tab');
      assert.equal(zoom, 1.25);
      assert.deepEqual(measured, { width: 800, height: 600 });
      confirmed = zoom;
      return { zoomFactor: zoom, viewport: { width: 640, height: 480 }, viewportTolerance: 1 };
    };
    await panel.applyZoom(1.25);
    assert.equal(previous.closed, true);
    assert.equal(panel.zoomLabel(), '缩放 125%');
    const current = state.sockets.at(-1);
    controller(current);
    current.emit('message', JSON.stringify({ type: 'viewport', width: 800, height: 600 }));
    current.emit('message', jpeg());
    await tick();
    assert.equal(panel.frameCount, 0);
    assert.equal(panel.pendingAdjustment, '缩放');
    await panel.touch(touch(TouchType.Down, 160, 120));
    await panel.touch(touch(TouchType.Up, 160, 120));
    assert.deepEqual(current.sent.map(JSON.parse).filter(event => event.type === 'mouse'), []);
    current.emit('message', JSON.stringify({ type: 'viewport', width: 640, height: 480 }));
    state.imageSize = { width: 400, height: 240 };
    current.emit('message', jpeg());
    await tick();
    assert.equal(panel.frameCount, 0);
    state.imageSize = { width: 400, height: 300 };
    current.emit('message', jpeg());
    await tick();
    assert.equal(panel.pendingAdjustment, '');
    assert.equal(panel.viewportLabel, '640 × 480');
    panel.displayWidth = 320;
    panel.displayHeight = 240;
    await panel.touch(touch(TouchType.Down, 160, 120));
    await panel.touch(touch(TouchType.Up, 160, 120));
    assert.deepEqual(current.sent.map(JSON.parse).filter(event => event.type === 'mouse').map(({ x, y }) => [x,y]),
      [[320,240],[320,240]]);
  } finally {
    panel.disconnect();
    state.imageSize = previousSize;
    globalThis.TouchType = previousTouchType;
  }
});

test('go from a new-tab address starts one creation and existing-tab navigation still needs control', async () => {
  const panel = new PreviewPanel();
  panel.isCurrent = () => true;
  panel.newTab();
  assert.equal(panel.canNavigate(), false);
  panel.address = 'http://localhost:3000';
  assert.equal(panel.canNavigate(), true);
  let creates = 0;
  let finish;
  panel.createTab = () => { creates++; return new Promise(resolve => { finish = resolve; }); };
  panel.streamUrl = async () => 'wss://example.invalid/ws';
  panel.listTabs = async () => [{ tabId: 'new', title: 'New', url: panel.address }];
  panel.navigate();
  panel.navigate();
  assert.equal(creates, 1);
  finish('new');
  await tick();
  assert.equal(panel.tabId, 'new');
  assert.equal(panel.canNavigate(), false);
  controller(state.sockets.at(-1));
  assert.equal(panel.canNavigate(), true);
  panel.disconnect();
});

test('legacy 100% recovery is explicitly confirmed for the selected controlled tab, and failures freeze input until resize', async () => {
  const panel = new PreviewPanel();
  panel.tabId = 'tab';
  panel.isCurrent = () => true;
  panel.requiresZoomRepair = () => true;
  panel.streamUrl = async () => 'wss://example.invalid/ws';
  panel.listTabs = async () => [{ tabId: 'tab', title: 'Legacy', url: '', zoomFactor: 1,
    viewport: { _tag: 'freeform', width: 390, height: 740 } }];
  const originalAlert = globalThis.AlertDialog;
  const originalSize = state.imageSize;
  let dialog;
  globalThis.AlertDialog = { show(value) { dialog = value; } };
  let repairs = 0;
  panel.zoomTab = async (_id, _zoom, _viewport, stillControlled) => {
    assert.equal(stillControlled(), true);
    repairs++;
    throw new Error('unconfirmed');
  };
  try {
    await panel.connect();
    const socket = state.sockets.at(-1);
    socket.emit('message', JSON.stringify({ type: 'viewport', width: 390, height: 740 }));
    state.imageSize = { width: 390, height: 740 };
    socket.emit('message', jpeg());
    await tick();
    controller(socket, 'unclaimed');
    panel.confirmZoomRepair();
    assert.equal(dialog, undefined);
    controller(socket);
    const oldMenu = panel.zoomMenu(panel.tabId, panel.generation, panel.controlRevision);
    controller(socket, 'unclaimed');
    controller(socket);
    oldMenu.find(item => item.value === '100%（恢复）').action();
    assert.equal(dialog, undefined);
    panel.confirmZoomRepair();
    assert.match(dialog.message, /一像素.*网址不会刷新/);
    controller(socket, 'unclaimed');
    controller(socket);
    dialog.secondaryButton.action();
    await tick();
    assert.equal(repairs, 0);
    panel.confirmZoomRepair();
    dialog.secondaryButton.action();
    await tick();
    assert.equal(repairs, 1);
    assert.equal(panel.repairBlocked(), true);
    assert.match(panel.error, /请选择不同的固定尺寸/);
    assert.equal(panel.canResize(), true);
    const sentBefore = socket.sent.length;
    panel.input = 'draft';
    await panel.typeText();
    await panel.sendKey('Enter');
    await panel.send({ type: 'reload' });
    assert.equal(panel.input, 'draft');
    assert.equal(socket.sent.length, sentBefore);
    panel.resizeTab = async () => ({ width: 390, height: 844 });
    await panel.applyResize();
    assert.equal(panel.repairBlocked(), true);
    const recovered = state.sockets.at(-1);
    recovered.emit('message', JSON.stringify({ type: 'viewport', width: 390, height: 844 }));
    state.imageSize = { width: 390, height: 844 };
    recovered.emit('message', jpeg());
    await tick();
    assert.equal(panel.repairBlocked(), false);
  } finally {
    panel.disconnect();
    globalThis.AlertDialog = originalAlert;
    state.imageSize = originalSize;
  }
});

test('resize rejects missing control and an unknown result stops media without a second RPC', async () => {
  const panel = new PreviewPanel();
  panel.isCurrent = () => true;
  panel.tabId = 'current';
  let stopped = 0;
  let attempts = 0;
  panel.stream = { stop() { stopped++; } };
  panel.resizeTab = async () => { attempts++; throw new Error('timeout'); };
  await panel.applyResize();
  assert.equal(attempts, 0);
  panel.canOperate = true;
  panel.controlling = true;
  await panel.applyResize();
  await panel.applyResize();
  assert.equal(attempts, 1);
  assert.equal(stopped, 1);
  assert.equal(panel.viewportPending, true);
  assert.match(panel.error, /未确认/);
  assert.equal(panel.tabId, 'current');
});

test('DPR 2 fallback screenshots decode to bounded proportional PixelMaps', async () => {
  const stream = new PreviewStream(() => true);
  const frames = [];
  let failures = 0;
  stream.onFrame = (frame, size) => frames.push({ frame, size });
  stream.onFailure = () => { failures++; };
  const originalSize = state.imageSize;
  const sources = [{ width: 1536, height: 2048 }, { width: 2560, height: 1600 }];
  try {
    await stream.start('wss://example.invalid/ws');
    const socket = state.sockets.at(-1);
    for (const size of sources) {
      state.imageSize = size;
      socket.emit('message', jpeg());
      await tick();
      const output = frames.at(-1).size;
      const desiredSize = previewDecodeSize(size);
      assert.deepEqual(state.decodeOptions.at(-1), { editable: false, desiredSize });
      assert.deepEqual(output, desiredSize);
      assert.ok(output.width <= 1920 && output.height <= 1920);
      assert.ok(output.width * output.height <= 2073600);
      assert.ok(output.width < size.width && output.height < size.height);
      assert.ok(previewFrameMatchesViewport(output, size));
    }
    assert.equal(failures, 0);
    assert.equal(frames.length, 2);
    assert.deepEqual(socket.sent, ['{"type":"ack"}', '{"type":"ack"}']);
  } finally {
    state.imageSize = originalSize;
    stream.stop();
    for (const { frame } of frames) await frame.release();
  }
});

test('source limits are independent and actual decode output is validated before frame delivery', async () => {
  assert.throws(() => previewDecodeSize({ width: 4097, height: 1 }), /原图尺寸超限/);
  assert.throws(() => previewDecodeSize({ width: 3000, height: 3000 }), /原图尺寸超限/);
  assert.deepEqual(previewDecodeSize({ width: 1, height: 4096 }), { width: 1, height: 1920 });
  const stream = new PreviewStream(() => true);
  let frames = 0;
  const failures = [];
  stream.onFrame = () => { frames++; };
  stream.onFailure = reason => failures.push(reason);
  const originalSize = state.imageSize;
  state.imageSize = { width: 1536, height: 2048 };
  try {
    for (const output of [state.imageSize, { width: 1300, height: 1600 }, { width: 1247, height: 1000 }]) {
      state.outputSize = output;
      const released = state.released;
      const sourcesReleased = state.sourcesReleased;
      await stream.start('wss://example.invalid/ws');
      const socket = state.sockets.at(-1);
      socket.emit('message', jpeg());
      await tick();
      assert.equal(socket.closed, true);
      assert.equal(frames, 0);
      assert.match(failures.at(-1), /输出尺寸超限或比例无效/);
      assert.equal(state.released, released + 1);
      assert.equal(state.sourcesReleased, sourcesReleased + 1);
    }
  } finally {
    state.outputSize = null;
    state.imageSize = originalSize;
    stream.stop();
  }
});

test('a viewport revision that changes during PixelMap validation still discards and acknowledges the old frame', async () => {
  const stream = new PreviewStream(() => true);
  const failures = [];
  let frames = 0;
  let release;
  state.outputGate = new Promise(resolve => { release = resolve; });
  stream.onFrame = () => { frames++; };
  stream.onFailure = reason => failures.push(reason);
  try {
    await stream.start('wss://example.invalid/ws');
    const socket = state.sockets.at(-1);
    socket.emit('message', jpeg());
    await tick();
    socket.emit('message', JSON.stringify({ type: 'viewport', width: 768, height: 1024 }));
    const released = state.released;
    release();
    await tick();
    assert.equal(frames, 0);
    assert.deepEqual(failures, []);
    assert.equal(state.released, released + 1);
    assert.deepEqual(socket.sent, ['{"type":"ack"}']);
  } finally {
    state.outputGate = null;
    stream.stop();
  }
});

test('oversized stills interleaved with 25% live frames are released and acknowledged without decoding', async () => {
  const stream = new PreviewStream(() => true);
  const frames = [];
  let skipped = 0;
  const failures = [];
  stream.onFrame = (frame, size) => frames.push({ frame, size });
  stream.onFrameSkipped = () => { skipped++; };
  stream.onFailure = reason => failures.push(reason);
  const originalSize = state.imageSize;
  try {
    await stream.start('wss://example.invalid/ws');
    const socket = state.sockets.at(-1);
    socket.emit('message', JSON.stringify({ type: 'viewport', width: 1560, height: 2960 }));
    const before = state.decodeOptions.length;
    const releases = state.sourcesReleased;
    const send = socket.send;
    socket.send = async value => {
      if (skipped && frames.length === 0) assert.equal(state.sourcesReleased, releases + skipped);
      return send.call(socket, value);
    };
    state.imageSize = { width: 3120, height: 5920 };
    socket.emit('message', jpeg()); await tick();
    assert.equal(state.decodeOptions.length, before);
    assert.equal(skipped, 1);
    assert.equal(frames.length, 0);
    assert.equal(state.sourcesReleased, releases + 1);
    state.imageSize = { width: 675, height: 1280 };
    socket.emit('message', jpeg()); await tick();
    assert.equal(frames.length, 1);
    assert.deepEqual(frames[0].size, state.imageSize);
    state.imageSize = { width: 3120, height: 5920 };
    socket.emit('message', jpeg()); await tick();
    socket.emit('message', jpeg()); await tick();
    assert.equal(skipped, 2);
    assert.equal(state.decodeOptions.length, before + 1);
    assert.equal(socket.closed, false);
    assert.equal(socket.sent.length, 4);
    assert.deepEqual(failures, []);
  } finally {
    state.imageSize = originalSize;
    stream.stop();
    for (const { frame } of frames) await frame.release();
  }
});

test('three consecutive oversized frames are acknowledged then stop; invalid JPEG or dimensions still fail immediately', async () => {
  const stream = new PreviewStream(() => true);
  let skipped = 0;
  let frames = 0;
  const failures = [];
  stream.onFrameSkipped = () => { skipped++; };
  stream.onFrame = () => { frames++; };
  stream.onFailure = reason => failures.push(reason);
  const originalSize = state.imageSize;
  try {
    await stream.start('wss://example.invalid/ws');
    const socket = state.sockets.at(-1);
    state.imageSize = { width: 3120, height: 5920 };
    const before = state.decodeOptions.length;
    for (let index = 0; index < 3; index++) {
      socket.emit('message', jpeg());
      await tick();
    }
    assert.equal(skipped, 1);
    assert.equal(frames, 0);
    assert.equal(state.decodeOptions.length, before);
    assert.deepEqual(socket.sent, ['{"type":"ack"}', '{"type":"ack"}', '{"type":"ack"}']);
    assert.equal(socket.closed, true);
    assert.match(failures.at(-1), /连续超限/);
    await stream.start('wss://example.invalid/ws');
    state.imageSize = { width: 0, height: 5920 };
    state.sockets.at(-1).emit('message', jpeg()); await tick();
    assert.match(failures.at(-1), /尺寸信息无效/);
    await stream.start('wss://example.invalid/ws');
    state.imageSize = { width: 3120, height: 5920 };
    state.mimeType = 'image/png';
    state.sockets.at(-1).emit('message', jpeg()); await tick();
    assert.match(failures.at(-1), /格式无效/);
    await stream.start('wss://example.invalid/ws');
    state.sockets.at(-1).emit('message', new ArrayBuffer(PREVIEW_MAX_FRAME_BYTES + 1)); await tick();
    assert.match(failures.at(-1), /帧无效或超过/);
    await stream.start('wss://example.invalid/ws');
    state.sockets.at(-1).emit('message', Uint8Array.from([1, 2, 3, 4]).buffer); await tick();
    assert.match(failures.at(-1), /帧无效或超过/);
    assert.equal(skipped, 1);
    assert.equal(failures.length, 5);
  } finally {
    state.mimeType = 'image/jpeg';
    state.imageSize = originalSize;
    stream.stop();
  }
});

test('thread browser preview state tracks server tabs across list/event races, restarts, and closures', () => {
  const makeSession = (tabId, url, title, updatedAt, runtime = 'server', threadId = 'thread-a') => ({
    threadId,
    tabId,
    runtime,
    navStatus: { _tag: 'Success', url, title },
    updatedAt
  });

  // Event arrives before initial preview.list completes; older list must replay newer event.
  let tracked = emptyThreadPreviewTabsState();
  let step = applyPreviewEvent(tracked, {
    type: 'opened',
    threadId: 'thread-a',
    tabId: 'tab-2',
    serverEpoch: 'epoch-1',
    revision: 5,
    createdAt: '2026-01-01T00:01:00.000Z',
    snapshot: makeSession('tab-2', 'https://example.com/2', 'Second', '2026-01-01T00:01:00.000Z')
  }, 'thread-a');
  assert.equal(step.needsListRefresh, false);
  assert.deepEqual(step.state.tabs.map(tab => tab.tabId), ['tab-2']);

  tracked = applyPreviewListResult(step.state, {
    serverEpoch: 'epoch-1',
    revision: 4,
    sessions: [
      makeSession('tab-1', 'https://example.com/1', 'First', '2026-01-01T00:00:30.000Z'),
      makeSession('desktop-1', 'https://example.com/d', 'Desktop', '2026-01-01T00:00:40.000Z', 'desktop'),
      makeSession('other-1', 'https://example.com/o', 'Other', '2026-01-01T00:00:45.000Z', 'server', 'thread-b')
    ]
  }, 'thread-a');
  assert.equal(tracked.listed, true);
  assert.deepEqual(tracked.tabs.map(tab => tab.tabId), ['tab-1', 'tab-2']);
  assert.equal(latestPreviewTab(tracked.tabs)?.tabId, 'tab-2');

  // Navigation and load failure keep tab active while updating metadata.
  step = applyPreviewEvent(tracked, {
    type: 'navigated',
    threadId: 'thread-a',
    tabId: 'tab-1',
    serverEpoch: 'epoch-1',
    revision: 6,
    createdAt: '2026-01-01T00:02:00.000Z',
    snapshot: makeSession('tab-1', 'https://example.com/1-next', 'First Next', '2026-01-01T00:02:00.000Z')
  }, 'thread-a');
  tracked = step.state;
  assert.equal(tracked.tabs.find(tab => tab.tabId === 'tab-1')?.title, 'First Next');
  assert.equal(latestPreviewTab(tracked.tabs)?.tabId, 'tab-1');

  // Closing removes only that tab.
  step = applyPreviewEvent(tracked, {
    type: 'closed',
    threadId: 'thread-a',
    tabId: 'tab-2',
    serverEpoch: 'epoch-1',
    revision: 7,
    createdAt: '2026-01-01T00:03:00.000Z'
  }, 'thread-a');
  tracked = step.state;
  assert.deepEqual(tracked.tabs.map(tab => tab.tabId), ['tab-1']);

  // Server epoch change requests a fresh list instead of trusting stale revisions.
  step = applyPreviewEvent(tracked, {
    type: 'opened',
    threadId: 'thread-a',
    tabId: 'tab-3',
    serverEpoch: 'epoch-2',
    revision: 1,
    createdAt: '2026-01-01T00:04:00.000Z',
    snapshot: makeSession('tab-3', 'https://example.com/3', 'Third', '2026-01-01T00:04:00.000Z')
  }, 'thread-a');
  assert.equal(step.needsListRefresh, true);
});

test('PreviewPanel auto-connects on initial open only when requested with an active tab', async () => {
  const panel = new PreviewPanel();
  panel.isCurrent = () => true;
  panel.initialTabId = 'tab-live';
  panel.initialUrl = 'https://example.com/live';
  panel.autoConnect = true;
  let streamCalls = 0;
  let listCalls = 0;
  panel.streamUrl = async (tabId) => {
    streamCalls++;
    assert.equal(tabId, 'tab-live');
    return 'wss://example.invalid/ws';
  };
  panel.listTabs = async () => {
    listCalls++;
    return [{ tabId: 'tab-live', url: 'https://example.com/live', title: 'Live' }];
  };
  panel.aboutToAppear();
  await tick();
  await tick();
  assert.equal(streamCalls, 1);
  assert.equal(listCalls, 1);
  assert.equal(panel.tabId, 'tab-live');
  panel.disconnect();

  const manualPanel = new PreviewPanel();
  manualPanel.isCurrent = () => true;
  manualPanel.initialTabId = 'tab-manual';
  manualPanel.initialUrl = 'https://example.com/manual';
  manualPanel.autoConnect = false;
  let manualStreamCalls = 0;
  let manualListCalls = 0;
  manualPanel.streamUrl = async () => { manualStreamCalls++; return 'wss://example.invalid/ws'; };
  manualPanel.listTabs = async () => {
    manualListCalls++;
    return [{ tabId: 'tab-manual', url: 'https://example.com/manual', title: 'Manual' }];
  };
  manualPanel.aboutToAppear();
  await tick();
  assert.equal(manualStreamCalls, 0);
  assert.equal(manualListCalls, 1);
  manualPanel.disconnect();
});

test('6B-5 #35046: previewControl & dialog helpers parse auth/prompt/confirm/alert/beforeunload and wipe passwords on any change', () => {
  assert.equal(PREVIEW_MAX_MESSAGE_CHARS, 65536);
  assert.equal(PREVIEW_MAX_SELECT_MESSAGE_CHARS, 512 * 1024);
  assert.equal(PREVIEW_MAX_SELECT_OPTIONS, 2000);
  assert.equal(PREVIEW_MAX_SELECT_LABEL_CHARS, 150);
  assert.equal(PREVIEW_MAX_DIALOG_TEXT_CHARS, 4000);

  const authControl = previewControl({
    canOperate: true,
    controller: 'you',
    generation: 2,
    dialog: {
      type: 'auth',
      message: 'https://private.local asks you to sign in.',
      defaultValue: '',
      authChallengeId: 'challenge-1'
    }
  });
  assert.deepEqual(authControl.dialog, {
    type: 'auth',
    message: 'https://private.local asks you to sign in.',
    defaultValue: '',
    authChallengeId: 'challenge-1'
  });

  // All 5 dialog types parse and clamp text without splitting surrogate pairs
  for (const type of ['alert', 'confirm', 'prompt', 'beforeunload']) {
    const parsed = previewDialog({
      type,
      message: 'a'.repeat(3999) + '😀',
      defaultValue: 'b'.repeat(4010)
    });
    assert.equal(parsed.type, type);
    assert.equal(parsed.message, 'a'.repeat(3999));
    assert.equal(parsed.message.isWellFormed(), true);
    assert.equal(parsed.defaultValue.length, 4000);
  }
  assert.equal(previewDialog(null), null);
  assert.equal(previewDialog(undefined), null);

  // Invalid dialogs throw
  for (const bad of [
    'alert',
    [],
    { type: 'unknown', message: '', defaultValue: '' },
    { type: 'alert', message: 123, defaultValue: '' },
    { type: 'alert', message: '', defaultValue: null },
    { type: 'auth', message: 'sign in', defaultValue: '' },
    { type: 'auth', message: 'sign in', defaultValue: '', authChallengeId: '' },
    { type: 'auth', message: 'sign in', defaultValue: '', authChallengeId: '   ' },
    { type: 'auth', message: 'sign in', defaultValue: '', authChallengeId: 'x'.repeat(257) },
    { type: 'auth', message: 'sign in', defaultValue: '', authChallengeId: 'bad\nid' }
  ]) {
    assert.throws(() => previewControl({ canOperate: true, controller: 'you', generation: 1, dialog: bad }), /预览控制状态无效/);
  }

  // previewCanSend for dialog and selectMenu strictly requires canOperate && controller === 'you'
  for (const type of ['dialog', 'selectMenu']) {
    assert.equal(previewCanSend(authControl, type), true);
    assert.equal(previewCanSend({ ...authControl, canOperate: false }, type), false);
    assert.equal(previewCanSend({ ...authControl, controller: 'agent' }, type), false);
    assert.equal(previewCanSend({ ...authControl, controller: 'another-viewer' }, type), false);
    assert.equal(previewCanSend({ ...authControl, controller: 'unclaimed' }, type), false);
    assert.equal(previewCanSend(undefined, type), false);
  }

  // Draft reset wipes password on any change and preserves only on identical dialog
  const auth1 = authControl.dialog;
  const auth2 = { ...auth1, authChallengeId: 'challenge-2' };
  const prompt1 = { type: 'prompt', message: 'Name?', defaultValue: 'default-name' };
  assert.equal(previewDialogChanged(null, null), false);
  assert.equal(previewDialogChanged(auth1, auth1), false);
  assert.equal(previewDialogChanged(auth1, auth2), true);
  assert.equal(previewDialogChanged(auth1, null), true);

  assert.deepEqual(
    previewDialogDraftReset(auth1, auth1, { promptText: '', username: 'alice', password: 'secret' }),
    { promptText: '', username: 'alice', password: 'secret' }
  );
  assert.deepEqual(
    previewDialogDraftReset(auth1, auth2, { promptText: '', username: 'alice', password: 'secret' }),
    { promptText: '', username: '', password: '' }
  );
  assert.deepEqual(
    previewDialogDraftReset(auth1, null, { promptText: '', username: 'alice', password: 'secret' }),
    { promptText: '', username: '', password: '' }
  );
  assert.deepEqual(
    previewDialogDraftReset(auth1, prompt1, { promptText: '', username: 'alice', password: 'secret' }),
    { promptText: 'default-name', username: '', password: '' }
  );
  assert.deepEqual(
    previewDialogDraftReset(prompt1, prompt1, { promptText: 'typed', username: '', password: 'leak' }),
    { promptText: 'typed', username: '', password: '' }
  );

  // Dialog response builders
  assert.deepEqual(
    previewDialogResponse(auth1, true, { username: 'alice', password: 'p@ss' }),
    { type: 'dialog', accept: true, authChallengeId: 'challenge-1', username: 'alice', password: 'p@ss' }
  );
  assert.deepEqual(
    previewDialogResponse(auth1, false, { username: 'alice', password: 'p@ss' }),
    { type: 'dialog', accept: false, authChallengeId: 'challenge-1' }
  );
  assert.throws(() => previewDialogResponse({ type: 'auth', message: 'x', defaultValue: '' }, true, { username: 'a', password: 'b' }));
  assert.throws(() => previewDialogResponse(auth1, true, { username: 'a', password: 'p'.repeat(4001) }));
  assert.deepEqual(previewDialogResponse(prompt1, true, { promptText: 'hello' }), { type: 'dialog', accept: true, promptText: 'hello' });
  assert.deepEqual(previewDialogResponse(prompt1, false, { promptText: 'hello' }), { type: 'dialog', accept: false });
  assert.deepEqual(previewDialogResponse({ type: 'confirm', message: 'Sure?', defaultValue: '' }, true), { type: 'dialog', accept: true });
  assert.deepEqual(previewDialogResponse({ type: 'beforeunload', message: '', defaultValue: '' }, false), { type: 'dialog', accept: false });
  assert.deepEqual(previewDialogResponse({ type: 'alert', message: 'Hi', defaultValue: '' }, true), { type: 'dialog', accept: true });
});

test('6B-5 #31561: previewSelectMenu & response validate geometry, option caps, clamping, and disabled indices', () => {
  const menu = previewSelectMenu({
    id: 'sel-1',
    options: [
      { label: 'First', disabled: false },
      { label: 'x'.repeat(149) + '😀', disabled: false },
      { label: 'Disabled Item', disabled: true }
    ],
    selectedIndex: 0,
    x: 10,
    y: 20,
    width: 120,
    height: 36
  });
  assert.equal(menu.id, 'sel-1');
  assert.equal(menu.options.length, 3);
  assert.equal(menu.options[1].label, 'x'.repeat(149));
  assert.equal(menu.options[1].label.isWellFormed(), true);
  assert.deepEqual(previewSelectMenuResponse(menu, 1), { type: 'selectMenu', id: 'sel-1', index: 1 });
  assert.throws(() => previewSelectMenuResponse(menu, 2), /不可选择/);
  assert.throws(() => previewSelectMenuResponse(menu, -1), /索引无效/);
  assert.throws(() => previewSelectMenuResponse(menu, 3), /索引无效/);
  assert.throws(() => previewSelectMenuResponse(menu, 1.5), /索引无效/);

  assert.equal(previewSelectMenuClosedId({ id: 'sel-1' }), 'sel-1');
  assert.equal(previewSelectMenuClosedId({ id: '' }), '');
  assert.equal(previewSelectMenuClosedId({ id: 123 }), '');
  assert.equal(previewSelectMenuClosedId({}), '');

  // Rejects > 2000 options and malformed payloads
  const tooMany = Array.from({ length: PREVIEW_MAX_SELECT_OPTIONS + 1 }, (_, i) => ({ label: String(i), disabled: false }));
  assert.throws(() => previewSelectMenu({ id: 's', options: tooMany, selectedIndex: 0, x: 0, y: 0, width: 10, height: 10 }), /无效/);
  assert.throws(() => previewSelectMenu({ id: 's', options: [{ label: 'a', disabled: false }], selectedIndex: 2, x: 0, y: 0, width: 10, height: 10 }), /无效/);
  assert.throws(() => previewSelectMenu({ id: 's', options: [{ label: 'a', disabled: 'no' }], selectedIndex: 0, x: 0, y: 0, width: 10, height: 10 }), /无效/);
  assert.throws(() => previewSelectMenu({ id: 's', options: [], selectedIndex: -1, x: 0, y: 0, width: -1, height: 10 }), /无效/);
  assert.equal(previewSelectMenu({ id: 's', options: [], selectedIndex: -1, x: 0, y: 0, width: 0, height: 0 }).selectedIndex, -1);
});

test('6B-5: PreviewStream handles selectMenu size budget, control gating, stale closed IDs, and secret-free send failures', async () => {
  const stream = new PreviewStream(() => true);
  const menus = [];
  const failures = [];
  stream.onSelectMenu = m => menus.push(m);
  stream.onFailure = f => failures.push(f);
  await stream.start('wss://example.invalid/ws');
  const socket = state.sockets.at(-1);

  // Non-controller receives selectMenu -> ignored
  controller(socket, 'agent');
  socket.emit('message', JSON.stringify({
    type: 'selectMenu', id: 'm-ignored', options: [{ label: 'A', disabled: false }], selectedIndex: 0, x: 0, y: 0, width: 50, height: 20
  }));
  assert.equal(menus.length, 0);

  // Controller receives large selectMenu (> 64 KiB, <= 512 KiB) -> accepted!
  controller(socket, 'you');
  const bigOptions = Array.from({ length: 1200 }, (_, i) => ({ label: 'Option_' + String(i).padStart(4, '0') + '_' + 'z'.repeat(60), disabled: false }));
  const bigMsg = JSON.stringify({ type: 'selectMenu', id: 'm-big', options: bigOptions, selectedIndex: 5, x: 1, y: 2, width: 100, height: 30 });
  assert.ok(bigMsg.length > PREVIEW_MAX_MESSAGE_CHARS && bigMsg.length <= PREVIEW_MAX_SELECT_MESSAGE_CHARS);
  socket.emit('message', bigMsg);
  assert.equal(menus.length, 1);
  assert.equal(menus[0].id, 'm-big');

  // Stale selectMenuClosed ID is ignored; matching ID closes it
  socket.emit('message', JSON.stringify({ type: 'selectMenuClosed', id: 'm-stale' }));
  assert.equal(menus.length, 1);
  socket.emit('message', JSON.stringify({ type: 'selectMenuClosed', id: 'm-big' }));
  assert.equal(menus.length, 2);
  assert.equal(menus[1], undefined);

  // Re-open menu then lose control -> clears active menu automatically
  socket.emit('message', JSON.stringify({
    type: 'selectMenu', id: 'm-2', options: [{ label: 'B', disabled: false }], selectedIndex: 0, x: 0, y: 0, width: 50, height: 20
  }));
  assert.equal(menus.length, 3);
  assert.equal(menus[2].id, 'm-2');
  controller(socket, 'another-viewer');
  assert.equal(menus.length, 4);
  assert.equal(menus[3], undefined);
  assert.equal(failures.length, 0);

  // Non-selectMenu message > 64 KiB fails stream
  const oversizedControl = JSON.stringify({ type: 'viewport', width: 100, height: 100, pad: 'x'.repeat(PREVIEW_MAX_MESSAGE_CHARS) });
  socket.emit('message', oversizedControl);
  assert.equal(failures.length, 1);
  assert.match(failures[0], /超过限额/);

  // send() failure must NEVER leak passwords into onFailure or thrown Error
  await stream.start('wss://example.invalid/ws');
  const socket2 = state.sockets.at(-1);
  controller(socket2, 'you');
  const secret = 'SuperSecretPassword!987654';
  socket2.send = async () => { throw new Error('boom echoing ' + secret); };
  await assert.rejects(
    stream.send({ type: 'dialog', accept: true, authChallengeId: 'ch-1', username: 'bob', password: secret }),
    err => !err.message.includes(secret)
  );
  assert.equal(failures.at(-1).includes(secret), false);
  stream.stop();
});

test('6B-5: PreviewPanel handles pre-first-frame HTTP Auth, wipes password before send, blocks canvas touch, and manages select overlays', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const originalTouchType = globalThis.TouchType;
  globalThis.TouchType = { Down: 0, Up: 1, Cancel: 2 };
  const originalSize = state.imageSize;
  const { panel, calls } = newPreviewAttempt();
  try {
    await tick();
    const socket = state.sockets.at(-1);
    assert.ok(panel.firstFrameRetryTimer);
    assert.ok(panel.firstFrameTimer);

    // Pre-first-frame HTTP Auth arrives -> cancels both timers, no timeout, no legacy error!
    socket.emit('message', JSON.stringify({
      type: 'control',
      canOperate: true,
      controller: 'you',
      generation: 1,
      dialog: { type: 'auth', message: 'https://intranet.local asks you to sign in.', defaultValue: '', authChallengeId: 'ch-1' }
    }));
    assert.equal(panel.error, '');
    assert.equal(panel.status, '等待登录验证');
    assert.equal(panel.firstFrameRetryTimer, 0);
    assert.equal(panel.firstFrameTimer, 0);
    assert.equal(panel.firstFrameTimedOut, false);
    assert.equal(panel.dialog?.type, 'auth');

    t.mock.timers.tick(15000);
    await tick();
    assert.equal(calls.media, 1);
    assert.equal(panel.firstFrameTimedOut, false);

    // Submitting auth wipes authPassword IMMEDIATELY BEFORE awaiting socket.send
    panel.authUsername = 'alice';
    panel.authPassword = 'top-secret-value';
    let releaseSend;
    const origSend = socket.send.bind(socket);
    socket.send = async value => {
      assert.equal(panel.authPassword, '', 'password must already be wiped before socket.send resolves');
      await new Promise(resolve => { releaseSend = resolve; });
      return origSend(value);
    };
    const submitting = panel.submitDialog(true);
    assert.equal(panel.authPassword, '');
    releaseSend();
    await submitting;
    socket.send = origSend;
    assert.deepEqual(JSON.parse(socket.sent.at(-1)), {
      type: 'dialog',
      accept: true,
      authChallengeId: 'ch-1',
      username: 'alice',
      password: 'top-secret-value'
    });

    // Re-challenge with new authChallengeId resets drafts; cancel sends accept: false + authChallengeId only
    panel.authUsername = 'alice';
    panel.authPassword = 'retry-pw';
    socket.emit('message', JSON.stringify({
      type: 'control',
      canOperate: true,
      controller: 'you',
      generation: 2,
      dialog: { type: 'auth', message: 'https://intranet.local asks you to sign in.', defaultValue: '', authChallengeId: 'ch-2' }
    }));
    assert.equal(panel.authUsername, '');
    assert.equal(panel.authPassword, '');
    await panel.submitDialog(false);
    assert.deepEqual(JSON.parse(socket.sent.at(-1)), {
      type: 'dialog',
      accept: false,
      authChallengeId: 'ch-2'
    });

    // Dialog clears -> first frame displays -> canvas touch blocked when selectMenu is open
    controller(socket, 'you');
    assert.equal(panel.dialog, null);
    panel.displayWidth = 390; panel.displayHeight = 740;
    socket.emit('message', JSON.stringify({ type: 'viewport', width: 390, height: 740 }));
    state.imageSize = { width: 390, height: 740 };
    socket.emit('message', jpeg());
    await tick();
    assert.equal(panel.status, '实时画面');

    socket.emit('message', JSON.stringify({
      type: 'selectMenu',
      id: 'sel-42',
      options: [{ label: 'One', disabled: false }, { label: 'Two', disabled: true }, { label: 'Three', disabled: false }],
      selectedIndex: 0,
      x: 10, y: 20, width: 100, height: 32
    }));
    assert.equal(panel.selectMenu?.id, 'sel-42');

    // Touch on canvas while selectMenu is open sends ZERO mouse events
    const sentBeforeTouch = socket.sent.length;
    await panel.touch({ type: TouchType.Down, touches: [{ x: 100, y: 100 }], changedTouches: [{ x: 100, y: 100 }] });
    await panel.touch({ type: TouchType.Up, touches: [{ x: 100, y: 100 }], changedTouches: [{ x: 100, y: 100 }] });
    assert.equal(socket.sent.length, sentBeforeTouch);

    // Disabled option is rejected without sending
    await panel.chooseSelectOption(1);
    assert.match(panel.error, /不可选择/);
    assert.equal(socket.sent.length, sentBeforeTouch);
    assert.equal(panel.selectMenu?.id, 'sel-42');

    // Valid option sends selectMenu response and clears overlay
    await panel.chooseSelectOption(2);
    assert.equal(panel.selectMenu, undefined);
    assert.deepEqual(JSON.parse(socket.sent.at(-1)), { type: 'selectMenu', id: 'sel-42', index: 2 });

    // Local dismiss sends NOTHING over WebSocket
    socket.emit('message', JSON.stringify({
      type: 'selectMenu',
      id: 'sel-43',
      options: [{ label: 'Only', disabled: false }],
      selectedIndex: 0,
      x: 0, y: 0, width: 100, height: 30
    }));
    const sentBeforeDismiss = socket.sent.length;
    panel.dismissSelectMenu();
    assert.equal(panel.selectMenu, undefined);
    assert.equal(socket.sent.length, sentBeforeDismiss);

    // Backgrounding clears all interactive overlays and wipes authPassword
    socket.emit('message', JSON.stringify({
      type: 'control',
      canOperate: true,
      controller: 'you',
      generation: 3,
      dialog: { type: 'auth', message: 'Sign in', defaultValue: '', authChallengeId: 'ch-3' }
    }));
    panel.authUsername = 'u';
    panel.authPassword = 'p';
    panel.foreground = false;
    panel.foregroundChanged();
    assert.equal(panel.dialog, null);
    assert.equal(panel.authUsername, '');
    assert.equal(panel.authPassword, '');
    assert.equal(panel.selectMenu, undefined);
  } finally {
    panel.disconnect();
    state.imageSize = originalSize;
    globalThis.TouchType = originalTouchType;
  }

  // Static check on PreviewPanel.ets UI overlay contract
  const rawPanel = await readFile(new URL('../entry/src/main/ets/components/PreviewPanel.ets', import.meta.url), 'utf8');
  assert.equal(rawPanel.includes('远端网页有对话框待处理，请在桌面端处理'), false);
  assert.match(rawPanel, /InputType\.Password[\s\S]*?\.enableAutoFill\(false\)/);
  assert.match(rawPanel, /请先取得控制权后回应/);
});

test('Finding #9: oversized selectMenu is silently ignored by non-controllers and emits a non-fatal notice for controllers without closing the stream', async () => {
  // Unit coverage for parsePreviewSelectMenuSafe and previewJsonMessageType
  const over2000Options = Array.from({ length: PREVIEW_MAX_SELECT_OPTIONS + 1 }, (_, i) => ({ label: String(i), disabled: false }));
  const safeOversizedCount = parsePreviewSelectMenuSafe({
    id: 'sel-over-count',
    options: over2000Options,
    selectedIndex: PREVIEW_MAX_SELECT_OPTIONS,
    x: 10, y: 20, width: 120, height: 32
  });
  assert.equal(safeOversizedCount.ok, false);
  assert.equal(safeOversizedCount.oversized, true);
  assert.equal(safeOversizedCount.reason, PREVIEW_SELECT_MENU_OVERSIZED_NOTICE);

  const safeOversizedChars = parsePreviewSelectMenuSafe({
    id: 'sel-over-chars',
    options: [{ label: 'a', disabled: false }],
    selectedIndex: 0,
    x: 0, y: 0, width: 100, height: 30
  }, PREVIEW_MAX_SELECT_MESSAGE_CHARS + 1);
  assert.equal(safeOversizedChars.ok, false);
  assert.equal(safeOversizedChars.oversized, true);

  const safeMalformed = parsePreviewSelectMenuSafe({
    id: 'sel-bad',
    options: 'not-an-array',
    selectedIndex: 0,
    x: 0, y: 0, width: 100, height: 30
  });
  assert.equal(safeMalformed.ok, false);
  assert.equal(safeMalformed.oversized, false);

  assert.equal(previewJsonMessageType('{"type":"selectMenu","id":"1","options":[]}'), 'selectMenu');
  assert.equal(previewJsonMessageType('{"id":"1","options":[{"label":"\\"type\\":\\"viewport\\""}],"type":"selectMenu"}'), 'selectMenu');
  assert.equal(previewJsonMessageType('{"nested":{"type":"selectMenu"},"type":"viewport"}'), 'viewport');
  assert.equal(previewJsonMessageType('{"pad":"\\"type\\":\\"selectMenu\\"","type":"viewport"}'), 'viewport');

  // 1) Non-controller receiving a 3,000-option selectMenu (both <= 512 KiB and > 512 KiB) ignores it and stays connected
  const stream = new PreviewStream(() => true);
  const menus = [];
  const notices = [];
  const failures = [];
  const frames = [];
  stream.onSelectMenu = m => menus.push(m);
  stream.onNotice = n => notices.push(n);
  stream.onFailure = f => failures.push(f);
  stream.onFrame = f => frames.push(f);
  await stream.start('wss://example.invalid/ws');
  const socket = state.sockets.at(-1);

  controller(socket, 'agent');
  const options3000 = Array.from({ length: 3000 }, (_, i) => ({ label: 'o' + i, disabled: false }));
  const msg3000 = JSON.stringify({
    type: 'selectMenu', id: 'm-3000', options: options3000, selectedIndex: 0, x: 0, y: 0, width: 80, height: 24
  });
  assert.ok(msg3000.length <= PREVIEW_MAX_SELECT_MESSAGE_CHARS);
  socket.emit('message', msg3000);

  const hugeOptions = Array.from({ length: 3000 }, (_, i) => ({ label: 'Opt_' + i + '_' + 'k'.repeat(200), disabled: false }));
  const hugeSelectMsg = JSON.stringify({
    type: 'selectMenu', id: 'm-huge', options: hugeOptions, selectedIndex: 0, x: 0, y: 0, width: 80, height: 24
  });
  assert.ok(hugeSelectMsg.length > PREVIEW_MAX_SELECT_MESSAGE_CHARS);
  socket.emit('message', hugeSelectMsg);

  assert.equal(socket.closed, false);
  assert.equal(failures.length, 0);
  assert.equal(menus.length, 0);
  assert.equal(notices.length, 0);

  // Subsequent frame still decodes for non-controller
  socket.emit('message', jpeg());
  await tick();
  assert.equal(frames.length, 1);

  // 2) Controller receiving a 2,001-option selectMenu (<= 512 KiB) gets non-fatal notice, clears prior menu, stays connected
  controller(socket, 'you');
  socket.emit('message', JSON.stringify({
    type: 'selectMenu', id: 'm-small', options: [{ label: 'One', disabled: false }], selectedIndex: 0, x: 0, y: 0, width: 50, height: 20
  }));
  assert.equal(menus.length, 1);
  assert.equal(menus[0].id, 'm-small');

  const msg2001 = JSON.stringify({
    type: 'selectMenu', id: 'm-2001', options: over2000Options, selectedIndex: 1, x: 0, y: 0, width: 80, height: 24
  });
  assert.ok(msg2001.length <= PREVIEW_MAX_SELECT_MESSAGE_CHARS);
  socket.emit('message', msg2001);
  assert.equal(socket.closed, false);
  assert.equal(failures.length, 0);
  assert.equal(menus.at(-1), undefined);
  assert.equal(notices.length, 1);
  assert.equal(notices[0], PREVIEW_SELECT_MENU_OVERSIZED_NOTICE);

  // Subsequent frame still decodes after > 2000 options selectMenu
  socket.emit('message', jpeg());
  await tick();
  assert.equal(frames.length, 2);

  // 3) Controller receiving > 512 KiB selectMenu gets non-fatal notice and continues receiving frames
  socket.emit('message', hugeSelectMsg);
  assert.equal(socket.closed, false);
  assert.equal(failures.length, 0);
  assert.equal(notices.length, 2);
  assert.equal(notices[1], PREVIEW_SELECT_MENU_OVERSIZED_NOTICE);

  socket.emit('message', jpeg());
  await tick();
  assert.equal(frames.length, 3);

  // 4) Non-selectMenu message > 512 KiB (even with embedded selectMenu text) still fails stream
  const spoofedHuge = JSON.stringify({
    type: 'viewport',
    width: 100,
    height: 100,
    pad: '"type":"selectMenu"'.repeat(35000)
  });
  assert.ok(spoofedHuge.length > PREVIEW_MAX_SELECT_MESSAGE_CHARS);
  socket.emit('message', spoofedHuge);
  assert.equal(socket.closed, true);
  assert.equal(failures.length, 1);
  assert.match(failures[0], /超过限额/);

  for (const frame of frames) await frame.release();
  stream.stop();

  // 5) PreviewPanel wires onNotice to update status and clear selectMenu without disconnecting
  const panel = new PreviewPanel();
  panel.tabId = 'tab-sel';
  panel.isCurrent = () => true;
  panel.streamUrl = async () => 'wss://example.invalid/ws';
  panel.listTabs = async () => [{ tabId: 'tab-sel', title: 'Select', url: 'https://example.com' }];
  try {
    await panel.connect();
    const panelSocket = state.sockets.at(-1);
    controller(panelSocket, 'you');
    panelSocket.emit('message', JSON.stringify({
      type: 'selectMenu', id: 'm-open', options: [{ label: 'A', disabled: false }], selectedIndex: 0, x: 0, y: 0, width: 60, height: 24
    }));
    assert.equal(panel.selectMenu?.id, 'm-open');
    panelSocket.emit('message', msg2001);
    assert.equal(panelSocket.closed, false);
    assert.equal(panel.error, '');
    assert.equal(panel.selectMenu, undefined);
    assert.equal(panel.status, PREVIEW_SELECT_MENU_OVERSIZED_NOTICE);
    panelSocket.emit('message', jpeg());
    await tick();
    assert.equal(panel.frameCount, 1);
    assert.equal(panel.status, '实时画面');
  } finally {
    panel.disconnect();
  }
});

test('Finding #10: HTTP auth dialog during pendingAdjustment allows takeControl/submit/cancel and re-arms first-frame wait on close', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const originalSize = state.imageSize;
  const panel = new PreviewPanel();
  panel.tabId = 'tab-auth';
  panel.isCurrent = () => true;
  panel.streamUrl = async () => 'wss://example.invalid/ws';
  panel.listTabs = async () => [{ tabId: 'tab-auth', title: 'Auth', url: 'https://private.local', zoomFactor: 1, viewport: { _tag: 'freeform', width: 1280, height: 800 } }];
  try {
    // Connect and start a viewport adjustment (resize), leaving pendingAdjustment active with no matching frame yet
    await panel.connect();
    const initialSocket = state.sockets.at(-1);
    controller(initialSocket, 'you');
    panel.resizeTab = async () => ({ width: 390, height: 844 });
    await panel.applyResize();

    const socket = state.sockets.at(-1);
    assert.notEqual(socket, initialSocket);
    assert.equal(panel.pendingAdjustment, '尺寸切换');
    assert.equal(panel.frame, undefined);
    assert.equal(panel.waitingForFrame, true);
    assert.ok(panel.firstFrameTimer);

    // Server sends HTTP auth dialog while another controller (agent) holds control
    socket.emit('message', JSON.stringify({
      type: 'control',
      canOperate: true,
      controller: 'agent',
      generation: 2,
      dialog: { type: 'auth', message: 'Sign in required', defaultValue: '', authChallengeId: 'ch-adj-1' }
    }));
    assert.equal(panel.dialog?.type, 'auth');
    assert.equal(panel.firstFrameTimer, 0);
    assert.equal(panel.firstFrameTimedOut, false);

    // Non-dialog actions like reload remain blocked during pendingAdjustment, while takeControl is allowed!
    const sentBefore = socket.sent.length;
    await panel.send({ type: 'reload' });
    assert.equal(socket.sent.length, sentBefore);
    await panel.send({ type: 'takeControl' });
    assert.equal(socket.sent.length, sentBefore + 1);
    assert.deepEqual(JSON.parse(socket.sent.at(-1)), { type: 'takeControl' });

    // Server grants control to viewer with the same auth dialog still open
    socket.emit('message', JSON.stringify({
      type: 'control',
      canOperate: true,
      controller: 'you',
      generation: 3,
      dialog: { type: 'auth', message: 'Sign in required', defaultValue: '', authChallengeId: 'ch-adj-1' }
    }));
    assert.equal(panel.controlling, true);
    assert.equal(panel.pendingAdjustment, '尺寸切换');

    // Controller can submit Login (accept: true) despite pendingAdjustment!
    panel.authUsername = 'admin';
    panel.authPassword = 'pw';
    await panel.submitDialog(true);
    assert.equal(panel.authPassword, '');
    assert.deepEqual(JSON.parse(socket.sent.at(-1)), {
      type: 'dialog',
      accept: true,
      authChallengeId: 'ch-adj-1',
      username: 'admin',
      password: 'pw'
    });

    // Controller can also Cancel (accept: false) despite pendingAdjustment!
    await panel.submitDialog(false);
    assert.deepEqual(JSON.parse(socket.sent.at(-1)), {
      type: 'dialog',
      accept: false,
      authChallengeId: 'ch-adj-1'
    });

    // Auth dialog closes while still no frame has arrived -> first-frame timer MUST be re-armed!
    socket.emit('message', JSON.stringify({
      type: 'control',
      canOperate: true,
      controller: 'you',
      generation: 4,
      dialog: null
    }));
    assert.equal(panel.dialog, null);
    assert.equal(panel.waitingForFrame, true);
    assert.equal(panel.firstFrameTimedOut, false);
    assert.ok(panel.firstFrameTimer, 'firstFrameTimer must be re-armed when auth dialog closes without a frame');

    // If page still fails to paint after 12s, panel surfaces timeout instead of stalling silently
    t.mock.timers.tick(12000);
    assert.equal(panel.firstFrameTimedOut, true);

    // If a matching frame then arrives, adjustment completes cleanly
    socket.emit('message', JSON.stringify({ type: 'viewport', width: 390, height: 844 }));
    state.imageSize = { width: 390, height: 844 };
    socket.emit('message', jpeg());
    await tick();
    assert.equal(panel.pendingAdjustment, '');
    assert.equal(panel.waitingForFrame, false);
    assert.equal(panel.firstFrameTimedOut, false);
    assert.equal(panel.frameCount, 1);
  } finally {
    panel.disconnect();
    state.imageSize = originalSize;
  }

  // Static check: dialog inputs, submit/cancel buttons, and dialog takeControl are not disabled by pendingAdjustment
  const rawPanel = await readFile(new URL('../entry/src/main/ets/components/PreviewPanel.ets', import.meta.url), 'utf8');
  const dialogSection = rawPanel.slice(rawPanel.indexOf('if (this.dialog !== null) {'));
  assert.equal(dialogSection.includes('pendingAdjustment'), false, 'dialog overlay controls must not be disabled by pendingAdjustment');
});

test('Finding #9 Round 2: >9 MiB valid selectMenu never closes observer or controller socket and continues decoding frames', async () => {
  const stream = new PreviewStream(() => true);
  const menus = [];
  const notices = [];
  const failures = [];
  const frames = [];
  stream.onSelectMenu = m => menus.push(m);
  stream.onNotice = n => notices.push(n);
  stream.onFailure = f => failures.push(f);
  stream.onFrame = f => frames.push(f);

  // Build valid >9 MiB selectMenu messages (both "type"-first and "type"-last).
  const hugeLabel = 'L'.repeat(900);
  const hugeOptionsChunk = JSON.stringify({ label: hugeLabel, disabled: false });
  const optionCount = 10500;
  const optionsBody = Array(optionCount).fill(hugeOptionsChunk).join(',');
  const selectMenuTypeFirst = `{"type":"selectMenu","id":"m-9mb-1","options":[${optionsBody}],"selectedIndex":0,"x":0,"y":0,"width":100,"height":30}`;
  const selectMenuTypeLast = `{"id":"m-9mb-2","options":[${optionsBody}],"selectedIndex":0,"x":0,"y":0,"width":100,"height":30,"type":"selectMenu"}`;
  assert.ok(selectMenuTypeFirst.length > 9 * 1024 * 1024, `expected >9 MiB, got ${selectMenuTypeFirst.length}`);
  assert.ok(selectMenuTypeLast.length > 9 * 1024 * 1024, `expected >9 MiB, got ${selectMenuTypeLast.length}`);

  try {
    await stream.start('wss://example.invalid/ws');
    const socket = state.sockets.at(-1);

    // 1) Observer receiving >9 MiB selectMenu (type first AND type last) silently drops it without closing socket.
    controller(socket, 'agent');
    socket.emit('message', selectMenuTypeFirst);
    socket.emit('message', selectMenuTypeLast);
    assert.equal(socket.closed, false);
    assert.equal(failures.length, 0);
    assert.equal(notices.length, 0);
    assert.equal(menus.length, 0);

    socket.emit('message', jpeg());
    await tick();
    assert.equal(frames.length, 1);

    // 2) Controller receiving >9 MiB selectMenu gets non-fatal notice, clears active menu, and stays connected.
    controller(socket, 'you');
    socket.emit('message', JSON.stringify({
      type: 'selectMenu', id: 'm-active', options: [{ label: 'A', disabled: false }], selectedIndex: 0, x: 0, y: 0, width: 60, height: 24
    }));
    assert.equal(menus.at(-1)?.id, 'm-active');

    socket.emit('message', selectMenuTypeFirst);
    assert.equal(socket.closed, false);
    assert.equal(failures.length, 0);
    assert.equal(menus.at(-1), undefined);
    assert.equal(notices.length, 1);
    assert.equal(notices[0], PREVIEW_SELECT_MENU_OVERSIZED_NOTICE);

    socket.emit('message', selectMenuTypeLast);
    assert.equal(socket.closed, false);
    assert.equal(failures.length, 0);
    assert.equal(notices.length, 2);
    assert.equal(notices[1], PREVIEW_SELECT_MENU_OVERSIZED_NOTICE);

    socket.emit('message', jpeg());
    await tick();
    assert.equal(frames.length, 2);

    // 3) >9 MiB non-selectMenu payload still disconnects with size-limit error.
    const hugeNonSelect = `{"type":"viewport","width":800,"height":600,"pad":"${'x'.repeat(9 * 1024 * 1024)}"}`;
    socket.emit('message', hugeNonSelect);
    assert.equal(socket.closed, true);
    assert.equal(failures.length, 1);
    assert.match(failures[0], /超过限额/);
  } finally {
    for (const frame of frames) await frame.release();
    stream.stop();
  }
});

test('upstream #47794 empty binary latency probes are acked immediately without decoding or failing the stream', async () => {
  assert.equal(isPreviewLatencyProbe(new ArrayBuffer(0)), true);
  assert.equal(isPreviewLatencyProbe(undefined), true);
  assert.equal(isPreviewLatencyProbe(null), true);
  assert.equal(isPreviewLatencyProbe(Uint8Array.from([255, 216, 255, 217]).buffer), false);
  assert.equal(isPreviewLatencyProbe(Uint8Array.from([0]).buffer), false);
  assert.throws(() => previewJpeg(new ArrayBuffer(0)), /帧无效或超过/);
  assert.throws(() => previewJpeg(undefined), /帧无效或超过/);

  const stream = new PreviewStream(() => true);
  const frames = [];
  const failures = [];
  stream.onFrame = (frame, size) => frames.push({ frame, size });
  stream.onFailure = reason => failures.push(reason);
  const originalSize = state.imageSize;
  try {
    await stream.start('wss://example.invalid/api/preview-stream/ws?wsTicket=probe');
    const socket = state.sockets.at(-1);
    const decodesBefore = state.decodeOptions.length;

    // 1) Server sends 0-byte latency probe ahead of first JPEG frame on an idle link (both ArrayBuffer(0) and HarmonyOS NAPI undefined).
    socket.emit('message', new ArrayBuffer(0));
    assert.deepEqual(socket.sent, ['{"type":"ack"}']);
    assert.equal(frames.length, 0);
    assert.equal(failures.length, 0);
    assert.equal(state.decodeOptions.length, decodesBefore);

    socket.emit('message', jpeg());
    await tick();
    assert.equal(frames.length, 1);
    assert.deepEqual(socket.sent, ['{"type":"ack"}', '{"type":"ack"}']);
    assert.equal(failures.length, 0);

    // 2) HarmonyOS @kit.NetworkKit NAPI delivers 0-byte binary frames as undefined when error is absent/0.
    socket.emit('message', undefined);
    socket.emit('message', jpeg());
    await tick();
    assert.equal(frames.length, 2);
    assert.equal(socket.sent.filter(s => s === '{"type":"ack"}').length, 4);
    assert.equal(failures.length, 0);

    // 2b) WebSocket error callback with undefined data still fails instead of being treated as a probe.
    await stream.start('wss://example.invalid/err-probe');
    const errSocket = state.sockets.at(-1);
    errSocket.handlers['message']?.({ code: 2300007 }, undefined);
    assert.equal(errSocket.sent.length, 0);
    assert.equal(errSocket.closed, true);
    assert.equal(failures.length, 1);
    assert.match(failures[0], /预览消息接收失败/);

    await stream.start('wss://example.invalid/api/preview-stream/ws?wsTicket=probe2');
    const socketLive = state.sockets.at(-1);

    // 3) Latency probe arriving while a frame is decoding and another is pending acks immediately without clobbering pending.
    let releaseDecode;
    state.decodeGate = new Promise(resolve => { releaseDecode = resolve; });
    const ackCountBefore = socketLive.sent.length;
    socketLive.emit('message', jpeg());
    await tick();
    socketLive.emit('message', jpeg());
    socketLive.emit('message', undefined);
    assert.equal(socketLive.sent.length, ackCountBefore + 1);
    releaseDecode();
    state.decodeGate = null;
    await tick();
    await tick();
    assert.equal(frames.length, 4);
    assert.equal(socketLive.sent.length, ackCountBefore + 3);
    assert.equal(failures.length, 1);

    // 4) Probes interleaved with oversized frames do not reset consecutiveOversized.
    state.imageSize = { width: 3120, height: 5920 };
    for (let index = 0; index < 3; index++) {
      socketLive.emit('message', undefined);
      socketLive.emit('message', jpeg());
      await tick();
    }
    assert.equal(socketLive.closed, true);
    assert.equal(failures.length, 2);
    assert.match(failures[1], /连续超限/);

    // 5) Non-empty invalid short binary frames still fail immediately.
    state.imageSize = originalSize;
    await stream.start('wss://example.invalid/ws');
    const socket2 = state.sockets.at(-1);
    socket2.emit('message', Uint8Array.from([255, 216]).buffer);
    await tick();
    assert.equal(socket2.closed, true);
    assert.equal(failures.length, 3);
    assert.match(failures[2], /帧无效或超过/);

    // 6) Probe from a superseded socket generation is ignored without sending ack on new socket.
    await stream.start('wss://example.invalid/old-probe');
    const oldSocket = state.sockets.at(-1);
    await stream.start('wss://example.invalid/new-probe');
    const newSocket = state.sockets.at(-1);
    oldSocket.emit('message', new ArrayBuffer(0));
    oldSocket.emit('message', undefined);
    assert.deepEqual(oldSocket.sent, []);
    assert.deepEqual(newSocket.sent, []);
    assert.equal(failures.length, 3);
  } finally {
    state.decodeGate = null;
    state.imageSize = originalSize;
    for (const { frame } of frames) await frame.release();
    stream.stop();
  }
});

test('PreviewPanel waits through initial empty latency probe and displays the following first JPEG frame', async () => {
  const panel = new PreviewPanel();
  panel.tabId = 'tab-huawei';
  panel.isCurrent = () => true;
  panel.streamUrl = async () => 'wss://example.invalid/api/preview-stream/ws?wsTicket=probe';
  panel.listTabs = async () => [{ tabId: 'tab-huawei', title: '华为账号-登录', url: 'https://id1.cloud.huawei.com/' }];
  const originalSize = state.imageSize;
  try {
    await panel.connect();
    const socket = state.sockets.at(-1);
    socket.emit('message', JSON.stringify({ type: 'viewport', width: 720, height: 1280 }));
    controller(socket, 'you');
    socket.emit('message', new ArrayBuffer(0));
    await tick();
    assert.equal(panel.error, '');
    assert.equal(panel.waitingForFrame, true);
    assert.equal(panel.frameCount, 0);
    assert.equal(socket.closed, false);
    assert.deepEqual(socket.sent, ['{"type":"ack"}']);

    state.imageSize = { width: 720, height: 1280 };
    socket.emit('message', jpeg());
    await tick();
    assert.equal(panel.error, '');
    assert.equal(panel.waitingForFrame, false);
    assert.equal(panel.frameCount, 1);
    assert.equal(panel.status, '实时画面');
    assert.equal(panel.viewportLabel, '720 × 1280');
    assert.deepEqual(socket.sent, ['{"type":"ack"}', '{"type":"ack"}']);
  } finally {
    panel.disconnect();
    state.imageSize = originalSize;
  }
});
