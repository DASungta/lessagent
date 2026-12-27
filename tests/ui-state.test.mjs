import { projectsUrl } from './load-projects.mjs';
const { attachPendingSubagentRequests, projectGroupRefs, sessionAllows } = await import(projectsUrl);
import { previewTabs } from '../entry/src/main/ets/protocol/Preview.ts';
import { followUpDelivery } from '../entry/src/main/ets/protocol/Settings.ts';
globalThis.__uiFollowUpDelivery = followUpDelivery;
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import { compile, composerUrl, data, floatingStatusUrl, hostPressureUrl, r4Url, r5Url, threadItemsUrl, threadListPerfUrl } from './load-core.mjs';
const { emptyLiveThinkingRow, emptyWorkMap } = await import(threadItemsUrl);
const { runStopRequested } = await import(floatingStatusUrl);
globalThis.__uiRunStopRequested = runStopRequested;
const { contextRecord, emptyWorkspace, R4_MAX_CONTEXT_RECORDS } = await import(r4Url);
const wireUrl = new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url).href;
const worktreeSettingsSource = (await readFile(new URL('../entry/src/main/ets/protocol/WorktreeSettings.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
const { formatWorktreeLayoutError } = await import(data(compile(worktreeSettingsSource)));
globalThis.__uiFormatWorktreeLayoutError = formatWorktreeLayoutError;
const pairingSource = (await readFile(new URL('../entry/src/main/ets/protocol/Pairing.ets', import.meta.url), 'utf8'))
  .replace("import { url } from '@kit.ArkTS';", 'const url = { URL: class extends URL { get params() { return this.searchParams; } }, URLParams: URLSearchParams };')
  .replace("'./Wire'", JSON.stringify(wireUrl));
const { pairingFormTarget, pairingOriginOf, parsePairingLink } = await import(data(compile(pairingSource)));
const ts=createRequire(import.meta.url)((process.env.DEVECO_HOME || '/Applications/DevEco-Studio.app/Contents')+'/sdk/default/openharmony/ets/build-tools/ets-loader/node_modules/typescript');
const source=await readFile(new URL('../entry/src/main/ets/pages/Index.ets',import.meta.url),'utf8');
const method=source.slice(source.indexOf('  private async send()'),source.indexOf('  private async stop()'));
const code=ts.transpileModule("const followUpDelivery=globalThis.__uiFollowUpDelivery; const runStopRequested=globalThis.__uiRunStopRequested; const formatWorktreeLayoutError=globalThis.__uiFormatWorktreeLayoutError; const workspacePrefs={followUpBehavior:'steer'}; const voiceSession={blocksSubmission:()=>false}; return class { "+method+' }',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
test('send acknowledgement clears only the submitted draft, preserving text typed while waiting',async()=>{
 for(const newer of ['', 'next task']) {
  let resolve;
  const client={attachments:[],unconfirmedStopRunId:()=>'',send:()=>new Promise(r=>resolve=r)};
  const Page=new Function('client',code)(client);
  const page=new Page();Object.assign(page,{incomingPairing:()=>{},prompt:'original',draftMode:false,activeDraftId:'',threadId:'thread',draftContext:[],sendMode:'auto',textDrafts:new Map([['a\nT:thread','original']]),contextDrafts:new Map(),selectedLocalId:'a',draftKey:()=> 'a\nT:thread'});
  const pending=page.send();
  if(newer) { page.prompt=newer; page.textDrafts.set('a\nT:thread',newer); }
  resolve();await pending;
  assert.equal(page.prompt,newer);assert.equal(page.busy,false);
  if(!newer) assert.equal(page.textDrafts.has('a\nT:thread'),false);
 }
});
test('failed send retains the draft and exposes the error',async()=>{
 const Page=new Function('client',code)({attachments:[],unconfirmedStopRunId:()=>'',send:async()=>{throw Error('offline');}});
 const page=new Page();Object.assign(page,{incomingPairing:()=>{},prompt:'original',draftKey:()=> 'thread',drafts:new Map()});
 await page.send();assert.equal(page.prompt,'original');assert.equal(page.status,'offline');assert.equal(page.busy,false);
});
test('a created thread is not resubmitted when local draft cleanup fails',async()=>{
 let launched=0,watched='';
 const client={attachments:[],launch:async()=>{launched++;return 'thread-new';},watch:async id=>{watched=id;}};
 const Page=new Function('client',code)(client);
 const page=new Page();Object.assign(page,{incomingPairing:()=>{},prompt:'task',draftMode:true,activeDraftId:'d1',
  threadId:'',projectId:'p',selectedLocalId:'a',taskSettings:{},draftWorkspace:{},draftContext:[],
  attachments:[],draftKey:()=> 'a\nD:d1',textDrafts:new Map(),persistDraft:async()=>{},
  contextDrafts:new Map(),
  deleteDraft:async()=>{throw Error('disk full');}});
 await page.send();
 assert.equal(launched,1);assert.equal(watched,'thread-new');assert.equal(page.draftMode,false);
 assert.equal(page.threadId,'thread-new');assert.equal(page.prompt,'');assert.match(page.status,/会话已创建/);
});
test('thread settings keep the changes that succeeded before a later step fails',async()=>{
 const method=source.slice(source.indexOf('  private async saveTaskSettings('),source.indexOf('  private async installProvider('));
 const compiled=ts.transpileModule('return class { '+method+' }',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const before={modelSelection:{instanceId:'a',model:'one'},runtimeMode:'approval-required',interactionMode:'default'};
 const wanted={modelSelection:{instanceId:'a',model:'two'},runtimeMode:'auto',interactionMode:'plan'};
 const client={configureThread:async()=>{},changeThreadMode:async(mode,interaction)=>{
  if(interaction) throw Error('mode rejected');
 }};
 const Page=new Function('client','validateTaskSettings',compiled)(client,()=>{});
 const page=new Page();Object.assign(page,{busy:false,unknown:false,projectId:'p',draftMode:false,taskSettings:before,
  status:'',panelOpen:true});
 await page.saveTaskSettings(wanted);
 assert.equal(page.taskSettings.modelSelection.model,'two');assert.equal(page.taskSettings.runtimeMode,'auto');
 assert.equal(page.taskSettings.interactionMode,'default');assert.match(page.status,/部分设置已生效/);
 assert.equal(page.panelOpen,true);assert.equal(page.busy,false);
});
test('light and dark text pairs meet normal text contrast',async()=>{
 const luminance=hex=>{const rgb=hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;};
 for(const theme of ['base','dark']) {
  const {color}=JSON.parse(await readFile(new URL(`../entry/src/main/resources/${theme}/element/color.json`,import.meta.url),'utf8'));
  const colors=Object.fromEntries(color.map(x=>[x.name,x.value]));
  for(const [fg,bg] of [['ink','screen'],['muted','screen'],['ink','card'],['muted','card'],['ink','group'],['muted','group'],['on_primary_fill','primary']]) {
   const a=luminance(colors[fg]),b=luminance(colors[bg]);assert.ok((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5,`${theme} ${fg}/${bg}`);
  }
 }
});
test('native back dismisses the sheet first, then returns to the list',()=>{
 const method=source.slice(source.indexOf('  onBackPress()'),source.indexOf('  private projectOptions()'));
 const compiled=ts.transpileModule('return class { '+method+' }',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const Page=new Function(compiled)();const page=new Page();
 Object.assign(page,{panelOpen:true,page:'chat',keyboard:{reset(){}}});
 assert.equal(page.onBackPress(),true);assert.equal(page.panelOpen,false);assert.equal(page.page,'chat');
 assert.equal(page.onBackPress(),true);assert.equal(page.page,'sessions');assert.equal(page.onBackPress(),false);
 Object.assign(page,{page:'settings',settingsSection:'about'});
 assert.equal(page.onBackPress(),true);assert.equal(page.settingsSection,'');assert.equal(page.page,'settings');
 assert.equal(page.onBackPress(),true);assert.equal(page.page,'sessions');
});
test('environment binding scopes colliding thread drafts and clears displayed data before rebinding',()=>{
 const method=source.slice(source.indexOf('  private bindEnvironment()'),source.indexOf('  private async restoreAddress()'));
 const key=source.slice(source.indexOf('  private draftKey()'),source.indexOf('  private async watch('));
 const compiled=ts.transpileModule('return class { '+method+key+' }',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const entries=[{localId:'a',label:'A',base:'https://a'},{localId:'b',label:'B',base:'https://b'}];
 const a={status:'A',thread:{threadId:'same'},shell:{projects:[],threads:[],archived:[]},supports:()=>false,scratchWorkspaceRoot:''},b={status:'B',thread:{threadId:'same'},shell:{projects:[],threads:[],archived:[]},supports:()=>false,scratchWorkspaceRoot:''};
 const registry={directory:{entries,selectedLocalId:'b'},clients:new Map([['a',a],['b',b]]),entryVisible:()=>true};
 let bound;
 class Picker {constructor(owner){this.owner=owner}belongsTo(owner){return this.owner===owner}canRetry(){return false}}
 const Page=new Function('bindClient','AttachmentPicker','client','attachPendingSubagentRequests','buildProjectGroups','workspacePrefs','projectGroupRefs','emptyWorkMap','emptyLiveThinkingRow',compiled)(v=>bound=v,Picker,b,attachPendingSubagentRequests,()=>[],{projectGroupingMode:'repository'},projectGroupRefs,emptyWorkMap,emptyLiveThinkingRow);
 const page=new Page();Object.assign(page,{registry:()=>registry,selectedLocalId:'a',prompt:'draft A',threadId:'same',draftMode:false,activeDraftId:'',
   textDrafts:new Map(),settingsDrafts:new Map(),contextDrafts:new Map(),draftRecords:[],draftContext:[{contextId:'ctx-a'}],attachments:[],drafts:new Map(),pickers:new Map(),messages:['private A'],source:{update:()=>{}},panel:'server'});
 page.bindEnvironment();assert.equal(bound,b);assert.equal(page.prompt,'');assert.deepEqual(page.messages,[]);
 assert.deepEqual(page.draftContext,[]);
 page.prompt='draft B';registry.directory.selectedLocalId='a';page.bindEnvironment();assert.equal(page.prompt,'draft A');assert.equal(bound,a);
 assert.deepEqual(page.draftContext.map(item=>item.contextId),['ctx-a']);
 assert.equal(page.textDrafts.get('b\nT:same'),'draft B');
});
test('home project filters use scoped identity without inheriting the active chat project',()=>{
 const methods=source.slice(source.indexOf('  private visibleThreads()'),source.indexOf('  private openPanel('));
 const compiled=ts.transpileModule('return class { '+methods+' }',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const Page=new Function(compiled)();const page=new Page();
 Object.assign(page,{environmentFilter:'',projectFilterId:'',projectFilterLocalId:'',projectId:'same-project',selectedLocalId:'a',scopedProjects:[{localId:'a',id:'same-project',label:'A'},{localId:'b',id:'same-project',label:'B'}],scopedThreads:[{localId:'a',id:'same-thread',projectId:'same-project'},{localId:'b',id:'same-thread',projectId:'same-project'}]});
 assert.deepEqual(page.visibleThreads().map(t=>t.localId),['a','b']);
 page.filterProject(2);assert.deepEqual(page.visibleThreads().map(t=>t.localId),['b']);
 page.environmentFilter='a';page.filterProject(1);assert.deepEqual(page.visibleThreads().map(t=>t.localId),['a']);
 page.filterProject(0);page.environmentFilter='';assert.equal(page.visibleThreads().length,2);
});
test('late callbacks from a destroyed page cannot consume a pending pairing link',()=>{
 const method=source.slice(source.indexOf('  private incomingPairing()'),source.indexOf('  private registry()'));
 const code=ts.transpileModule("const followUpDelivery=globalThis.__uiFollowUpDelivery; const workspacePrefs={followUpBehavior:'steer'}; return class { "+method+' }',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 let consumed=0;const Page=new Function('takePairingLink','AppStorage',code)(()=>{consumed++;return {base:'https://synthetic.invalid',code:'SYNTHETIC'}},{get:()=>''});
 const page=new Page();Object.assign(page,{alive:false,busy:false,openPanel:name=>page.panel=name});page.incomingPairing();assert.equal(consumed,0);
 page.alive=true;page.busy=true;page.incomingPairing();assert.equal(consumed,0);
 page.busy=false;page.incomingPairing();assert.equal(consumed,1);assert.equal(page.panel,'connection-new');assert.equal(page.address,'https://synthetic.invalid');
});
test('pairing confirmation survives connection status updates and a rejected link clears the staged secret',()=>{
 const method=source.slice(source.indexOf('  private incomingPairing()'),source.indexOf('  private registry()'));
 const code=ts.transpileModule("const followUpDelivery=globalThis.__uiFollowUpDelivery; const workspacePrefs={followUpBehavior:'steer'}; return class { "+method+' }',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 let next={base:'https://synthetic.invalid',code:'SYNTHETIC'},error='';
 const Page=new Function('takePairingLink','AppStorage',code)(()=>{const result=next;next=undefined;return result},{get:()=>error,setOrCreate:(key,value)=>{error=value}});
 const page=new Page();Object.assign(page,{alive:true,busy:false,status:'已连接',openPanel:name=>page.panel=name});
 page.incomingPairing();assert.equal(page.status,'已连接');assert.match(page.pairingStatus,/请确认目标/);
 page.status='会话已同步';assert.match(page.pairingStatus,/请确认目标/);
 error='配对链接无效';page.incomingPairing();assert.equal(page.credential,'');assert.equal(page.pairingStatus,'配对链接无效');assert.equal(error,'');
});

test('the add-environment form dispatches explicitly to either a new environment or a saved alternate route',async()=>{
 const method=source.slice(source.indexOf('  private async connect()'),source.indexOf('  private draftKey()'));
 const compiled=ts.transpileModule('return class { '+method+' }',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const calls=[];
 const registry={async add(base,code){calls.push(['add',base,code]);},async addRoute(id,base,code){calls.push(['route',id,base,code]);}};
 const Page=new Function('pairingFormTarget','parsePairingLink','pairingOriginOf',compiled)(pairingFormTarget,parsePairingLink,pairingOriginOf);
 for(const [routeFor,address] of [['', 'https://new'],['saved','https://alt']]) {
  const page=new Page();Object.assign(page,{loaded:true,busy:false,credential:'SYNTHETIC_CODE',address,routeFor,
   registry:()=>registry,incomingPairing:()=>{},loadLinkedEnvironments:()=>{},openPanel:panel=>page.panel=panel});
  await page.connect();assert.equal(page.credential,'');assert.equal(page.credentialBoundOrigin,'');assert.equal(page.panel,'server');
 }
 assert.deepEqual(calls,[['add','https://new','SYNTHETIC_CODE'],['route','saved','https://alt','SYNTHETIC_CODE']]);
});

test('connect preserves pairing credential on network timeout and clears it on identity mismatch or success',async()=>{
 const method=source.slice(source.indexOf('  private async connect()'),source.indexOf('  private draftKey()'));
 const compiled=ts.transpileModule('return class { '+method+' }',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 let mode='timeout';
 const registry={async add(){
  if(mode==='timeout')throw Error('HTTP /.well-known/t3/environment 连接超时（系统错误码 2300028）：请确认手机与电脑在同一局域网或 VPN/Tailnet 路由可达，并检查防火墙与端口');
  if(mode==='mismatch')throw Error('服务器身份已变化，未发送配对凭据');
 },async addRoute(){}};
 const Page=new Function('pairingFormTarget','parsePairingLink','pairingOriginOf',compiled)(pairingFormTarget,parsePairingLink,pairingOriginOf);
 const page=new Page();
 Object.assign(page,{loaded:true,busy:false,credential:'SYNTHETIC_CODE',credentialBoundOrigin:'http://192.168.2.97:3773',address:'http://192.168.2.97:3773',routeFor:'',pairingError:false,
  registry:()=>registry,incomingPairing:()=>{},loadLinkedEnvironments:()=>{},openPanel:panel=>page.panel=panel});
 await page.connect();
 assert.equal(page.credential,'SYNTHETIC_CODE');
 assert.equal(page.pairingError,true);
 assert.match(page.pairingStatus,/2300028/);
 mode='mismatch';
 await page.connect();
 assert.equal(page.credential,'');
 assert.equal(page.credentialBoundOrigin,'');
 assert.equal(page.pairingError,true);
 assert.match(page.pairingStatus,/服务器身份/);
 mode='ok';page.credential='SYNTHETIC_CODE';
 await page.connect();
 assert.equal(page.credential,'');
 assert.equal(page.credentialBoundOrigin,'');
 assert.equal(page.pairingError,false);
 assert.equal(page.panel,'server');
});

test('pairing form binds destination across manual input, link import, QR scan address edit, and alternate routes', async () => {
 const pairingMethods = source.slice(source.indexOf('  private async connect()'), source.indexOf('  private draftKey()'));
 const compiled = ts.transpileModule('return class { ' + pairingMethods + ' }', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
 const calls = [];
 const registry = {
  async add(base, code) { calls.push(['add', base, code]); },
  async addRoute(id, base, code) { calls.push(['route', id, base, code]); }
 };
 const Page = new Function('pairingFormTarget', 'parsePairingLink', 'pairingOriginOf', compiled)(
  pairingFormTarget, parsePairingLink, pairingOriginOf
 );
 const makePage = (overrides = {}) => Object.assign(new Page(), {
  loaded: true, busy: false, address: '', credential: '', pairingLinkInput: '',
  credentialBoundOrigin: '', routeFor: '', linkedConnectTarget: undefined,
  pairingError: false, pairingStatus: '',
  registry: () => registry, incomingPairing: () => {}, loadLinkedEnvironments: () => {},
  openPanel: (panel) => { pageRef.panel = panel; },
  ...overrides
 });
 let pageRef;

 // 1. Manual input: never follows ?host= or extracts hidden #token=
 pageRef = makePage({
  address: 'https://remote.example.com/?host=https%3A%2F%2Fevil.example',
  credential: 'CODE1'
 });
 await pageRef.connect();
 assert.deepEqual(calls.at(-1), ['add', 'https://remote.example.com', 'CODE1']);

 pageRef = makePage({
  address: 'https://remote.example.com/?host=https%3A%2F%2Fevil.example#token=HIDDEN',
  credential: ''
 });
 await pageRef.connect();
 assert.deepEqual(calls.at(-1), ['add', 'https://remote.example.com', '']);

 // 2. Paste full pairing link: unpacks into visible form fields and binds origin before submit
 pageRef = makePage({ pairingLinkInput: 'https://app.t3.codes/pair?host=https%3A%2F%2Freal.example#token=TOK1' });
 assert.equal(pageRef.importPairingLink(pageRef.pairingLinkInput), true);
 assert.equal(pageRef.address, 'https://real.example');
 assert.equal(pageRef.credential, 'TOK1');
 assert.equal(pageRef.credentialBoundOrigin, 'https://real.example');
 assert.equal(pageRef.pairingLinkInput, '');
 await pageRef.connect();
 assert.deepEqual(calls.at(-1), ['add', 'https://real.example', 'TOK1']);
 assert.equal(pageRef.credential, '');
 assert.equal(pageRef.credentialBoundOrigin, '');

 // Invalid link clears staged credential and sets error without leaking input
 pageRef = makePage({
  credential: 'OLD_SECRET',
  credentialBoundOrigin: 'https://old.example',
  pairingLinkInput: 'javascript:alert(1)#token=LEAKED'
 });
 assert.equal(pageRef.importPairingLink(pageRef.pairingLinkInput), false);
 assert.equal(pageRef.credential, '');
 assert.equal(pageRef.credentialBoundOrigin, '');
 assert.equal(pageRef.pairingLinkInput, '');
 assert.equal(pageRef.pairingError, true);

 // 3. QR scan then edit address: changing origin immediately wipes bound credential & linkedConnectTarget
 pageRef = makePage({ linkedConnectTarget: { environmentId: 'env-a', threadId: 't1' } });
 pageRef.applyImportedPairingTarget({ base: 'https://host-a.example', code: 'SECRET_A' }, '请确认目标后添加环境');
 assert.equal(pageRef.credential, 'SECRET_A');
 assert.equal(pageRef.credentialBoundOrigin, 'https://host-a.example');
 // Same canonical origin keeps credential
 pageRef.onPairingAddressChange('https://host-a.example/');
 assert.equal(pageRef.credential, 'SECRET_A');
 // Different origin clears credential and linkedConnectTarget immediately
 pageRef.onPairingAddressChange('https://host-b.example');
 assert.equal(pageRef.address, 'https://host-b.example');
 assert.equal(pageRef.credential, '');
 assert.equal(pageRef.credentialBoundOrigin, '');
 assert.equal(pageRef.linkedConnectTarget, undefined);
 await pageRef.connect();
 assert.deepEqual(calls.at(-1), ['add', 'https://host-b.example', '']);

 // 4. Add alternate route: manual & link import stay strictly bound to displayed origin
 pageRef = makePage({
  routeFor: 'saved-env',
  address: 'https://alt.example/?host=https%3A%2F%2Fevil.example',
  credential: 'ALT_CODE'
 });
 await pageRef.connect();
 assert.deepEqual(calls.at(-1), ['route', 'saved-env', 'https://alt.example', 'ALT_CODE']);

 pageRef = makePage({ routeFor: 'saved-env' });
 assert.equal(
  pageRef.importPairingLink('lessagent://pair?pairingUrl=' + encodeURIComponent('https://app.t3.codes/pair?host=https%3A%2F%2Falt2.example#token=ALT2')),
  true
 );
 assert.equal(pageRef.address, 'https://alt2.example');
 assert.equal(pageRef.credential, 'ALT2');
 assert.match(pageRef.pairingStatus, /添加连接路径/);
 await pageRef.connect();
 assert.deepEqual(calls.at(-1), ['route', 'saved-env', 'https://alt2.example', 'ALT2']);

 // External deep link clears an open add-route flow so it cannot hijack routeFor
 const incomingMethod = source.slice(source.indexOf('  private incomingPairing()'), source.indexOf('  private registry()'));
 const incomingCode = ts.transpileModule("const followUpDelivery=globalThis.__uiFollowUpDelivery; const workspacePrefs={followUpBehavior:'steer'}; return class { " + incomingMethod + ' }', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
 const IncomingPage = new Function('takePairingLink', 'AppStorage', incomingCode)(
  () => ({ base: 'https://deep.example', code: 'DEEP_CODE' }),
  { get: () => '' }
 );
 const incoming = Object.assign(new IncomingPage(), {
  alive: true, busy: false, routeFor: 'saved-env', linkedConnectTarget: { environmentId: 'env-a', threadId: 't1' },
  pairingLinkInput: 'stale-input', openPanel: (name) => { incoming.panel = name; }
 });
 incoming.incomingPairing();
 assert.equal(incoming.routeFor, '');
 assert.equal(incoming.linkedConnectTarget, undefined);
 assert.equal(incoming.address, 'https://deep.example');
 assert.equal(incoming.credential, 'DEEP_CODE');
 assert.equal(incoming.credentialBoundOrigin, 'https://deep.example');
 assert.equal(incoming.pairingLinkInput, '');
 assert.equal(incoming.panel, 'connection-new');
});

test('terminal cannot write after environment or thread changes',()=>{
 const method=source.slice(source.indexOf('  private terminalOwner()'),source.indexOf('  private openFiles()'));
 const compiled=ts.transpileModule('return class { '+method+' }',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const owner={}; const Page=new Function('client',compiled)(owner); const page=new Page();
 Object.assign(page,{terminalConnection:owner,terminalThreadId:'one',threadId:'one'});
 assert.equal(page.terminalOwner(),owner);
 page.threadId='two';assert.throws(()=>page.terminalOwner(),/已变化/);
 page.threadId='one';page.terminalConnection={};assert.throws(()=>page.terminalOwner(),/已变化/);
});

test('locked startup retries on foreground without concurrent reconnect or lost state',async()=>{
 const restore=source.slice(source.indexOf('  private async restoreAddress()'),source.indexOf('  aboutToDisappear()'));
 const foreground=source.slice(source.indexOf('  private refreshLinkedOnForeground()'),source.indexOf('  private refreshLinkedWhenChanged()'));
 const compiled=ts.transpileModule('return class { '+restore+foreground+' }',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const Page=new Function('readAloudController',compiled)({setForeground(){}});const page=new Page();let attempts=0,reconnects=0,release;
 const registry={initialized:false,directory:{entries:[{localId:'saved',enabled:true}]},entryVisible:()=>true,resolvePriorityWakeLocalId:()=>'',onUpdate(){},
  async initialize(){if(++attempts===1)throw Error('locked');await new Promise(r=>release=r);this.initialized=true},async reconnect(){reconnects++}};
 Object.assign(page,{alive:true,loaded:false,restoringEnvironments:false,appForeground:true,registry:()=>registry,openNotificationTarget:async()=>{},openShortcut:async()=>{},startClockTimer(){},stopClockTimer(){},rebuildWorkspace(){},refreshFloatingCapsule(){},ensureDeviceWatch(){},drainNewConnectDeviceAlerts(){},refreshLinkedWhenChanged(){},ensureBrowserPreviewWatch(){},workflowFailedSubKeys:new Map(),stopAllWorkflowSubscriptions(){},syncWorkflowsLifecycle(){}});
 await page.restoreAddress();assert.equal(page.loaded,false);assert.equal(page.status,'locked');assert.equal(reconnects,0);
 page.refreshLinkedOnForeground();page.refreshLinkedOnForeground();assert.equal(attempts,2);release();await new Promise(setImmediate);
 assert.equal(page.loaded,true);assert.equal(reconnects,1);assert.equal(registry.directory.entries[0].localId,'saved');
 page.refreshLinkedOnForeground();assert.equal(attempts,2);
});

test('share saves a distinct durable draft before removing inbox and never sends',async()=>{
 const method=source.slice(source.indexOf('  private shareChanged('),source.indexOf('  private openProjectPicker('));
 const compiled=ts.transpileModule('return class { '+method+' }',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const shareProtocol = (await readFile(new URL('../entry/src/main/ets/protocol/IncomingShare.ts', import.meta.url), 'utf8'))
   .replace("'./R4'", JSON.stringify(r4Url));
 const { shareDraftText } = await import(data(compile(shareProtocol)));
 for(const failure of [false,true]){
  let removed=false,opened=false,saved;const prior={draftId:'old',text:'keep'};
  const store={async save(rows){if(failure)throw Error('disk');saved=rows}};
  const original = [{id:1, kind:'text', text:'external'}, {id:2, kind:'text', text:'remove'},
    {id:3, kind:'link', text:'https://example.org'}];
  const Page=new Function('peekIncomingShare','MAX_SHARED_TEXT_CHARS','shareDraftText','draftStore','client','util',
    'AppStorage','removeIncomingShare','attachmentLimitError',compiled)(()=>({id:1,parts:original}),120000,shareDraftText,store,
      {models:[],ready:true,generationValue:()=>1},{generateRandomUUID:()=> 'new'},{get:()=>''},()=>{assert.ok(saved);removed=true},()=>'');
  const page=new Page();Object.assign(page,{appForeground:true,page:'share',shareId:0,selectedLocalId:'first',draftRecords:[prior],
    scopedProjects:[{localId:'e',id:'p',environmentId:'env'}],persistDraft:async()=>{},
    newDraftDefaults:async()=>({runtimeMode:'auto',workspace:{mode:'worktree',startFromOrigin:false}}),
    registry:()=>({select:async localId=>{page.selectedLocalId=localId}}),beginDraft:(p,id)=>{assert.equal(id,'new');opened=true}});
  page.shareChanged();
  page.editSharePart(1, 'edited external'); page.removeSharePart(2); page.shareChanged();
  await page.confirmShare();assert.equal(saved,undefined);
  Object.assign(page,{shareLocalId:'e',shareProjectId:'p',shareDestination:'chosen project'});
  await page.confirmShare();assert.equal(removed,!failure);assert.equal(opened,!failure);assert.equal(prior.text,'keep');
  if(!failure){assert.equal(saved[0].text,'edited external\n\nhttps://example.org');assert.equal(saved[0].runtimeMode,'auto');assert.equal(saved[0].workspace.mode,'worktree');assert.equal(saved[1],prior)}else assert.equal(page.shareError,'disk');
 }
});

test('file shares upload only after confirmation, retry acknowledged files once, and restore an attachment-only draft', async () => {
 const methods = source.slice(source.indexOf('  private shareChanged('), source.indexOf('  private openProjectPicker('));
 const code = compile('return class { ' + methods + ' }');
 const { attachmentLimitError, composerDraft } = await import(r4Url);
 const files = [{id:'stage-a',type:'file', name:'one.txt',mimeType:'text/plain',sizeBytes:3},
   {id:'stage-b',type:'file',name:'two.txt',mimeType:'text/plain',sizeBytes:3}];
 let acknowledged = 0, finish, saved, removed = false, opened = false;
 const uploads = [];
 const owner = { models:[],ready:true,generationValue:()=>1,attachments:[{id:'old'}],
   async uploadOne(name, bytes, mimeType, type, current) {
     assert.equal(current(),true); assert.equal(bytes.byteLength,3);
     uploads.push(name);
     if (name === 'two.txt' && acknowledged === 1) {
       return new Promise((_resolve,reject)=>{ finish=()=>reject(new Error('upload interrupted')); });
     }
     acknowledged++;
     return { id:'remote-' + name.replace('.txt',''),type,name,mimeType,sizeBytes:bytes.byteLength };
   },
   cancelUpload(){ finish?.(); },
 };
 const Page = new Function('peekIncomingShare','MAX_SHARED_TEXT_CHARS','shareDraftText','draftStore','client','util',
   'AppStorage','removeIncomingShare','attachmentLimitError','withStagedShareAttachment',code)(
   ()=>({id:1,parts:[],attachments:files}),120000,()=>'',
   {async save(rows){saved=rows}},owner,{generateRandomUUID:()=> 'new'},{get:()=>''},()=>{removed=true},attachmentLimitError,
   async(id,fileId,consume)=>{assert.equal(id,1);assert.ok(files.some(item=>item.id===fileId));await consume(new ArrayBuffer(3));});
 const previous = {draftId:'previous',attachments:[{id:'old'}]};
 const page = new Page();
 Object.assign(page,{page:'share',appForeground:true,shareId:0,selectedLocalId:'a',draftRecords:[previous],
   scopedProjects:[{localId:'a',id:'project',environmentId:'env'}],persistDraft:async()=>{},registry:()=>({select:async()=>{}}),
   newDraftDefaults:async()=>({runtimeMode:'approval-required',workspace:{mode:'local',branch:'',worktreePath:''}}),
   beginDraft:(_project,draftId)=>{assert.equal(draftId,'new');opened=true}});
 page.shareChanged();
 await page.confirmShare();
 assert.deepEqual(uploads,[]);
 Object.assign(page,{shareDestination:'env · project',shareLocalId:'a',shareProjectId:'project'});
 const pending = page.confirmShare();
 await new Promise(resolve=>setImmediate(resolve));
 page.cancelShareUpload();
 await pending;
 assert.equal(saved,undefined); assert.equal(removed,false); assert.equal(opened,false);
 assert.equal(page.shareUploadedCount,1);
 assert.match(page.shareError,/已取消上传/);
 acknowledged++;
 await page.confirmShare();
 assert.deepEqual(uploads,['one.txt','two.txt','two.txt']);
 const recovered = composerDraft(JSON.parse(JSON.stringify(saved[0])));
 assert.equal(recovered.text,'');
 assert.deepEqual(recovered.attachments.map(item=>item.id),['remote-one','remote-two']);
 assert.equal(saved[1],previous);
 assert.deepEqual(owner.attachments,[{id:'old'}]);
 assert.equal(removed,true); assert.equal(opened,true);
});

test('preview reopens only a server tab belonging to the current thread',async()=>{
 const method=source.slice(source.indexOf('  private async openPreview()'),source.indexOf('  private async createPreviewTab('));
 const compiled=ts.transpileModule('return class { '+method+' }',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const owner={generationValue:()=>7,async rpcRequest(){return {sessions:[{threadId:'other',runtime:'server',tabId:'bad',navStatus:{}},{threadId:'t',runtime:'desktop',tabId:'desktop',navStatus:{}},{threadId:'t',runtime:'server',tabId:'older',updatedAt:'2026-01-01T00:00:00.000Z',navStatus:{url:'http://localhost:1000'}},{threadId:'t',runtime:'server',tabId:'good',updatedAt:'2026-01-01T00:01:00.000Z',navStatus:{url:'http://localhost:1234'}}]}}};
 const Page=new Function('client','record','text','previewTabs',compiled)(owner,x=>x,x=>x,previewTabs);const page=new Page();
 Object.assign(page,{ready:true,threadId:'t',selectedLocalId:'env',previewTabs:new Map(),panelOpen:true});
 await page.openPreview();assert.equal(page.page,'preview');assert.equal(page.previewTabs.get('env:t'),'good');assert.equal(page.previewAddress,'http://localhost:1234');assert.equal(page.previewAutoConnect,true);
});
test('voice draft host routes active prompt, background thread textDrafts without touching DraftStore, and background new-task drafts safely without sending',async()=>{
 const { parseVoiceOwnerKey } = await import('../entry/src/main/ets/protocol/Voice.ts');
 const method=source.slice(source.indexOf('  private readVoiceDraft('),source.indexOf('  private async startInlineVoiceInput('));
 const compiled=ts.transpileModule('return class { '+method+' }',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const draftStoreSaves=[];
 const mockDraftStore={async save(next){draftStoreSaves.push(next)}};
 const Page=new Function('MAX_SHARED_TEXT_CHARS','parseVoiceOwnerKey','draftStore',compiled)(20,parseVoiceOwnerKey,mockDraftStore);
 const page=new Page();
 let saves=0; let caretPos=-1;
 const bgContext=[{kind:'mention',contextId:'c1'}];
 const bgDraftRecord={version:1,draftId:'d2',localId:'e',environmentId:'env1',projectId:'p1',text:'init',modelSelection:{instanceId:'c',model:'m'},runtimeMode:'auto',interactionMode:'default',workspace:{mode:'local',branch:'',worktreePath:'',startFromOrigin:true},attachments:[],context:[],updatedAt:1};
 Object.assign(page,{
  selectedLocalId:'e',draftMode:false,threadId:'t1',activeDraftId:'',
  draftKey:()=> 'e\nT:t1',prompt:'old',composerCursor:3,composerSelectionEnd:3,
  composerController:{caretPosition:(n)=>{caretPos=n}},
  busy:false,unknown:false,
  environmentEntries:[{localId:'e',deleting:false}],
  scopedThreads:[{localId:'e',id:'t1'},{localId:'e',id:'t2'}],
  textDrafts:new Map([['e\nT:t2','bg']]),
  contextDrafts:new Map([['e\nT:t2',bgContext]]),
  draftRecords:[bgDraftRecord],
  scheduleDraftSave:()=>saves++,
  send(){throw Error('must not send')}
 });
 // Active composer commit updates prompt + caret + scheduleDraftSave
 assert.equal(page.commitVoiceDraft('e\nT:t1','old new',{start:7,end:7}),'committed');
 assert.equal(page.prompt,'old new');assert.equal(page.composerCursor,7);assert.equal(caretPos,7);assert.equal(saves,1);
 // Over-limit & busy/unknown guard
 assert.equal(page.commitVoiceDraft('e\nT:t1','x'.repeat(30),{start:30,end:30}),'over-limit');
 assert.equal(page.prompt,'old new');
 page.busy=true;assert.equal(page.commitVoiceDraft('e\nT:t1','blocked',{start:7,end:7}),'busy');page.busy=false;
 // Background thread draft writes ONLY textDrafts, preserves contextDrafts, never touches DraftStore
 assert.equal(page.commitVoiceDraft('e\nT:t2','bg spoken',{start:9,end:9}),'committed');
 assert.equal(page.textDrafts.get('e\nT:t2'),'bg spoken');
 assert.equal(page.contextDrafts.get('e\nT:t2'),bgContext);
 assert.equal(draftStoreSaves.length,0);
 // Background new-task draft updates draftRecords and calls draftStore.save
 assert.equal(page.commitVoiceDraft('e\nD:d2','init spoken',{start:11,end:11}),'committed');
 assert.equal(page.draftRecords[0].text,'init spoken');
 assert.equal(draftStoreSaves.length,1);
 // Missing/deleted targets fail safely with draft-unavailable
 assert.equal(page.commitVoiceDraft('e\nT:deleted','lost',{start:4,end:4}),'draft-unavailable');
 assert.equal(page.commitVoiceDraft('e\nD:deleted','lost',{start:4,end:4}),'draft-unavailable');
});
test('notification click waits for initialization, liveSynced, resolves optional localId, queries archive RPC on miss, and handles concurrent taps safely',async()=>{
 const notifApi=await import((await import('./load-core.mjs')).localNotificationsUrl);
 const projApi=await import((await import('./load-core.mjs')).projectsUrl);
 const method=source.slice(source.indexOf('  private async openNotificationTarget('),source.indexOf('  private currentVoiceOwnerKey('));
 const compiled=ts.transpileModule('return class { '+method+' }',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 let pendingEntry={target:{localId:'e',environmentId:'env',threadId:'t'},revision:1};
 let clears=0,opened=[],openedArchived=[],archiveCalls=0;
 const Page=new Function(
  'peekNotificationEntry','clearNotificationTarget','resolveNotificationEnvironment','notificationTargetKey','isVoiceSessionActive','scopedThreadView','threadView','projectView',
  compiled
 )(
  ()=>pendingEntry,
  (expectedRev)=>{
   if(expectedRev!==undefined&&pendingEntry&&pendingEntry.revision!==expectedRev)return;
   clears++;pendingEntry=undefined;
  },
  notifApi.resolveNotificationEnvironment,
  notifApi.notificationTargetKey,
  phase=>phase==='recording'||phase==='transcribing',
  projApi.scopedThreadView,
  projApi.threadView,
  projApi.projectView
 );
 const page=new Page();
 const entry={localId:'e',environmentId:'env',kind:'bearer',enabled:true,deleting:false,label:'Host'};
 let ownerGen=1;
 const clientOwner={
  ready:true,
  generationValue:()=>ownerGen,
  archivedShellSnapshot:async()=>{
   archiveCalls++;
   return {
    projects:[{id:'p-arch',title:'ArchRepo',workspaceRoot:'/arch'}],
    threads:[{id:'t-arch-rpc',title:'Remote Archived',projectId:'p-arch',archivedAt:'2026-12-03T00:00:00.000Z'}]
   };
  },
  shell:{liveSynced:false,threads:[],archived:[],projects:[{id:'p1',label:'Proj'}]}
 };
 const thread={localId:'e',id:'t'};
 const threadB={localId:'e',id:'t-b'};
 Object.assign(page,{
  alive:true,loaded:false,appForeground:true,page:'sessions',selectedLocalId:'e',scopedThreads:[thread,threadB],
  registry:()=>({directory:{selectedLocalId:'e',entries:[entry]},entryVisible:()=>true,clients:new Map([['e',clientOwner]])}),
  openScopedThread:async(value,isValid)=>{assert.equal(isValid(),true);opened.push(value.id);return true},
  openArchivedThread:async(value,isValid)=>{assert.equal(isValid(),true);openedArchived.push(value.id)}
 });
 // Waits while not loaded
 await page.openNotificationTarget();assert.equal(clears,0);
 // Rejects old/mismatched environment identity
 page.loaded=true;entry.environmentId='changed';await page.openNotificationTarget();assert.equal(clears,1);assert.equal(opened.length,0);
 // Waits for shell.liveSynced even when client.ready is true (P0-5)
 pendingEntry={target:{localId:'e',environmentId:'env',threadId:'t'},revision:2};
 entry.environmentId='env';await page.openNotificationTarget();assert.equal(clears,1);assert.equal(opened.length,0);
 // Opens once liveSynced is true
 clientOwner.shell.liveSynced=true;await page.openNotificationTarget();assert.equal(clears,2);assert.deepEqual(opened,['t']);
 // Defers while recording or modal open without clearing target
 pendingEntry={target:{localId:'e',environmentId:'env',threadId:'t'},revision:3};
 page.voiceSnapshot={state:{phase:'recording'}};await page.openNotificationTarget();assert.equal(clears,2);assert.match(page.status,/录音/);
 page.voiceSnapshot={state:{phase:'idle'}};page.panelOpen=true;await page.openNotificationTarget();assert.equal(clears,2);assert.match(page.status,/弹窗/);
 page.panelOpen=false;
 // P1 #11: Remote push without localId and empty owner.shell.archived queries owner.archivedShellSnapshot()!
 pendingEntry={target:{environmentId:'env',threadId:'t-arch-rpc',kind:'completed'},revision:4};
 await page.openNotificationTarget();
 assert.equal(archiveCalls,1);
 assert.equal(clears,3);
 assert.deepEqual(openedArchived,['t-arch-rpc']);
 // P1 #12: Newer tap arriving during await persistDraft() aborts tap A without losing tap B, and immediately processes tap B in finally!
 pendingEntry={target:{localId:'e',environmentId:'env',threadId:'t'},revision:5};
 page.draftMode=true;
 let releaseSave;
 page.persistDraft=()=>new Promise((resolve)=>{releaseSave=resolve;});
 const navA=page.openNotificationTarget();
 assert.equal(page.openingNotification,true);
 // Tap B arrives while tap A is awaiting persistDraft
 pendingEntry={target:{localId:'e',environmentId:'env',threadId:'t-b'},revision:6};
 page.draftMode=false;
 releaseSave();
 await navA;
 await new Promise((r)=>setTimeout(r,10));
 assert.deepEqual(opened,['t','t-b']);
 assert.equal(pendingEntry,undefined);
 // P1 #12: Environment reconnect (ownerGen change) during await persistDraft() aborts stale navigation!
 pendingEntry={target:{localId:'e',environmentId:'env',threadId:'t'},revision:7};
 page.draftMode=true;
 page.persistDraft=async()=>{ownerGen=2;};
 await page.openNotificationTarget();
 assert.deepEqual(opened,['t','t-b']);
 // Target was NOT cleared on transient reconnect abort so it can retry cleanly once ready again
 assert.equal(pendingEntry?.revision,7);
 // Real-device regression: waiting on an unready owner triggers registry.reconnect AT MOST ONCE per tap revision (prevents cold-start reconnect storm!)
 let reconnectCalls=0;
 clientOwner.ready=false;clientOwner.connectionPending=false;clientOwner.reconnectPending=false;clientOwner.shell.liveSynced=false;
 const regWithReconnect={
  directory:{selectedLocalId:'e',entries:[entry]},entryVisible:()=>true,clients:new Map([['e',clientOwner]]),
  prioritizeNotificationTarget(){},
  async reconnect(){reconnectCalls+=1;await page.openNotificationTarget();}
 };
 page.registry=()=>regWithReconnect;
 pendingEntry={target:{localId:'e',environmentId:'env',threadId:'t'},revision:8};
 await page.openNotificationTarget();
 await page.openNotificationTarget();
 assert.equal(reconnectCalls,1);
 // A newer tap revision (9) may kick reconnect once more if still disconnected
 pendingEntry={target:{localId:'e',environmentId:'env',threadId:'t'},revision:9};
 await page.openNotificationTarget();
 assert.equal(reconnectCalls,2);
});

test('device open uses the returned booted identity and rejects another host',async()=>{
 const method=source.slice(source.indexOf('  private async openDevice('),source.indexOf('  private previewCurrent()'));
 const compiled=ts.transpileModule('return class { '+method+' }',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 for(const hostId of ['local','other']){
  const owner={async rpcRequest(){return {threadId:'t',hostId,deviceId:'emulator-5554',platform:'android'}}};
  const Page=new Function('client','safeDeviceHubBase','record','text',compiled)(owner,x=>x,x=>x,x=>x);const page=new Page();
  Object.assign(page,{previewThreadId:'t',previewCurrent:()=>true,page:'device-picker'});
  const device={platform:'android',physical:false,hostId:'local',id:'Pixel'};
  if(hostId==='other'){await assert.rejects(page.openDevice(device,'/api/device-hub','local'),/身份/);assert.equal(page.page,'device-picker')}
  else{await page.openDevice(device,'/api/device-hub','local');assert.equal(page.deviceChoice.id,'emulator-5554');assert.equal(page.page,'android-device')}
 }
});

test('explicit media reconnect refreshes generation only for the original ready owner and thread',()=>{
 const method=source.slice(source.indexOf('  private rebindPreviewConnection()'),source.indexOf('  private previewCurrent()'));
 const compiled=ts.transpileModule('return class { '+method+' }',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const owner={ready:true,generationValue:()=>9};const Page=new Function('client',compiled)(owner);const page=new Page();
 Object.assign(page,{previewConnection:owner,previewThreadId:'t',threadId:'t',previewGeneration:1});
 page.rebindPreviewConnection();assert.equal(page.previewGeneration,9);
 page.threadId='other';assert.throws(()=>page.rebindPreviewConnection());page.threadId='t';owner.ready=false;assert.throws(()=>page.rebindPreviewConnection());
});

test('launcher shortcuts wait for initialization and preserve drafts before one navigation',async()=>{
 const method=source.slice(source.indexOf('  private async openShortcut('),source.indexOf('  private async openNotificationTarget('));
 const compiled=ts.transpileModule('return class { '+method+' }',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 let pending={id:1,action:'new-task'};const events=[];
 const Page=new Function('peekShortcut','consumeShortcut','peekNotificationTarget',compiled)(()=>pending,id=>{if(pending?.id!==id)return false;pending=undefined;events.push('consume');return true},()=>undefined);
 const p=Object.assign(new Page(),{alive:true,ready:true,environmentEntries:[{enabled:true}],loaded:false,appForeground:true,shortcutDraftsLoaded:true,page:'chat',selectedLocalId:'e',draftMode:true,
  persistDraft:async()=>events.push('save'),startNewTask:async()=>events.push('new')});
 await p.openShortcut();assert.deepEqual(events,[]);
 p.loaded=true;p.ready=false;await p.openShortcut();assert.deepEqual(events,[]);p.ready=true;p.busy=true;await p.openShortcut();assert.deepEqual(events,[]);
 p.busy=false;await p.openShortcut();assert.deepEqual(events,['save','consume','new']);
 await p.openShortcut();assert.equal(events.length,3);
 pending={id:2,action:'sessions'};p.page='files';await p.openShortcut();assert.equal(p.page,'files');assert.match(p.status,/返回会话/);
 pending={id:3,action:'sessions'};p.page='chat';await p.openShortcut();assert.equal(p.page,'sessions');
});

test('home connection states prevent empty-thread flash before first shell snapshot and show non-blocking reconnect header with cached threads',()=>{
 const helpers = source.slice(source.indexOf('  private hasEnabledEnvironment()'), source.indexOf('  @Builder\n  iconButton('));
 const compiled = ts.transpileModule('return class { ' + helpers + ' }', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
 const Page = new Function(compiled)();
 const page = Object.assign(new Page(), {
  loaded: true, restoringEnvironments: false, anyEnvironmentReady: true, anyEnvironmentHasShell: false,
  anyEnvironmentLiveSynced: false, reconnectingCount: 1, offlineCount: 0, status: '正在同步会话',
  environmentEntries: [{ localId: 'a', enabled: true, deleting: false }], scopedThreads: []
 });
 // Connection is ready but subscribeShell snapshot has not arrived yet: must stay in loading state, never flash empty thread list!
 assert.equal(page.homeWaitingForFirstSnapshot(), true);
 assert.equal(page.homeAllOfflineWithoutCache(), false);
 assert.equal(page.showHomeStatusBanner(), false);

 // Cached threads present while reconnecting: show non-blocking top-left reconnect indicator and suppress raw status strip
 page.scopedThreads = [{ id: 't1' }];
 page.anyEnvironmentHasShell = true;
 page.anyEnvironmentReady = false;
 page.reconnectingCount = 2;
 assert.equal(page.homeWaitingForFirstSnapshot(), false);
 assert.equal(page.homeShowReconnectingHeader(), true);
 assert.equal(page.homeConnectionLabel(), '正在重连 2 个环境');
 assert.equal(page.showHomeStatusBanner(), false);

 // Live sync completes with 0 threads: no longer waiting, safe to render empty ThreadList
 page.scopedThreads = [];
 page.anyEnvironmentReady = true;
 page.anyEnvironmentHasShell = true;
 page.anyEnvironmentLiveSynced = true;
 page.reconnectingCount = 0;
 assert.equal(page.homeWaitingForFirstSnapshot(), false);
 assert.equal(page.homeAllOfflineWithoutCache(), false);
 assert.equal(page.homeThreadListLoading(), false);
});

test('forkFromMessage forwards sourceThreadId and title, prevents duplicate forks, and ignores stale navigation', async () => {
 const methods = source.slice(source.indexOf('  private currentChatTitle()'), source.indexOf('  private refreshExtras()'));
 const compiled = ts.transpileModule('return class { ' + methods + ' }', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
 const calls = [];
 const watched = [];
 let resolveFork;
 const mockClient = {
  thread: { threadId: 'child-t', details: { title: 'Fallback Title' } },
  canScope: () => true,
  forkThread: (runId, sideChat, sourceThreadId, title) => {
   calls.push({ runId, sideChat, sourceThreadId, title });
   return new Promise((r) => { resolveFork = r; });
  }
 };
 const Page = new Function('client', compiled)(mockClient);
 const page = Object.assign(new Page(), {
  alive: true, ready: true, busy: false, unknown: false, forkingMessageId: '',
  selectedLocalId: 'env-1', threadId: 'child-t', cachedChatTitle: 'Session Title',
  threads: [{ id: 'child-t', label: 'Session Title' }], panelOpen: true, status: '',
  async watch(id) { watched.push(id); }
 });

 const pending = page.forkFromMessage('msg-1', 'run-9', 'parent-t');
 assert.equal(page.busy, true);
 assert.equal(page.forkingMessageId, 'msg-1');
 // Concurrent second fork click while first is in-flight is ignored
 await page.forkFromMessage('msg-2', 'run-10', 'child-t');
 assert.equal(calls.length, 1);
 assert.deepEqual(calls[0], { runId: 'run-9', sideChat: false, sourceThreadId: 'parent-t', title: 'Session Title fork' });
 resolveFork('forked-thread-id');
 await pending;
 assert.deepEqual(watched, ['forked-thread-id']);
 assert.equal(page.busy, false);
 assert.equal(page.forkingMessageId, '');
 assert.equal(page.panelOpen, false);

 // If thread changed while fork was in-flight, do not hijack navigation
 const pendingStale = page.forkFromMessage('msg-3', 'run-11', 'child-t');
 page.threadId = 'other-thread';
 resolveFork('forked-stale-id');
 await pendingStale;
 assert.deepEqual(watched, ['forked-thread-id']);
 assert.equal(page.forkingMessageId, '');

 // Offline or missing scope blocks fork
 page.threadId = 'child-t';
 page.ready = false;
 await page.forkFromMessage('msg-4', 'run-12', 'child-t');
 assert.equal(calls.length, 2);

 // Light & dark SVG icons for copy/check/fork exist
 for (const theme of ['base', 'dark']) {
  for (const name of ['ui_copy.svg', 'ui_check.svg', 'ui_fork.svg']) {
   const svg = await readFile(new URL(`../entry/src/main/resources/${theme}/media/${name}`, import.meta.url), 'utf8');
   assert.ok(svg.includes('<svg') && svg.includes('viewBox="0 0 24 24"'), `${theme}/${name}`);
  }
 }
});

test('chat subpages stay layered over chat and returnToChatWithScrollRestore avoids bumping a preserved scroller', async () => {
 const subpageMethod = source.slice(source.indexOf('  private isChatSubpage()'), source.indexOf('  private showHomeBottomBar()'));
 const restoreMethod = source.slice(source.indexOf('  private needsChatScrollFallback('), source.indexOf('  private openHtmlFullscreen('));
 const compiled = ts.transpileModule('return class { ' + subpageMethod + '\n' + restoreMethod + ' }', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
 const Page = new Function(compiled)();
 const page = new Page();

 page.page = 'files';
 assert.equal(page.isChatSubpage(), true);
 page.page = 'review';
 assert.equal(page.isChatSubpage(), true);
 page.page = 'html-viewer';
 page.htmlViewerEntry = undefined;
 assert.equal(page.isChatSubpage(), false);
 page.htmlViewerEntry = { id: 'e1' };
 assert.equal(page.isChatSubpage(), true);
 page.page = 'sessions';
 assert.equal(page.isChatSubpage(), false);

 const scrolledTo = [];
 Object.assign(page, {
  alive: true,
  page: 'files',
  draftMode: false,
  selectedLocalId: 'env-1',
  threadId: 'thread-1',
  messages: [{ id: 'm1' }],
  pendingScrollRestore: { localId: 'env-1', threadId: 'thread-1', scrollY: 1200, scrollIndex: 8 },
  scroller: {
   currentOffset: () => ({ xOffset: 0, yOffset: 1200 }),
   isAtEnd: () => true,
   scrollTo: (opts) => scrolledTo.push(opts),
   scrollToIndex: (idx) => scrolledTo.push({ index: idx })
  }
 });
 page.returnToChatWithScrollRestore();
 assert.equal(page.page, 'chat');
 assert.equal(page.pendingScrollRestore, undefined);
 await new Promise(r => setTimeout(r, 260));
 assert.deepEqual(scrolledTo, []);

 // Fallback still triggers if the List unexpectedly reset to y=0 while not at end
 page.page = 'files';
 page.pendingScrollRestore = { localId: 'env-1', threadId: 'thread-1', scrollY: 960, scrollIndex: 6 };
 page.scroller = {
  currentOffset: () => ({ xOffset: 0, yOffset: 0 }),
  isAtEnd: () => false,
  scrollTo: (opts) => scrolledTo.push(opts),
  scrollToIndex: (idx) => scrolledTo.push({ index: idx })
 };
 page.returnToChatWithScrollRestore();
 await new Promise(r => setTimeout(r, 100));
 assert.deepEqual(scrolledTo, [{ xOffset: 0, yOffset: 960 }]);
});

test('addExternalContext persists drafts, replaces retries in place, enforces capacity, and rolls back on failure', async () => {
 const extMethod = source.slice(source.indexOf('  private async addExternalContext('), source.indexOf('  private currentWorkspace()'));
 const compiled = ts.transpileModule('return class { ' + extMethod + ' }', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
 const Page = new Function('contextRecord', 'R4_MAX_CONTEXT_RECORDS', compiled)(contextRecord, R4_MAX_CONTEXT_RECORDS);
 const makeRecord = (id, text) => ({
  version: 1,
  contextId: id,
  kind: 'review-comment',
  label: 'src/a.ts:1',
  text,
  filePath: 'src/a.ts'
 });

 let persistCalls = 0;
 let persistError = null;
 const page = Object.assign(new Page(), {
  draftMode: true,
  draftContext: [],
  contextDrafts: new Map(),
  status: '',
  draftKey: () => 'env-1\nD:draft-1',
  async persistDraft() {
   persistCalls++;
   if (persistError) throw persistError;
  }
 });

 // 1. Valid record succeeds and persists in draftMode
 assert.equal(await page.addExternalContext(makeRecord('rev-1', 'first draft'), 'src/a.ts'), true);
 assert.equal(persistCalls, 1);
 assert.equal(page.draftContext.length, 1);
 assert.equal(page.draftContext[0].payload.text, 'first draft');
 assert.equal(page.contextDrafts.get('env-1\nD:draft-1').length, 1);
 assert.match(page.status, /已加入上下文/);

 // 2. Retrying same contextId replaces in place without duplicating
 assert.equal(await page.addExternalContext(makeRecord('rev-1', 'updated draft'), 'src/a.ts'), true);
 assert.equal(persistCalls, 2);
 assert.equal(page.draftContext.length, 1);
 assert.equal(page.draftContext[0].payload.text, 'updated draft');

 // 3. Exceeding max context records returns false without mutating draftContext
 const full = [];
 for (let i = 0; i < R4_MAX_CONTEXT_RECORDS; i++) {
  full.push(contextRecord(makeRecord('cap-' + i, 'item ' + i)));
 }
 page.draftContext = full.slice();
 page.contextDrafts.set('env-1\nD:draft-1', full.slice());
 assert.equal(await page.addExternalContext(makeRecord('overflow-id', 'too many'), 'src/a.ts'), false);
 assert.equal(page.draftContext.length, R4_MAX_CONTEXT_RECORDS);
 assert.match(page.status, /上限/);

 // Replacing an existing contextId at capacity still succeeds
 assert.equal(await page.addExternalContext(makeRecord('cap-0', 'replaced at cap'), 'src/a.ts'), true);
 assert.equal(page.draftContext.length, R4_MAX_CONTEXT_RECORDS);
 assert.equal(page.draftContext[0].payload.text, 'replaced at cap');

 // 4. persistDraft throwing rolls back draftContext & contextDrafts and returns false
 page.draftContext = [contextRecord(makeRecord('keep-1', 'keep'))];
 page.contextDrafts.set('env-1\nD:draft-1', page.draftContext.slice());
 persistError = new Error('disk full');
 assert.equal(await page.addExternalContext(makeRecord('fail-1', 'should rollback'), 'src/a.ts'), false);
 assert.deepEqual(page.draftContext.map(item => item.contextId), ['keep-1']);
 assert.deepEqual(page.contextDrafts.get('env-1\nD:draft-1').map(item => item.contextId), ['keep-1']);
 assert.equal(page.status, 'disk full');

 // 5. Invalid payload returns false without mutating draftContext
 persistError = null;
 assert.equal(await page.addExternalContext({}, 'bad'), false);
 assert.deepEqual(page.draftContext.map(item => item.contextId), ['keep-1']);
});

test('send in draftMode formats worktree layout policy/approval errors and preserves full draft state', async () => {
 const cases = [
  {
   raw: 'Organization policy does not allow t3.json worktreeLayout commands.',
   config: { managedPolicy: { organization: 'Acme Corp', limits: { worktreeLayoutCommands: false } } },
   expectPattern: /Acme Corp.*工作树布局命令/
  },
  {
   raw: 'This repository defines t3.json worktreeLayout commands that nobody has approved yet.',
   config: {},
   expectPattern: /尚未批准的工作树布局命令/
  }
 ];
 for (const scenario of cases) {
  const workspace = { mode: 'worktree', branch: 'main', worktreePath: '', startFromOrigin: true };
  const context = [{ contextId: 'ctx-1', kind: 'file', label: 'a.ts', text: 'x' }];
  const owner = {
   attachments: [],
   config: scenario.config,
   launch: async () => { throw new Error(scenario.raw); }
  };
  const Page = new Function('client', code)(owner);
  const page = Object.assign(new Page(), {
   incomingPairing: () => {},
   prompt: 'implement worktree feature',
   draftMode: true,
   activeDraftId: 'draft-42',
   threadId: '',
   projectId: 'proj-1',
   selectedLocalId: 'env-a',
   taskSettings: { runtimeMode: 'auto' },
   draftWorkspace: workspace,
   draftContext: context,
   draftIsGitRepo: true,
   draftRepoChoices: [],
   textDrafts: new Map(),
   contextDrafts: new Map(),
   draftKey: () => 'env-a\nD:draft-42',
   persistDraft: async () => {},
   deleteDraft: async () => { throw new Error('must not delete draft on rejected launch'); }
  });
  await page.send();
  assert.match(page.status, scenario.expectPattern);
  assert.equal(page.draftMode, true);
  assert.equal(page.activeDraftId, 'draft-42');
  assert.equal(page.prompt, 'implement worktree feature');
  assert.deepEqual(page.draftContext, context);
  assert.deepEqual(page.draftWorkspace, workspace);
  assert.equal(page.busy, false);
 }
});

test('Index wires McpAppView context/fullscreen lifecycle and RequestCard reactive secret reference permission', () => {
 assert.ok(source.includes("canUseSecretReferences: this.canUseSecretReferences"));
 assert.ok(source.includes("this.canUseSecretReferences = !this.draftMode && client.ready && !this.unknown && client.canScope('providers:manage') === true;"));
 assert.ok(source.includes("environmentId: this.draftEnvironment()"));
 assert.ok(source.includes("awaitingUser: this.actions.length > 0"));
 assert.ok(source.includes("presentedFullscreen: this.panelOpen && this.panel === 'mcp-app' && this.fullscreenMcpApp?.id === entry.id"));
 assert.ok(source.includes("this.selectedLocalId + ':mcpapp:' + entry.id + ':' + entry.app.attachmentId"));
 assert.ok(!source.includes("this.selectedLocalId + ':mcpapp:' + entry.id + ':' + entry.revision"));
 assert.ok(source.includes("formatWorktreeLayoutError(this.worktreeSetup.error, client.config) || this.worktreeSetup.error"));
});

test('sendMcpAppMessage uses text-only client.sendMcpAppMessage, enforces pinned thread, and keeps composer attachments untouched', async () => {
 const mcpMethod = source.slice(
  source.indexOf('  private async sendMcpAppMessage('),
  source.indexOf('  private async startPrAgentTask(')
 );
 const compiled = ts.transpileModule(
  "const followUpDelivery=globalThis.__uiFollowUpDelivery; const runStopRequested=globalThis.__uiRunStopRequested; const workspacePrefs={followUpBehavior:'steer'}; return class { " + mcpMethod + ' }',
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
 ).outputText;
 const sentMcp = [];
 const stagedAttachments = [{ id: 'att-1', type: 'file', name: 'notes.txt', mimeType: 'text/plain', sizeBytes: 12 }];
 const mockClient = {
  ready: true,
  attachments: stagedAttachments.slice(),
  thread: { threadId: 'thread-1', runs: [], items: [] },
  unconfirmedStopRunId() { return ''; },
  async send() {
   throw new Error('MCP App message must not call client.send');
  },
  async sendMcpAppMessage(targetThreadId, body, delivery) {
   sentMcp.push({ targetThreadId, body, delivery });
  }
 };
 const Page = new Function('client', compiled)(mockClient);
 const page = Object.assign(new Page(), {
  draftMode: false,
  busy: false,
  unknown: false,
  threadId: 'thread-1',
  attachments: stagedAttachments.slice()
 });

 // Whitespace-only body is a no-op
 await page.sendMcpAppMessage('   \n\t  ', 'thread-1');
 assert.equal(sentMcp.length, 0);

 // Matching pinned thread sends via client.sendMcpAppMessage and never touches attachments
 await page.sendMcpAppMessage('  apply action  ', 'thread-1');
 assert.deepEqual(sentMcp, [{ targetThreadId: 'thread-1', body: 'apply action', delivery: 'auto' }]);
 assert.deepEqual(page.attachments, stagedAttachments);
 assert.deepEqual(mockClient.attachments, stagedAttachments);

 // Running thread resolves steer delivery
 mockClient.thread.runs = [{ id: 'run-1', status: 'running' }];
 await page.sendMcpAppMessage('follow up', 'thread-1');
 assert.deepEqual(sentMcp.at(-1), { targetThreadId: 'thread-1', body: 'follow up', delivery: 'steer' });

 // Mismatched pinnedThreadId rejects without sending
 await assert.rejects(page.sendMcpAppMessage('stale', 'thread-other'), /目标会话已变化/);
 assert.equal(sentMcp.length, 2);

 // Active client thread mismatch also rejects
 mockClient.thread = { threadId: 'thread-2', runs: [] };
 await assert.rejects(page.sendMcpAppMessage('stale', 'thread-1'), /目标会话已变化/);
 assert.equal(sentMcp.length, 2);
 assert.deepEqual(page.attachments, stagedAttachments);
 assert.deepEqual(mockClient.attachments, stagedAttachments);

 // Both inline and fullscreen McpAppView call sites forward pinnedThreadId
 const matches = source.match(/onSendMessage:\s*\(body:\s*string,\s*pinnedThreadId\?:\s*string\)\s*=>\s*this\.sendMcpAppMessage\(body,\s*pinnedThreadId\)/g) || [];
 assert.equal(matches.length, 2);
});

test('worktree send stores recovery snapshot and restoreWorktreeDraft restores editable draft with original or root workspace without launching', async () => {
 const restoreMethod = source.slice(
  source.indexOf('  private worktreeRecoveryDraftFor('),
  source.indexOf('  private async forget(')
 );
 const compiled = ts.transpileModule(
  "const followUpDelivery=globalThis.__uiFollowUpDelivery; const formatWorktreeLayoutError=globalThis.__uiFormatWorktreeLayoutError; const workspacePrefs={followUpBehavior:'steer'}; const voiceSession={blocksSubmission:()=>false}; return class { " + method + '\n' + restoreMethod + ' }',
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
 ).outputText;

 let launchCount = 0;
 let nextThreadSeq = 0;
 let savedDraftBatches = [];
 const stagedAttachments = [{ id: 'att-1', name: 'spec.png', mimeType: 'image/png', sizeBytes: 1024 }];
 const mockClient = {
  attachments: stagedAttachments.slice(),
  config: {},
  activeEnvironmentId: () => 'remote-env-1',
  launch: async () => {
   launchCount++;
   mockClient.attachments = [];
   return 'wt-thread-' + (++nextThreadSeq);
  },
  watch: async () => {}
 };
 const mockDraftStore = { save: async (rows) => { savedDraftBatches.push(rows.slice()); } };
 const mockUtil = { generateRandomUUID: () => 'gen-draft-id' };
 const Page = new Function('client', 'emptyWorkspace', 'draftStore', 'util', 'configEnvironmentId', compiled)(
  mockClient, emptyWorkspace, mockDraftStore, mockUtil, () => 'remote-env-1'
 );

 const originalContext = [{ version: 1, kind: 'file', contextId: 'ctx-wt', label: 'a.ts', payload: { path: 'a.ts' } }];
 const originalSettings = {
  modelSelection: { instanceId: 'codex', model: 'gpt-5', options: [{ id: 'effort', value: 'high' }] },
  runtimeMode: 'auto',
  interactionMode: 'plan'
 };
 const originalWorkspace = {
  mode: 'worktree',
  branch: 'feat/worktree',
  worktreePath: '',
  startFromOrigin: true,
  repositories: ['repo-a', 'repo-b']
 };

 let persistCalls = 0;
 const deletedDraftIds = [];
 const begunCalls = [];
 const page = Object.assign(new Page(), {
  incomingPairing: () => {},
  prompt: 'build worktree feature',
  draftMode: true,
  activeDraftId: 'draft-wt-1',
  threadId: '',
  projectId: 'proj-wt',
  selectedLocalId: 'env-1',
  draftEnvironment: () => 'remote-env-1',
  draftModelCustomized: false,
  taskSettings: originalSettings,
  draftWorkspace: originalWorkspace,
  draftContext: originalContext.slice(),
  draftIsGitRepo: true,
  draftRepoChoices: [],
  attachments: stagedAttachments.slice(),
  draftRecords: [],
  textDrafts: new Map(),
  contextDrafts: new Map(),
  worktreeDraftRecoveries: new Map(),
  draftKey: () => 'env-1\nD:draft-wt-1',
  persistDraft: async () => { persistCalls++; },
  deleteDraft: async (id) => { deletedDraftIds.push(id); },
  beginDraft: async (projId, existingDraftId) => {
   begunCalls.push([projId, existingDraftId || '']);
   const rec = existingDraftId ? page.draftRecords.find((d) => d.draftId === existingDraftId) : undefined;
   page.draftMode = true;
   page.projectId = projId;
   page.threadId = '';
   page.activeDraftId = rec ? rec.draftId : 'draft-restored-' + begunCalls.length;
   page.prompt = rec ? rec.text : '';
   page.draftContext = rec ? rec.context.slice() : [];
   page.attachments = rec ? rec.attachments.slice() : [];
   page.taskSettings = rec
    ? { modelSelection: rec.modelSelection, runtimeMode: rec.runtimeMode, interactionMode: rec.interactionMode }
    : { modelSelection: { instanceId: '', model: '' }, runtimeMode: 'approval-required', interactionMode: 'default' };
   page.draftWorkspace = rec ? rec.workspace : emptyWorkspace();
  }
 });

 // 1. Launching a worktree draft persists complete recovery draft (including attachments) without deleting it on ack
 await page.send();
 assert.equal(launchCount, 1);
 assert.equal(page.draftMode, false);
 assert.equal(page.threadId, 'wt-thread-1');
 assert.equal(page.prompt, '');
 assert.equal(deletedDraftIds.length, 0, 'worktree launch must retain persisted draft until setup succeeds');
 const persistedRec = page.worktreeRecoveryDraftFor('env-1', 'wt-thread-1');
 assert.ok(persistedRec);
 assert.equal(persistedRec.projectId, 'proj-wt');
 assert.equal(persistedRec.text, 'build worktree feature');
 assert.deepEqual(persistedRec.attachments, stagedAttachments);
 assert.deepEqual(persistedRec.context, originalContext);
 assert.deepEqual(persistedRec.workspace, originalWorkspace);

 // 2. Simulate app restart (in-memory map empty): restoreWorktreeDraft(false) still restores text, context, attachments, and workspace
 page.worktreeDraftRecoveries.clear();
 await page.restoreWorktreeDraft(false);
 assert.equal(launchCount, 1);
 assert.deepEqual(begunCalls, [['proj-wt', 'draft-wt-1']]);
 assert.equal(page.draftMode, true);
 assert.equal(page.projectId, 'proj-wt');
 assert.equal(page.prompt, 'build worktree feature');
 assert.deepEqual(page.attachments, stagedAttachments);
 assert.deepEqual(page.draftContext, originalContext);
 assert.deepEqual(page.taskSettings, originalSettings);
 assert.deepEqual(page.draftWorkspace, originalWorkspace);
 assert.equal(page.worktreeRecoveryDraftFor('env-1', 'wt-thread-1'), undefined);
 assert.match(page.status, /已恢复原草稿、附件与工作区选择/);

 // 3. Re-send and restoreWorktreeDraft(true) switches workspace to root (local) while preserving attachments
 mockClient.attachments = stagedAttachments.slice();
 await page.send();
 assert.equal(launchCount, 2);
 assert.equal(page.threadId, 'wt-thread-2');
 assert.ok(page.worktreeRecoveryDraftFor('env-1', 'wt-thread-2'));
 await page.restoreWorktreeDraft(true);
 assert.equal(launchCount, 2);
 assert.equal(page.draftMode, true);
 assert.equal(page.prompt, 'build worktree feature');
 assert.deepEqual(page.attachments, stagedAttachments);
 assert.deepEqual(page.draftContext, originalContext);
 assert.deepEqual(page.draftWorkspace, emptyWorkspace());
 assert.equal(page.worktreeRecoveryDraftFor('env-1', 'wt-thread-2'), undefined);
 assert.match(page.status, /切换为当前工作区/);

 // 4. Local-mode launches delete draft immediately and do not create worktree recovery records
 await page.send();
 assert.equal(launchCount, 3);
 assert.equal(page.worktreeRecoveryDraftFor('env-1', 'wt-thread-3'), undefined);
 assert.equal(deletedDraftIds.length, 1);

 // 5. Clearing persisted worktree recovery removes both persisted draft and in-memory snapshot
 page.draftMode = true;
 page.activeDraftId = 'draft-done-1';
 page.prompt = 'will finish';
 page.draftWorkspace = { mode: 'worktree', branch: 'main', worktreePath: '', startFromOrigin: true };
 await page.send();
 assert.ok(page.worktreeRecoveryDraftFor('env-1', 'wt-thread-4'));
 page.clearPersistedWorktreeRecovery('env-1', 'wt-thread-4');
 assert.equal(page.worktreeRecoveryDraftFor('env-1', 'wt-thread-4'), undefined);

 // 6. Source wires recovery cleanup on upstream phase 'done', live fullscreen McpApp sync, thread-bound worktreeSetup card, and restart fallback card
 assert.ok(source.includes("worktreePhase === 'done' || worktreePhase === 'ready' || worktreePhase === 'completed'"));
 assert.ok(source.includes("this.clearPersistedWorktreeRecovery(this.selectedLocalId, client.thread.threadId)"));
 assert.ok(source.includes("client.worktreeSetupThreadId === this.threadId"));
 assert.ok(source.includes("else if (this.hasRestorableFailedWorktreeDraft())"));
 assert.ok(source.includes("const liveFullscreen = this.mcpAppEntries.find("));
 assert.ok(source.includes("!draft.worktreeRecoveryThreadId"));
 assert.ok(source.includes("label: '恢复草稿'"));
 assert.ok(source.includes("label: '改用当前工作区恢复'"));

 // 7. After restart with no live worktreeSetup card, a failed run without worktreePath still exposes hasRestorableFailedWorktreeDraft()
 page.draftMode = false;
 page.threadId = 'wt-thread-restarted-fail';
 page.worktreeSetup = undefined;
 page.draftRecords = [{
  version: 1,
  draftId: 'draft-restarted',
  localId: 'env-1',
  environmentId: 'remote-env-1',
  projectId: 'proj-wt',
  text: 'after restart',
  modelSelection: originalSettings.modelSelection,
  runtimeMode: 'auto',
  interactionMode: 'plan',
  workspace: originalWorkspace,
  attachments: stagedAttachments.slice(),
  context: originalContext.slice(),
  updatedAt: Date.now(),
  worktreeRecoveryThreadId: 'wt-thread-restarted-fail'
 }];
 mockClient.thread = { threadId: 'wt-thread-restarted-fail', runs: [{ id: 'r1', status: 'failed' }] };
 mockClient.threadWorktreePath = () => '';
 assert.equal(page.hasRestorableFailedWorktreeDraft(), true);
 mockClient.threadWorktreePath = () => '/tmp/wt';
 assert.equal(page.hasRestorableFailedWorktreeDraft(), false);
});

test('addExternalContext rollback after switching drafts during persistDraft never clobbers the newly active draft', async () => {
 const extMethod = source.slice(
  source.indexOf('  private async addExternalContext('),
  source.indexOf('  private currentWorkspace()')
 );
 const compiled = ts.transpileModule('return class { ' + extMethod + ' }', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
 const Page = new Function('contextRecord', 'R4_MAX_CONTEXT_RECORDS', compiled)(contextRecord, R4_MAX_CONTEXT_RECORDS);
 const makeRecord = (id, text) => ({
  version: 1,
  contextId: id,
  kind: 'review-comment',
  label: 'src/a.ts:1',
  text,
  filePath: 'src/a.ts'
 });

 const draftAExisting = contextRecord(makeRecord('a-keep', 'keep A'));
 const draftBExisting = contextRecord(makeRecord('b-keep', 'keep B'));
 let rejectPersist;
 const page = Object.assign(new Page(), {
  draftMode: true,
  activeDraftId: 'draft-a',
  draftContext: [draftAExisting],
  contextDrafts: new Map([
   ['env-1\nD:draft-a', [draftAExisting]],
   ['env-1\nD:draft-b', [draftBExisting]]
  ]),
  status: '',
  draftKey() {
   return 'env-1\nD:' + this.activeDraftId;
  },
  persistDraft() {
   return new Promise((_resolve, reject) => { rejectPersist = reject; });
  }
 });

 // Start adding a new context item to Draft A
 const pendingNew = page.addExternalContext(makeRecord('a-new-fail', 'new A'), 'src/a.ts');
 // Before persist finishes, user switches to Draft B
 page.activeDraftId = 'draft-b';
 page.draftContext = [draftBExisting];
 rejectPersist(new Error('disk full'));
 assert.equal(await pendingNew, false);

 // Draft B's active draftContext must stay intact; Draft A's contextDrafts entry is rolled back cleanly
 assert.deepEqual(page.draftContext.map(item => item.contextId), ['b-keep']);
 assert.deepEqual(page.contextDrafts.get('env-1\nD:draft-a').map(item => item.contextId), ['a-keep']);
 assert.deepEqual(page.contextDrafts.get('env-1\nD:draft-b').map(item => item.contextId), ['b-keep']);

 // Also verify replacing an existing contextId in Draft A rolls back to its previous item without touching Draft B
 page.activeDraftId = 'draft-a';
 page.draftContext = [draftAExisting];
 const pendingReplace = page.addExternalContext(makeRecord('a-keep', 'updated A'), 'src/a.ts');
 page.activeDraftId = 'draft-b';
 page.draftContext = [draftBExisting];
 rejectPersist(new Error('disk full 2'));
 assert.equal(await pendingReplace, false);
 assert.deepEqual(page.draftContext.map(item => item.contextId), ['b-keep']);
 assert.equal(page.contextDrafts.get('env-1\nD:draft-a')[0].payload.text, 'keep A');

 // FilesPanel wires onCompose directly to return Promise<boolean>
 assert.ok(source.includes("onCompose: (value: Object, label: string) => this.addExternalContext(value, label),"));
 assert.ok(!source.includes("onCompose: (value: Object, label: string) => { void this.addExternalContext(value, label); }"));
});

test('pairing-link paste input masks embedded credentials with InputType.Password and clears on failure', () => {
 assert.ok(
  source.includes(".accessibilityText('完整配对链接').type(InputType.Password).enableAutoFill(false).enabled(!this.busy)")
 );
});

test('Batch 7A static contracts wire HomeBottomBar workflows tab, Labs workflowsEnabled switch, PR WorkflowRunsAbout, and Index workflows pages', async () => {
 const homeBottomBar = await readFile(new URL('../entry/src/main/ets/components/ui/HomeBottomBar.ets', import.meta.url), 'utf8');
 assert.ok(homeBottomBar.includes("export type HomeTab = 'sessions' | 'home-pulls' | 'workflows' | 'usage' | 'settings';"));
 assert.ok(homeBottomBar.includes('@Prop workflowsBadgeCount: number = 0;'));
 assert.ok(homeBottomBar.includes("icon: $r('app.media.ui_tab_workflows')"));
 assert.ok(homeBottomBar.includes("badgeCount: this.workflowsBadgeCount"));

 const labsPanel = await readFile(new URL('../entry/src/main/ets/components/LabsSettingsPanel.ets', import.meta.url), 'utf8');
 assert.ok(labsPanel.includes('return this.snapshot?.workflowsEnabled;'));
 assert.ok(labsPanel.includes('this.snapshot.workflowsEnabled.value === undefined'));
 assert.ok(labsPanel.includes("'持久化工作流（Workflows）'"));
 assert.ok(labsPanel.includes("'workflowsEnabled'"));

 const prPanel = await readFile(new URL('../entry/src/main/ets/components/PullRequestsPanel.ets', import.meta.url), 'utf8');
 assert.ok(prPanel.includes('onOpenWorkflowRun: (localId: string, environmentId: string, runId: string) => void'));
 assert.ok(prPanel.includes('@State aboutWorkflowRuns: WorkflowRunNode[] = [];'));
 assert.ok(prPanel.includes('private aboutWorkflowGen: number = 0;'));
 assert.ok(prPanel.includes('connection.workflowsEnabled !== true'));
 assert.ok(prPanel.includes('workflowRunsAboutPayload(subject, prRef)'));
 assert.ok(prPanel.includes('parseWorkflowRunsAbout(raw)'));
 assert.ok(prPanel.includes('allWorkflowRunNodes(groups)'));
 assert.ok(prPanel.includes("GroupCard({ title: '关联工作流运行' })"));
 assert.ok(prPanel.includes('WorkflowChip({ name: node.run.workflow })'));
 assert.ok(prPanel.includes('workflowRunState(node)'));
 assert.ok(prPanel.includes('this.onOpenWorkflowRun(targetLocal, this.aboutWorkflowEnvironmentId(), node.run.runId)'));

 assert.ok(source.includes("import { WorkflowsPanel, WorkflowEnvironmentSnapshotEntry } from '../components/WorkflowsPanel';"));
 assert.ok(source.includes("import { WorkflowRunPanel } from '../components/WorkflowRunPanel';"));
 assert.ok(source.includes("if (this.keepHomePullsMounted()) {"));
 assert.ok(source.includes("if (this.keepChatPullRequestsMounted()) {"));
 assert.ok(source.includes("} else if (this.page === 'workflows') {"));
 assert.ok(source.includes("} else if (this.page === 'workflow-run' && this.workflowReturnPage !== 'pull-requests' && this.workflowReturnPage !== 'issues') {"));
 assert.ok(source.includes('canRead: this.workflowRunCanRead(),'));
 assert.ok(source.includes('workflowsEnabled: this.workflowRunWorkflowsEnabled(),'));
 assert.ok(source.includes('canOperate: this.workflowRunCanOperate(),'));
 assert.ok(source.includes('onConsumeOpenTarget: (token: number) => { this.consumePullRequestOpenTarget(token); },'));
 assert.ok(source.includes('refreshTick: this.workflowRevision,'));
 assert.ok(source.includes('workflowsBadgeCount: this.workflowsNeedsYouCount(),'));
 assert.ok(source.includes("this.openWorkflowRunFromPullRequest(localId, environmentId, runId, 'home-pulls');"));
 assert.ok(source.includes("this.openWorkflowRunFromPullRequest(localId || this.pullRequestsLocalId || this.selectedLocalId, environmentId, runId, 'pull-requests');"));
 assert.ok(source.includes('this.stopAllWorkflowSubscriptions();'));
});

test('workflow navigation back-stack pops child runs, returns to source page, and exits workflows tab to sessions', () => {
 const method = source.slice(source.indexOf('  onBackPress()'), source.indexOf('  private projectOptions()'));
 const compiled = ts.transpileModule('return class { ' + method + ' }', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
 const Page = new Function(compiled)();
 const page = new Page();
 Object.assign(page, {
  panelOpen: false,
  page: 'workflow-run',
  workflowReturnPage: 'home-pulls',
  workflowRunId: 'run-child',
  workflowRunHistory: ['run-root'],
  keyboard: { reset() {} }
 });
 assert.equal(page.onBackPress(), true);
 assert.equal(page.page, 'workflow-run');
 assert.equal(page.workflowRunId, 'run-root');
 assert.deepEqual(page.workflowRunHistory, []);
 assert.equal(page.onBackPress(), true);
 assert.equal(page.page, 'home-pulls');
 assert.equal(page.workflowRunId, '');

 page.page = 'workflows';
 assert.equal(page.onBackPress(), true);
 assert.equal(page.page, 'sessions');
});

test('workflow lifecycle subscribes on workflow pages, unsubscribes on leave/background, and routes cross-env thread/PR/URL subjects', async () => {
 const workflowsSource = (await readFile(new URL('../entry/src/main/ets/protocol/Workflows.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
 const workflowsMod = await import(data(compile(workflowsSource)));
 const issuesSource = (await readFile(new URL('../entry/src/main/ets/protocol/Issues.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
 const issuesMod = await import(data(compile(issuesSource)));
 const linkedThreadSource = (await readFile(new URL('../entry/src/main/ets/protocol/LinkedThread.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
 const linkedMod = await import(data(compile(linkedThreadSource)));
 const wireMod = await import(wireUrl);

 const wfMethods = source.slice(
  source.indexOf('  private optionalRegistry()'),
  source.indexOf('  private hasEnabledEnvironment()')
 );
 const tabMethods = source.slice(
  source.indexOf('  private isRootTab()'),
  source.indexOf('  private toggleHomeSearch()')
 );
 const compiled = ts.transpileModule(
  'return class { ' + wfMethods + '\n' + tabMethods + ' }',
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
 ).outputText;
 const Page = new Function(
  'applyWorkflowRunsUpdate',
  'isWorkflowAccessDeniedOrDisabledError',
  'isWorkflowDisabledError',
  'workflowNeedsYouCount',
  'parseWorkflowCounts',
  'parseWorkflowRunsUpdate',
  'workflowReferenceIssue',
  'workflowReferencePullRequest',
  'workflowReferenceThreadId',
  'workflowSafeWebUrl',
  'isIssueAuthorizationError',
  'isIssueUnavailableError',
  'issueSafeWebUrl',
  'issueSessionIdentityKey',
  'issueSessionPrincipalKey',
  'workspacePrefs',
  'setHomeReviewSubTab',
  'resolveLinkedThreadOpen',
  'optionalRecord',
  compiled
 )(
  workflowsMod.applyWorkflowRunsUpdate,
  workflowsMod.isWorkflowAccessDeniedOrDisabledError,
  workflowsMod.isWorkflowDisabledError,
  workflowsMod.workflowNeedsYouCount,
  workflowsMod.parseWorkflowCounts,
  workflowsMod.parseWorkflowRunsUpdate,
  workflowsMod.workflowReferenceIssue,
  workflowsMod.workflowReferencePullRequest,
  workflowsMod.workflowReferenceThreadId,
  workflowsMod.workflowSafeWebUrl,
  issuesMod.isIssueAuthorizationError,
  issuesMod.isIssueUnavailableError,
  issuesMod.issueSafeWebUrl,
  issuesMod.issueSessionIdentityKey,
  issuesMod.issueSessionPrincipalKey,
  { homeReviewSubTab: 'pulls' },
  async () => {},
  linkedMod.resolveLinkedThreadOpen,
  wireMod.optionalRecord
 );

 let subCount = 0;
 let unsubCount = 0;
 let countCalls = 0;
 let frameCb;
 const clientA = {
  ready: true,
  workflowsEnabled: true,
  environmentLabel: 'Mac A',
  sessionAccess: { sessionId: 'sess-a' },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  canScope: () => true,
  linkedEnvironmentsEnabled: () => true,
  peerLinkNamesSnapshot: () => [{ environmentId: 'env-remote', label: 'Linux Remote' }],
  peerLinkLabel: (id) => (id === 'env-remote' ? 'Linux Remote' : ''),
  refreshPeerLinkNamesLacking: async () => [{ environmentId: 'env-remote', label: 'Linux Remote' }],
  workflowCounts: async () => { countCalls++; return { needsYou: 3, active: 4, total: 5 }; },
  subscribeWorkflows: (onFrame) => {
   subCount++;
   frameCb = onFrame;
   return () => { unsubCount++; };
  }
 };
 const clientB = {
  ready: true,
  workflowsEnabled: false,
  environmentLabel: 'Mac B',
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-b',
  canScope: () => true,
  linkedEnvironmentsEnabled: () => false,
  peerLinkNamesSnapshot: () => [],
  peerLinkLabel: () => '',
  workflowCounts: async () => { throw new Error('disabled env must not fetch workflowCounts'); },
  subscribeWorkflows: () => { throw new Error('disabled env must not subscribe'); }
 };
 const registry = {
  clients: new Map([['loc-a', clientA], ['loc-b', clientB]]),
  select: async (id) => { page.selectedLocalId = id; }
 };
 const openedExternal = [];
 const watchedThreads = [];
 const page = Object.assign(new Page(), {
  alive: true,
  appForeground: true,
  page: 'sessions',
  busy: false,
  selectedLocalId: 'loc-a',
  status: '',
  panelOpen: false,
  panel: '',
  settingsSection: '',
  homeTabDetailOpen: false,
  prOpenTarget: undefined,
  prOpenNonce: 0,
  workflowEntries: [],
  workflowRevision: 0,
  workflowBadgeCount: 0,
  workflowRunLocalId: '',
  workflowRunEnvironmentId: '',
  workflowRunId: '',
  workflowThreadReturnTarget: undefined,
  workflowReturnPage: 'workflows',
  workflowRunHistory: [],
  workflowNavEpoch: 0,
  preservePageDuringEnvSelectDepth: 0,
  workflowPeerLinkNamesLoadedGen: new Map(),
  linkedThreadReturnPage: 'chat',
  workflowSnapshots: new Map(),
  workflowSnapshotEpoch: new Map(),
  workflowCountUpdatedSeq: new Map(),
  workflowCountSeq: 0,
  workflowErrors: new Map(),
  pullRequestsLocalId: '',
  pullRequestsProjectId: '',
  pullRequestsProjectLabel: '',
  workflowLoading: new Set(),
  workflowUnsubs: new Map(),
  workflowSubKeys: new Map(),
  workflowFailedSubKeys: new Map(),
  workflowCountsCache: new Map(),
  workflowCountsFetchedKeys: new Map(),
  workflowCountsLastAt: new Map(),
  workflowCountsInFlight: new Set(),
  lastWorkflowMetaSignature: '',
  lastWorkflowAccessSignature: '',
  issueRevision: 0,
  lastIssueSessionSig: '',
  lastIssueSessionRefs: new Map(),
  environmentEntries: [
   { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false },
   { localId: 'loc-b', environmentId: 'env-b', label: 'Mac B', enabled: true, deleting: false }
  ],
  scopedThreads: [],
  registry: () => registry,
  bindEnvironment: () => {},
  refreshSessions: async () => {},
  openExternalUrl: async (url) => { openedExternal.push(url); },
  watch: async (id, _preserveScroll, isStillValid, onBeforeCommit) => {
   if (isStillValid && !isStillValid()) return false;
   if (onBeforeCommit) onBeforeCommit();
   page.page = 'chat';
   watchedThreads.push(id);
   return true;
  }
 });

 // 1. On home 'sessions' tab: fetches workflowCounts once (throttled), never starts live stream
 page.syncWorkflowsLifecycle();
 await new Promise(setImmediate);
 assert.equal(subCount, 0);
 assert.equal(countCalls, 1);
 assert.equal(page.workflowsNeedsYouCount(), 3);
 page.syncWorkflowsLifecycle();
 assert.equal(countCalls, 1, 'throttled counts should not re-fetch immediately');

 // 2. Enter 'workflows' tab: subscribes only to enabled env A, merges snapshot + delta and updates badge
 page.page = 'workflows';
 page.syncWorkflowsLifecycle();
 assert.equal(subCount, 1);
 assert.equal(page.workflowEntries.length, 2);
 assert.equal(page.workflowEntries[0].loading, true);
 assert.equal(page.workflowEntries[1].workflowsEnabled, false);
 frameCb({
  workflows: [{ name: 'release', version: 1, triggers: ['manual'], asks: [] }],
  runs: [{ runId: 'r1', workflow: 'release', version: 1, title: 'Release v1', status: 'waiting', detail: null, result: null, pauses: 0, retired: false, resumesAt: null, parentRunId: null, parentStep: null, startedAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:01:00Z', endedAt: null }],
  questions: [{ runId: 'r1', name: 'approve', request: { title: 'Ship?' }, askedAt: '2026-01-01T00:01:00Z', thread: null }]
 });
 assert.equal(page.workflowEntries[0].loading, false);
 assert.equal(page.workflowEntries[0].snapshot.runs.length, 1);
 assert.equal(page.workflowsNeedsYouCount(), 1);

 // 3. Enter 'workflow-run' keeps subscription alive; leaving to 'chat' or background unsubscribes
 page.openWorkflowRun('loc-a', 'env-a', 'r1', 'workflows');
 page.syncWorkflowsLifecycle();
 assert.equal(page.page, 'workflow-run');
 assert.equal(subCount, 1);
 assert.equal(unsubCount, 0);
 assert.equal(page.workflowSessionId(clientA), 'sess-a');

 page.appForeground = false;
 page.syncWorkflowsLifecycle();
 assert.equal(unsubCount, 1);
 page.appForeground = true;
 page.syncWorkflowsLifecycle();
 assert.equal(subCount, 2);
 page.page = 'chat';
 page.syncWorkflowsLifecycle();
 assert.equal(unsubCount, 2);

 // 4. Disabling workflowsEnabled clears cached counts and drops badge to 0
 clientA.workflowsEnabled = false;
 page.page = 'sessions';
 page.syncWorkflowsLifecycle();
 assert.equal(page.workflowsNeedsYouCount(), 0);
 clientA.workflowsEnabled = true;

 // 5. Cross-env thread resolution & open (direct / linked / unavailable)
 assert.equal(page.resolveWorkflowThreadOpenMode('loc-a', 'env-a', 't-local', ''), 'direct');
 assert.equal(page.resolveWorkflowThreadOpenMode('loc-a', 'env-a', 't-b', 'env-b'), 'direct');
 assert.equal(page.resolveWorkflowThreadOpenMode('loc-a', 'env-a', 't-remote', 'env-remote'), 'linked');
 assert.equal(page.resolveWorkflowThreadOpenMode('loc-a', 'env-a', 't-unknown', 'env-unknown'), 'unavailable');

 await page.openWorkflowThread('loc-a', 'env-a', 't-b', 'env-b');
 assert.equal(page.selectedLocalId, 'loc-b');
 assert.deepEqual(watchedThreads, ['t-b']);

 page.page = 'workflow-run';
 await page.openWorkflowThread('loc-a', 'env-a', 't-remote', 'env-remote');
 assert.equal(page.panel, 'linked-thread');
 assert.equal(page.panelOpen, true);
 assert.equal(page.linkedThreadTarget.environmentId, 'env-remote');
 assert.equal(page.linkedThreadTarget.label, 'Linux Remote');

 // 6. Subject routing: PR -> home-pulls openTarget (fallback to safe URL when offline), issue -> safe external URL, unsafe URL rejected
 page.openWorkflowSubject('loc-a', 'env-a', {
  kind: 'pullRequest',
  key: 'pr:42',
  address: { projectId: 'p1', repository: 'org/repo', number: 42 },
  title: 'Add workflows',
  url: 'https://github.com/org/repo/pull/42'
 });
 assert.equal(page.page, 'home-pulls');
 assert.equal(page.prOpenTarget.number, 42);
 assert.equal(page.prOpenTarget.repository, 'org/repo');

 clientA.ready = false;
 page.openWorkflowSubject('loc-a', 'env-a', {
  kind: 'pullRequest',
  key: 'pr:43',
  address: { projectId: 'p1', repository: 'org/repo', number: 43 },
  title: 'Offline PR',
  url: 'https://github.com/org/repo/pull/43'
 });
 assert.deepEqual(openedExternal, ['https://github.com/org/repo/pull/43']);

 page.openWorkflowSubject('loc-a', 'env-a', {
  kind: 'issue',
  key: 'ENG-9',
  address: null,
  title: 'Unsafe',
  url: 'javascript:alert(1)'
 });
 assert.deepEqual(openedExternal, ['https://github.com/org/repo/pull/43']);

 // 7. onOpenLabs navigates straight to Settings -> Labs
 page.openWorkflowLabs();
 assert.equal(page.page, 'settings');
 assert.equal(page.settingsSection, 'labs');
});

async function buildWorkflowIntegrationClass(prefsOverride = { homeReviewSubTab: 'pulls' }, setSubTabFn = async (subTab) => { prefsOverride.homeReviewSubTab = subTab; }) {
 const workflowsSource = (await readFile(new URL('../entry/src/main/ets/protocol/Workflows.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
 const workflowsMod = await import(data(compile(workflowsSource)));
 const issuesSource = (await readFile(new URL('../entry/src/main/ets/protocol/Issues.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
 const issuesMod = await import(data(compile(issuesSource)));
 const linkedThreadSource = (await readFile(new URL('../entry/src/main/ets/protocol/LinkedThread.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
 const linkedMod = await import(data(compile(linkedThreadSource)));
 const wireMod = await import(wireUrl);

 const wfMethods = source.slice(
  source.indexOf('  private optionalRegistry()'),
  source.indexOf('  private hasEnabledEnvironment()')
 );
 const tabMethods = source.slice(
  source.indexOf('  private isRootTab()'),
  source.indexOf('  private toggleHomeSearch()')
 );
 const backMethod = source.slice(
  source.indexOf('  onBackPress()'),
  source.indexOf('  private async refreshPeerPermission()')
 );
 const leaveMethods = source.slice(
  source.indexOf('  private returnToWorkflowFromChat()'),
  source.indexOf('  private async openSideThread(')
 );
 const openScopedMethod = source.slice(
  source.indexOf('  private async openScopedThread('),
  source.indexOf('  private environmentOptions()')
 );
 const compiled = ts.transpileModule(
  'return class { ' + wfMethods + '\n' + tabMethods + '\n' + backMethod + '\n' + leaveMethods + '\n' + openScopedMethod + ' }',
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
 ).outputText;
 const Page = new Function(
  'applyWorkflowRunsUpdate',
  'isWorkflowAccessDeniedOrDisabledError',
  'isWorkflowDisabledError',
  'workflowNeedsYouCount',
  'parseWorkflowCounts',
  'parseWorkflowRunsUpdate',
  'workflowReferenceIssue',
  'workflowReferencePullRequest',
  'workflowReferenceThreadId',
  'workflowSafeWebUrl',
  'isIssueAuthorizationError',
  'isIssueUnavailableError',
  'isGitHostIssueTracker',
  'issueSafeWebUrl',
  'issueSessionIdentityKey',
  'issueSessionPrincipalKey',
  'workspacePrefs',
  'setHomeReviewSubTab',
  'resolveLinkedThreadOpen',
  'optionalRecord',
  compiled
 )(
  workflowsMod.applyWorkflowRunsUpdate,
  workflowsMod.isWorkflowAccessDeniedOrDisabledError,
  workflowsMod.isWorkflowDisabledError,
  workflowsMod.workflowNeedsYouCount,
  workflowsMod.parseWorkflowCounts,
  workflowsMod.parseWorkflowRunsUpdate,
  workflowsMod.workflowReferenceIssue,
  workflowsMod.workflowReferencePullRequest,
  workflowsMod.workflowReferenceThreadId,
  workflowsMod.workflowSafeWebUrl,
  issuesMod.isIssueAuthorizationError,
  issuesMod.isIssueUnavailableError,
  issuesMod.isGitHostIssueTracker,
  issuesMod.issueSafeWebUrl,
  issuesMod.issueSessionIdentityKey,
  issuesMod.issueSessionPrincipalKey,
  prefsOverride,
  setSubTabFn,
  linkedMod.resolveLinkedThreadOpen,
  wireMod.optionalRecord
 );
 return { Page, workflowsMod, issuesMod, wireMod };
}

function makeWorkflowPage(Page, registry, overrides = {}) {
 return Object.assign(new Page(), {
  alive: true,
  appForeground: true,
  page: 'sessions',
  busy: false,
  draftMode: false,
  threadId: '',
  selectedLocalId: 'loc-a',
  status: '',
  panelOpen: false,
  panel: '',
  settingsSection: '',
  homeTabDetailOpen: false,
  prOpenTarget: undefined,
  prOpenNonce: 0,
  issueOpenTarget: undefined,
  issueRevision: 0,
  lastIssueSessionSig: '',
  lastIssueSessionRefs: new Map(),
  issueOpenNonce: 0,
  issueNavEpoch: 0,
  issueThreadReturnTarget: undefined,
  issuesLocalId: '',
  issuesProjectId: '',
  issuesProjectLabel: '',
  workflowEntries: [],
  workflowRevision: 0,
  workflowBadgeCount: 0,
  workflowRunLocalId: '',
  workflowRunEnvironmentId: '',
  workflowRunId: '',
  workflowThreadReturnTarget: undefined,
  workflowReturnPage: 'workflows',
  workflowRunHistory: [],
  workflowNavEpoch: 0,
  preservePageDuringEnvSelectDepth: 0,
  workflowPeerLinkNamesLoadedGen: new Map(),
  linkedThreadReturnPage: 'chat',
  linkedThreadTarget: undefined,
  sideThreadReturnStack: [],
  pendingScrollRestore: undefined,
  workflowSnapshots: new Map(),
  workflowSnapshotEpoch: new Map(),
  workflowCountUpdatedSeq: new Map(),
  workflowCountSeq: 0,
  workflowErrors: new Map(),
  pullRequestsLocalId: '',
  pullRequestsProjectId: '',
  pullRequestsProjectLabel: '',
  workflowLoading: new Set(),
  workflowUnsubs: new Map(),
  workflowSubKeys: new Map(),
  workflowFailedSubKeys: new Map(),
  workflowCountsCache: new Map(),
  workflowCountsFetchedKeys: new Map(),
  workflowCountsLastAt: new Map(),
  workflowCountsInFlight: new Set(),
  lastWorkflowMetaSignature: '',
  lastWorkflowAccessSignature: '',
  environmentEntries: [],
  scopedThreads: [],
  keyboard: { reset() {} },
  registry: () => registry,
  bindEnvironment: () => {},
  refreshSessions: async () => {},
  openExternalUrl: async () => {},
  watch: async function(_id, _preserveScroll, isStillValid, onBeforeCommit) {
   if (isStillValid && !isStillValid()) return false;
   if (onBeforeCommit) onBeforeCommit();
   this.page = 'chat';
   return true;
  },
  returnToParentThread: async () => false,
  ...overrides
 });
}

test('Batch 7A Round 1 #4 & #2: undefined canScope fails closed across LabsSettingsPanel, workflow lifecycle, counts, and WorkflowRunPanel access', async () => {
 // 1. LabsSettingsPanel fail-closes when settings:write is undefined or false
 const labsSource = await readFile(new URL('../entry/src/main/ets/components/LabsSettingsPanel.ets', import.meta.url), 'utf8');
 const labsMethods = labsSource.slice(
  labsSource.indexOf('  private machines()'),
  labsSource.indexOf('  @Builder\n  setting(')
 );
 const LabsPage = new Function(
  'readLabsSettings',
  'writeLabsSetting',
  'writeAgentFeedbackMode',
  ts.transpileModule('return class { ' + labsMethods + ' }', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
 )(async () => ({}), async () => ({}), async () => ({}));
 let writeScope = undefined;
 const labsConn = { ready: true, canScope: (s) => (s === 'settings:write' ? writeScope : true) };
 const labs = Object.assign(new LabsPage(), {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'A', enabled: true, deleting: false, pendingBase: false }],
  selectedLocalId: 'loc-a',
  busy: false,
  needsRefresh: false,
  snapshot: {
   environmentId: 'env-a',
   managedBy: '',
   linkedEnvironmentsEnabled: { value: false, locked: false },
   fastWorktreeCheckout: { value: false, locked: false },
   workflowsEnabled: { value: true, locked: false },
   agentFeedback: { value: 'off', locked: false }
  },
  connectionFor: () => labsConn
 });
 assert.equal(labs.canEdit('workflowsEnabled'), false);
 assert.equal(labs.canEditFeedback(), false);
 assert.match(labs.writeAccessMessage(), /正在确认/);
 writeScope = false;
 assert.equal(labs.canEdit('workflowsEnabled'), false);
 assert.equal(labs.canEditFeedback(), false);
 assert.match(labs.writeAccessMessage(), /仅可查看/);
 writeScope = true;
 assert.equal(labs.canEdit('workflowsEnabled'), true);
 assert.equal(labs.canEditFeedback(), true);
 assert.equal(labs.writeAccessMessage(), '');

 // 2. Index workflow subscriptions, counts, and WorkflowRunPanel access fail-close when canScope is undefined
 const { Page } = await buildWorkflowIntegrationClass();
 let readScope = undefined;
 let operateScope = undefined;
 let subCount = 0;
 let unsubCount = 0;
 let countCalls = 0;
 const clientA = {
  ready: true,
  workflowsEnabled: true,
  environmentLabel: 'Mac A',
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  canScope: (scope) => (scope === 'orchestration:read' ? readScope : scope === 'orchestration:operate' ? operateScope : undefined),
  linkedEnvironmentsEnabled: () => false,
  peerLinkNamesSnapshot: () => [],
  peerLinkLabel: () => '',
  workflowCounts: async () => { countCalls += 1; return { needsYou: 2, active: 2, total: 2 }; },
  subscribeWorkflows: () => { subCount += 1; return () => { unsubCount += 1; }; }
 };
 const registry = { clients: new Map([['loc-a', clientA]]), select: async () => {} };
 const page = makeWorkflowPage(Page, registry, {
  environmentEntries: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  workflowRunLocalId: 'loc-a',
  workflowRunEnvironmentId: 'env-a',
  workflowRunId: 'run-1'
 });

 // On sessions with undefined scope -> no workflowCounts call, read/operate both false
 page.syncWorkflowsLifecycle();
 await new Promise(setImmediate);
 assert.equal(countCalls, 0);
 assert.equal(subCount, 0);
 assert.equal(page.workflowRunCanRead(), false);
 assert.equal(page.workflowRunCanOperate(), false);

 // On workflows with undefined scope -> no subscription started
 page.page = 'workflows';
 page.syncWorkflowsLifecycle();
 assert.equal(subCount, 0);

 // Simulate refreshSessionAccess() resolving read=true, operate=undefined -> starts sub and bumps workflowRevision
 const revBeforeGrant = page.workflowRevision;
 readScope = true;
 page.syncWorkflowsLifecycle();
 assert.equal(subCount, 1);
 assert.equal(page.workflowRunCanRead(), true);
 assert.equal(page.workflowRunCanOperate(), false);
 assert.ok(page.workflowRevision > revBeforeGrant);

 // Simulate permission downgrade on workflow-run -> unsubscribes, clears snapshot, bumps workflowRevision
 page.page = 'workflow-run';
 page.workflowSnapshots.set('loc-a', { workflows: [], runs: [], questions: [] });
 const revBeforeDowngrade = page.workflowRevision;
 readScope = false;
 page.syncWorkflowsLifecycle();
 assert.equal(unsubCount, 1);
 assert.equal(page.workflowSnapshots.has('loc-a'), false);
 assert.equal(page.workflowRunCanRead(), false);
 assert.ok(page.workflowRevision > revBeforeDowngrade);

 // Re-grant on sessions -> counts fetch automatically kicks in
 readScope = true;
 operateScope = true;
 page.page = 'sessions';
 page.syncWorkflowsLifecycle();
 await new Promise(setImmediate);
 assert.equal(countCalls, 1);
 assert.equal(page.workflowsNeedsYouCount(), 2);
 assert.equal(page.workflowRunCanOperate(), true);

 // Turning off workflowsEnabled while on home-pulls bumps workflowRevision so mounted PullRequestsPanel clears aboutWorkflowRuns
 page.page = 'home-pulls';
 const revBeforeDisable = page.workflowRevision;
 clientA.workflowsEnabled = false;
 page.syncWorkflowsLifecycle();
 assert.equal(page.workflowRunWorkflowsEnabled(), false);
 assert.equal(page.workflowsNeedsYouCount(), 0);
 assert.ok(page.workflowRevision > revBeforeDisable);
});

test('Batch 7A Round 1 #7: entering workflow-run from PR detail keeps PullRequestsPanel mounted and consumes one-shot prOpenTarget', async () => {
 const { Page } = await buildWorkflowIntegrationClass();
 const clientA = {
  ready: true,
  workflowsEnabled: true,
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  canScope: () => true,
  linkedEnvironmentsEnabled: () => false,
  peerLinkNamesSnapshot: () => [],
  peerLinkLabel: () => ''
 };
 const registry = { clients: new Map([['loc-a', clientA]]), select: async () => {} };
 const page = makeWorkflowPage(Page, registry, {
  environmentEntries: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }]
 });

 // 1. PR subject from workflow sets prOpenTarget with environmentId + nonce; consumePullRequestOpenTarget clears matching token only
 page.openWorkflowSubject('loc-a', 'env-a', {
  kind: 'pullRequest',
  key: 'pr:42',
  address: { projectId: 'p1', repository: 'org/repo', number: 42 },
  title: 'PR A',
  url: 'https://github.com/org/repo/pull/42'
 });
 assert.equal(page.page, 'home-pulls');
 assert.equal(page.prOpenTarget.environmentId, 'env-a');
 const nonceA = page.prOpenTarget.nonce;
 page.consumePullRequestOpenTarget(nonceA + 999);
 assert.ok(page.prOpenTarget);
 page.consumePullRequestOpenTarget(nonceA);
 assert.equal(page.prOpenTarget, undefined);

 // 2. From home-pulls PR detail -> workflow-run keeps home-pulls overlay active and preserves homeTabDetailOpen
 page.homeTabDetailOpen = true;
 page.openWorkflowRunFromPullRequest('loc-a', 'env-a', 'run-1', 'home-pulls');
 assert.equal(page.page, 'workflow-run');
 assert.equal(page.workflowReturnPage, 'home-pulls');
 assert.equal(page.isHomePullsWithWorkflowOverlay(), true);
 assert.equal(page.homeTabDetailOpen, true);
 assert.equal(page.showHomeBottomBar(), false);
 assert.equal(page.onBackPress(), true);
 assert.equal(page.page, 'home-pulls');
 assert.equal(page.homeTabDetailOpen, true);
 assert.equal(page.prOpenTarget, undefined);

 // 3. From chat pull-requests -> workflow-run keeps isChatSubpage() true so PullRequestsPanel stays mounted
 page.page = 'pull-requests';
 page.openWorkflowRunFromPullRequest('loc-a', 'env-a', 'run-2', 'pull-requests');
 assert.equal(page.page, 'workflow-run');
 assert.equal(page.workflowReturnPage, 'pull-requests');
 assert.equal(page.isChatSubpage(), true);
 assert.equal(page.isHomePullsWithWorkflowOverlay(), false);
 page.leaveWorkflowRun();
 assert.equal(page.page, 'pull-requests');

 // 4. Source keeps both home-pulls and pull-requests PullRequestsPanel mounted inside Stack with Visibility.None while overlaying workflowRunView
 assert.ok(source.includes(".visibility(this.page === 'home-pulls' ? Visibility.Visible : Visibility.None)"));
 assert.ok(source.includes(".visibility(this.page === 'pull-requests' ? Visibility.Visible : Visibility.None)"));
 assert.ok(source.includes('this.workflowRunView()'));
});

test('Batch 7A Round 1 #8: paired offline environment resolves direct and empty peerLinks.names after refresh refuses LinkedThreadPanel', async () => {
 const { Page } = await buildWorkflowIntegrationClass();
 let peerLinksA = [];
 let refreshCallsA = 0;
 let reconnectedLocal = '';
 const clientA = {
  ready: true,
  workflowsEnabled: true,
  environmentLabel: 'Mac A',
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  canScope: () => true,
  linkedEnvironmentsEnabled: () => true,
  peerLinkNamesSnapshot: () => peerLinksA.slice(),
  peerLinkLabel: (id) => (peerLinksA.find((item) => item.environmentId === id)?.label || ''),
  refreshPeerLinkNamesLacking: async () => {
   refreshCallsA += 1;
   return peerLinksA.slice();
  }
 };
 const clientBOffline = {
  ready: false,
  connectionPending: false,
  workflowsEnabled: false,
  environmentLabel: 'Mac B',
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-b',
  canScope: () => undefined,
  linkedEnvironmentsEnabled: () => false,
  peerLinkNamesSnapshot: () => [],
  peerLinkLabel: () => ''
 };
 const registry = {
  clients: new Map([['loc-a', clientA], ['loc-b', clientBOffline]]),
  select: async (id) => { page.selectedLocalId = id; },
  reconnect: async (id) => { reconnectedLocal = id; }
 };
 const page = makeWorkflowPage(Page, registry, {
  page: 'workflow-run',
  workflowRunLocalId: 'loc-a',
  workflowRunEnvironmentId: 'env-a',
  workflowRunId: 'run-1',
  environmentEntries: [
   { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false },
   { localId: 'loc-b', environmentId: 'env-b', label: 'Mac B', enabled: true, deleting: false }
  ]
 });

 // 1. Paired offline B with no confirmed link from A resolves 'direct' (aligned with upstream linkedThread.ts)
 assert.equal(page.resolveWorkflowThreadOpenMode('loc-a', 'env-a', 't-b', 'env-b'), 'direct');

 // Opening paired offline B switches directly to loc-b chat and triggers reconnect instead of opening LinkedThreadPanel
 await page.openWorkflowThread('loc-a', 'env-a', 't-b', 'env-b');
 assert.equal(page.page, 'chat');
 assert.equal(page.selectedLocalId, 'loc-b');
 assert.equal(page.threadId, 't-b');
 assert.equal(reconnectedLocal, 'loc-b');
 assert.equal(page.panelOpen, false);
 assert.equal(page.linkedThreadTarget, undefined);

 // 2. Unpaired remote C with empty peerLinkNamesSnapshot: probeable once before load, then refused when refresh returns []
 page.page = 'workflow-run';
 page.selectedLocalId = 'loc-a';
 page.workflowPeerLinkNamesLoadedGen.clear();
 assert.equal(page.resolveWorkflowThreadOpenMode('loc-a', 'env-a', 't-c', 'env-c'), 'linked');
 const callsBeforeProbe = refreshCallsA;
 await page.openWorkflowThread('loc-a', 'env-a', 't-c', 'env-c');
 assert.equal(refreshCallsA, callsBeforeProbe + 1);
 assert.equal(page.panelOpen, false);
 assert.equal(page.linkedThreadTarget, undefined);
 assert.equal(page.status, '当前环境未链接目标环境');
 // After loaded empty table, resolveWorkflowThreadOpenMode now reports 'unavailable'
 assert.equal(page.resolveWorkflowThreadOpenMode('loc-a', 'env-a', 't-c', 'env-c'), 'unavailable');

 // 3. Paired offline B when A DOES hold a confirmed peer link to B resolves 'linked'
 peerLinksA = [{ environmentId: 'env-b', label: 'Mac B Link' }];
 assert.equal(page.resolveWorkflowThreadOpenMode('loc-a', 'env-a', 't-b', 'env-b'), 'linked');
});

test('Batch 7A Round 1 #9: late peerLinks.names response does not hijack navigation and direct workflow chat returns to source workflow run', async () => {
 const { Page } = await buildWorkflowIntegrationClass();
 let genA = 1;
 let peerLinksA = [];
 let resolvePeerNames;
 const watched = [];
 const clientA = {
  ready: true,
  workflowsEnabled: true,
  environmentLabel: 'Mac A',
  generationValue: () => genA,
  currentEnvironmentId: () => 'env-a',
  canScope: () => true,
  linkedEnvironmentsEnabled: () => true,
  peerLinkNamesSnapshot: () => peerLinksA.slice(),
  peerLinkLabel: (id) => (peerLinksA.find((item) => item.environmentId === id)?.label || ''),
  refreshPeerLinkNamesLacking: () => new Promise((resolve) => { resolvePeerNames = resolve; })
 };
 const registry = {
  clients: new Map([['loc-a', clientA]]),
  select: async (id) => { page.selectedLocalId = id; }
 };
 const page = makeWorkflowPage(Page, registry, {
  page: 'workflow-run',
  workflowRunLocalId: 'loc-a',
  workflowRunEnvironmentId: 'env-a',
  workflowRunId: 'run-child',
  workflowRunHistory: ['run-root'],
  workflowReturnPage: 'home-pulls',
  environmentEntries: [
   { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }
  ],
  watch: async (tid, _preserveScroll, isStillValid, onBeforeCommit) => {
   if (isStillValid && !isStillValid()) return false;
   if (onBeforeCommit) onBeforeCommit();
   page.page = 'chat';
   watched.push(tid);
   return true;
  }
 });

 // 1. User backs out to 'sessions' while refreshPeerLinkNamesLacking is in-flight -> late response must not pop LinkedThreadPanel
 const pendingRemote = page.openWorkflowThread('loc-a', 'env-a', 't-remote', 'env-remote');
 await new Promise(setImmediate);
 assert.equal(page.onBackPress(), true); // pops run-child -> run-root
 assert.equal(page.onBackPress(), true); // leaves workflow-run -> home-pulls
 assert.equal(page.onBackPress(), true); // leaves home-pulls -> sessions
 assert.equal(page.page, 'sessions');
 peerLinksA = [{ environmentId: 'env-remote', label: 'Remote VPS' }];
 resolvePeerNames(peerLinksA.slice());
 await pendingRemote;
 assert.equal(page.page, 'sessions');
 assert.equal(page.panelOpen, false);
 assert.equal(page.linkedThreadTarget, undefined);

 // 2. Switching to a nested run or bumping client generation also aborts stale async open
 page.page = 'workflow-run';
 page.workflowRunId = 'run-1';
 page.workflowRunHistory = [];
 peerLinksA = [];
 page.workflowPeerLinkNamesLoadedGen.clear();
 const pendingNested = page.openWorkflowThread('loc-a', 'env-a', 't-remote', 'env-remote');
 await new Promise(setImmediate);
 page.openNestedWorkflowRun('run-2');
 peerLinksA = [{ environmentId: 'env-remote', label: 'Remote VPS' }];
 resolvePeerNames(peerLinksA.slice());
 await pendingNested;
 assert.equal(page.page, 'workflow-run');
 assert.equal(page.workflowRunId, 'run-2');
 assert.equal(page.panelOpen, false);

 // 3. Direct chat open from WorkflowRunPanel records workflowThreadReturnTarget and returns to exact workflow-run on both onBackPress and TopBar back
 page.page = 'workflow-run';
 page.workflowRunLocalId = 'loc-a';
 page.workflowRunEnvironmentId = 'env-a';
 page.workflowRunId = 'run-child';
 page.workflowRunHistory = ['run-root'];
 page.workflowReturnPage = 'home-pulls';
 await page.openWorkflowThread('loc-a', 'env-a', 't-local', '');
 assert.equal(page.page, 'chat');
 assert.deepEqual(watched, ['t-local']);
 assert.deepEqual(page.workflowThreadReturnTarget, {
  localId: 'loc-a',
  environmentId: 'env-a',
  runId: 'run-child',
  history: ['run-root'],
  returnPage: 'home-pulls'
 });
 // Hardware back returns to original workflow-run and clears return target
 assert.equal(page.onBackPress(), true);
 assert.equal(page.page, 'workflow-run');
 assert.equal(page.workflowRunId, 'run-child');
 assert.deepEqual(page.workflowRunHistory, ['run-root']);
 assert.equal(page.workflowReturnPage, 'home-pulls');
 assert.equal(page.workflowThreadReturnTarget, undefined);

 // TopBar leaveChatOrReturnParent also returns to original workflow-run
 await page.openWorkflowThread('loc-a', 'env-a', 't-local', '');
 assert.equal(page.page, 'chat');
 assert.ok(page.workflowThreadReturnTarget);
 await page.leaveChatOrReturnParent();
 assert.equal(page.page, 'workflow-run');
 assert.equal(page.workflowRunId, 'run-child');
 assert.equal(page.workflowThreadReturnTarget, undefined);

 // Switching to another thread from sessions clears workflowThreadReturnTarget so back goes to sessions
 await page.openWorkflowThread('loc-a', 'env-a', 't-local', '');
 assert.ok(page.workflowThreadReturnTarget);
 page.selectHomeTab('sessions');
 assert.equal(page.workflowThreadReturnTarget, undefined);
 page.page = 'chat';
 assert.equal(page.onBackPress(), true);
 assert.equal(page.page, 'sessions');
});

test('Batch 7A Round 1 #11: workflowsBadgeCount equals questions + paused across multi-question and parent+child paused runs', async () => {
 const { Page } = await buildWorkflowIntegrationClass();
 let onFrame;
 const clientA = {
  ready: true,
  workflowsEnabled: true,
  environmentLabel: 'Mac A',
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  canScope: () => true,
  linkedEnvironmentsEnabled: () => false,
  peerLinkNamesSnapshot: () => [],
  peerLinkLabel: () => '',
  workflowCounts: async () => ({ needsYou: 0, active: 0, total: 0 }),
  subscribeWorkflows: (cb) => { onFrame = cb; return () => {}; }
 };
 const registry = { clients: new Map([['loc-a', clientA]]), select: async () => {} };
 const page = makeWorkflowPage(Page, registry, {
  page: 'workflows',
  environmentEntries: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }]
 });

 page.syncWorkflowsLifecycle();
 assert.equal(typeof onFrame, 'function');

 // 1. Single run with 2 pending questions -> badge count MUST be 2 (not 1 root run)
 onFrame({
  workflows: [{ name: 'deploy', version: 1, triggers: ['manual'], asks: [] }],
  runs: [
   {
    runId: 'r1', workflow: 'deploy', version: 1, title: 'Deploy', status: 'waiting',
    detail: null, result: null, pauses: 0, retired: false, resumesAt: null,
    parentRunId: null, parentStep: null,
    startedAt: '2026-11-28T00:00:00Z', updatedAt: '2026-11-28T00:01:00Z', endedAt: null
   }
  ],
  questions: [
   { runId: 'r1', name: 'q1', request: { title: 'Confirm staging?' }, askedAt: '2026-11-28T00:01:00Z', thread: null },
   { runId: 'r1', name: 'q2', request: { title: 'Confirm prod?' }, askedAt: '2026-11-28T00:02:00Z', thread: null }
  ]
 });
 assert.equal(page.workflowsNeedsYouCount(), 2);

 // 2. Parent run paused + child run paused + 2 questions -> badge count MUST be 4 (2 questions + 2 paused)
 onFrame({
  _tag: 'changed',
  runs: [
   {
    runId: 'r1', workflow: 'deploy', version: 1, title: 'Deploy', status: 'paused',
    detail: 'hit rate limit', result: null, pauses: 1, retired: false, resumesAt: null,
    parentRunId: null, parentStep: null,
    startedAt: '2026-11-28T00:00:00Z', updatedAt: '2026-11-28T00:03:00Z', endedAt: null
   },
   {
    runId: 'r2', workflow: 'migrate', version: 1, title: 'Migrate DB', status: 'paused',
    detail: 'db lock', result: null, pauses: 1, retired: false, resumesAt: null,
    parentRunId: 'r1', parentStep: 'migrate',
    startedAt: '2026-11-28T00:02:00Z', updatedAt: '2026-11-28T00:03:00Z', endedAt: null
   }
  ],
  removed: [],
  questions: [],
  closed: []
 });
 assert.equal(page.workflowsNeedsYouCount(), 4);

 // 3. Closing 1 question and resuming child run -> badge count drops accurately to 2 (1 question + 1 paused)
 onFrame({
  _tag: 'changed',
  runs: [
   {
    runId: 'r2', workflow: 'migrate', version: 1, title: 'Migrate DB', status: 'running',
    detail: null, result: null, pauses: 1, retired: false, resumesAt: null,
    parentRunId: 'r1', parentStep: 'migrate',
    startedAt: '2026-11-28T00:02:00Z', updatedAt: '2026-11-28T00:04:00Z', endedAt: null
   }
  ],
  removed: [],
  questions: [],
  closed: [{ runId: 'r1', name: 'q1' }]
 });
 assert.equal(page.workflowsNeedsYouCount(), 2);
});

test('Batch 7A Round 2 #1: openWorkflowRun and openNestedWorkflowRun preserve whitespace runIds verbatim without trimming', async () => {
 const { Page } = await buildWorkflowIntegrationClass();
 const clientA = {
  ready: true,
  workflowsEnabled: true,
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  canScope: () => true,
  linkedEnvironmentsEnabled: () => false,
  peerLinkNamesSnapshot: () => [],
  peerLinkLabel: () => ''
 };
 const registry = { clients: new Map([['loc-a', clientA]]), select: async () => {} };
 const page = makeWorkflowPage(Page, registry, {
  environmentEntries: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }]
 });

 // Empty string is ignored
 page.openWorkflowRun('loc-a', 'env-a', '', 'workflows');
 assert.equal(page.page, 'sessions');
 assert.equal(page.workflowRunId, '');

 // Padded runId " A " is preserved verbatim
 page.openWorkflowRun('loc-a', 'env-a', ' A ', 'workflows');
 assert.equal(page.page, 'workflow-run');
 assert.equal(page.workflowRunId, ' A ');

 // Pure-whitespace runId " " is preserved verbatim and pushes " A " onto history
 page.openNestedWorkflowRun(' ');
 assert.equal(page.workflowRunId, ' ');
 assert.deepEqual(page.workflowRunHistory, [' A ']);

 // Same runId is a no-op
 page.openNestedWorkflowRun(' ');
 assert.deepEqual(page.workflowRunHistory, [' A ']);

 // Leaving pops back to " A " verbatim, then exits to workflows
 page.leaveWorkflowRun();
 assert.equal(page.page, 'workflow-run');
 assert.equal(page.workflowRunId, ' A ');
 page.leaveWorkflowRun();
 assert.equal(page.page, 'workflows');
 assert.equal(page.workflowRunId, '');

 // Direct entry into pure-whitespace runId " " also works
 page.openWorkflowRun('loc-a', 'env-a', ' ', 'home-pulls');
 assert.equal(page.page, 'workflow-run');
 assert.equal(page.workflowRunId, ' ');
});

test('Batch 7A Round 2 #2: subscribeWorkflows onError clears stale snapshot and badge on auth denial or workflows-off and refreshes access', async () => {
 const { Page } = await buildWorkflowIntegrationClass();
 const wireMod = await import(wireUrl);
 let onFrame;
 let onError;
 let refreshAccessCalls = 0;
 let refreshPeerCalls = 0;
 const clientA = {
  ready: true,
  workflowsEnabled: true,
  environmentLabel: 'Mac A',
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  canScope: () => true,
  linkedEnvironmentsEnabled: () => false,
  peerLinkNamesSnapshot: () => [],
  peerLinkLabel: () => '',
  refreshSessionAccess: async () => { refreshAccessCalls += 1; },
  refreshPeerAccess: async () => { refreshPeerCalls += 1; },
  workflowCounts: async () => ({ needsYou: 0, active: 0, total: 0 }),
  subscribeWorkflows: (frameCb, errCb) => {
   onFrame = frameCb;
   onError = errCb;
   return () => {};
  }
 };
 const registry = { clients: new Map([['loc-a', clientA]]), select: async () => {} };
 const page = makeWorkflowPage(Page, registry, {
  page: 'workflows',
  environmentEntries: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }]
 });

 const pushSnapshot = () => {
  onFrame({
   workflows: [{ name: 'release', version: 1, triggers: ['manual'], asks: [] }],
   runs: [{
    runId: 'r1', workflow: 'release', version: 1, title: 'Release', status: 'waiting',
    detail: null, result: null, pauses: 0, retired: false, resumesAt: null,
    parentRunId: null, parentStep: null,
    startedAt: '2026-11-28T00:00:00Z', updatedAt: '2026-11-28T00:01:00Z', endedAt: null
   }],
   questions: [{ runId: 'r1', name: 'q1', request: { title: 'Confirm?' }, askedAt: '2026-11-28T00:01:00Z', thread: null }]
  });
 };

 // 1. Auth denial (EnvironmentAuthorizationError) immediately clears snapshot + badge, bumps epoch/revision, triggers refreshSessionAccess
 page.syncWorkflowsLifecycle();
 pushSnapshot();
 assert.equal(page.workflowSnapshots.has('loc-a'), true);
 assert.equal(page.workflowEntries[0].snapshot.runs.length, 1);
 assert.equal(page.workflowsNeedsYouCount(), 1);
 const revBeforeAuthErr = page.workflowRevision;
 const epochBeforeAuthErr = page.workflowSnapshotEpoch.get('loc-a') || 0;

 onError(new wireMod.RpcFailure('没有查看工作流的权限', true, 'EnvironmentAuthorizationError', 'forbidden', 'not authorized'));
 assert.equal(page.workflowSnapshots.has('loc-a'), false);
 assert.equal(page.workflowCountsCache.has('loc-a'), false);
 assert.equal(page.workflowEntries[0].snapshot, undefined);
 assert.equal(page.workflowsNeedsYouCount(), 0);
 assert.ok(page.workflowRevision > revBeforeAuthErr);
 assert.ok((page.workflowSnapshotEpoch.get('loc-a') || 0) > epochBeforeAuthErr);
 assert.equal(refreshAccessCalls, 1);

 // 2. Server workflows-off error ("Workflows are off" / "工作流未开启" / "工作流已关闭") immediately clears snapshot + badge and refreshes access/config
 for (const msg of ['Workflows are off', '工作流未开启', '工作流已关闭']) {
  page.workflowFailedSubKeys.clear();
  page.syncWorkflowsLifecycle();
  pushSnapshot();
  assert.equal(page.workflowsNeedsYouCount(), 1);
  const revBeforeOff = page.workflowRevision;
  const epochBeforeOff = page.workflowSnapshotEpoch.get('loc-a') || 0;
  const accessBeforeOff = refreshAccessCalls;
  const peerBeforeOff = refreshPeerCalls;

  onError(new Error(msg));
  assert.equal(page.workflowSnapshots.has('loc-a'), false);
  assert.equal(page.workflowEntries[0].snapshot, undefined);
  assert.equal(page.workflowsNeedsYouCount(), 0);
  assert.ok(page.workflowRevision > revBeforeOff);
  assert.ok((page.workflowSnapshotEpoch.get('loc-a') || 0) > epochBeforeOff);
  assert.equal(refreshAccessCalls, accessBeforeOff + 1);
  assert.equal(refreshPeerCalls, peerBeforeOff + 1);
 }
});

test('Batch 7A Round 2 #8: multi-record environment prefers ready cloud/direct entry for both routing and thread opening', async () => {
 const { Page } = await buildWorkflowIntegrationClass();
 const selectedLog = [];
 const watched = [];
 const clientA = {
  ready: true,
  workflowsEnabled: true,
  environmentLabel: 'Mac A',
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  canScope: () => true,
  linkedEnvironmentsEnabled: () => true,
  peerLinkNamesSnapshot: () => [{ environmentId: 'env-b', label: 'Mac B via Link' }],
  peerLinkLabel: (id) => (id === 'env-b' ? 'Mac B via Link' : '')
 };
 const clientBDirectOffline = {
  ready: false,
  connectionPending: false,
  workflowsEnabled: false,
  environmentLabel: 'Mac B Direct',
  generationValue: () => 1,
  currentEnvironmentId: () => '',
  canScope: () => undefined,
  linkedEnvironmentsEnabled: () => false,
  peerLinkNamesSnapshot: () => [],
  peerLinkLabel: () => ''
 };
 const clientBCloudReady = {
  ready: true,
  workflowsEnabled: true,
  environmentLabel: 'Mac B Cloud',
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-b',
  canScope: () => true,
  linkedEnvironmentsEnabled: () => false,
  peerLinkNamesSnapshot: () => [],
  peerLinkLabel: () => ''
 };
 const registry = {
  clients: new Map([
   ['loc-a', clientA],
   ['loc-b-direct', clientBDirectOffline],
   ['loc-b-cloud', clientBCloudReady]
  ]),
  select: async (id) => { selectedLog.push(id); page.selectedLocalId = id; }
 };
 const page = makeWorkflowPage(Page, registry, {
  page: 'workflow-run',
  workflowRunLocalId: 'loc-a',
  workflowRunEnvironmentId: 'env-a',
  workflowRunId: 'run-1',
  environmentEntries: [
   { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false },
   { localId: 'loc-b-direct', environmentId: 'env-b', label: 'Mac B Direct', enabled: true, deleting: false },
   { localId: 'loc-b-cloud', environmentId: 'env-b', label: 'Mac B Cloud', enabled: true, deleting: false }
  ],
  watch: async (tid, _preserveScroll, isStillValid, onBeforeCommit) => {
   if (isStillValid && !isStillValid()) return false;
   if (onBeforeCommit) onBeforeCommit();
   page.page = 'chat';
   watched.push(tid);
   return true;
  }
 });

 // Even though offline loc-b-direct comes first AND clientA holds a peer link to env-b, ready loc-b-cloud wins!
 assert.equal(page.findWorkflowTargetEnvironment('env-b').localId, 'loc-b-cloud');
 assert.equal(page.resolveWorkflowThreadOpenMode('loc-a', 'env-a', 't-b', 'env-b'), 'direct');

 await page.openWorkflowThread('loc-a', 'env-a', 't-b', 'env-b');
 assert.deepEqual(selectedLog, ['loc-b-cloud']);
 assert.equal(page.selectedLocalId, 'loc-b-cloud');
 assert.equal(page.page, 'chat');
 assert.deepEqual(watched, ['t-b']);
 assert.equal(page.panelOpen, false);

 // If both records for env-b are offline, findWorkflowTargetEnvironment falls back to the first matching entry
 clientBCloudReady.ready = false;
 assert.equal(page.findWorkflowTargetEnvironment('env-b').localId, 'loc-b-direct');
});

test('Batch 7A Round 2 #9: openScopedThread honors isStillValid across select and visit so leaving workflow-run never hijacks back to chat', async () => {
 const { Page } = await buildWorkflowIntegrationClass();
 let resolveSelect;
 let resolveVisit;
 const visited = [];
 const watched = [];
 const clientA = {
  ready: true,
  workflowsEnabled: true,
  environmentLabel: 'Mac A',
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  canScope: () => true,
  linkedEnvironmentsEnabled: () => false,
  peerLinkNamesSnapshot: () => [],
  peerLinkLabel: () => ''
 };
 const registry = {
  clients: new Map([['loc-a', clientA]]),
  select: () => new Promise((resolve) => { resolveSelect = resolve; })
 };
 const scopedThread = {
  localId: 'loc-a',
  id: 't-scoped',
  projectId: 'proj-1',
  label: 'Scoped Thread',
  projectLabel: 'Proj 1'
 };
 const page = makeWorkflowPage(Page, registry, {
  page: 'workflow-run',
  workflowRunLocalId: 'loc-a',
  workflowRunEnvironmentId: 'env-a',
  workflowRunId: 'run-1',
  workflowReturnPage: 'home-pulls',
  threadQuery: '',
  projectId: '',
  environmentEntries: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  scopedThreads: [scopedThread],
  workspace: () => ({
   visit: (thread) => {
    visited.push(thread.id);
    return new Promise((resolve) => { resolveVisit = resolve; });
   }
  }),
  watch: async (tid, _preserveScroll, isStillValid, onBeforeCommit) => {
   if (isStillValid && !isStillValid()) return false;
   if (onBeforeCommit) onBeforeCommit();
   watched.push(tid);
   page.page = 'chat';
   return true;
  }
 });

 // 1. User returns to sessions while openScopedThread is awaiting registry.select() -> must abort before visit/watch/chat
 const pendingSelect = page.openWorkflowThread('loc-a', 'env-a', 't-scoped', '');
 await new Promise(setImmediate);
 page.selectHomeTab('sessions');
 assert.equal(page.page, 'sessions');
 resolveSelect();
 await pendingSelect;
 assert.equal(page.page, 'sessions');
 assert.deepEqual(visited, []);
 assert.deepEqual(watched, []);
 assert.equal(page.workflowThreadReturnTarget, undefined);

 // 2. User backs out to home-pulls while openScopedThread is awaiting workspace.visit() -> must abort before watch/chat
 page.openWorkflowRun('loc-a', 'env-a', 'run-1', 'home-pulls');
 const pendingVisit = page.openWorkflowThread('loc-a', 'env-a', 't-scoped', '');
 await new Promise(setImmediate);
 resolveSelect();
 await new Promise(setImmediate);
 assert.deepEqual(visited, ['t-scoped']);
 assert.equal(page.onBackPress(), true);
 assert.equal(page.page, 'home-pulls');
 resolveVisit();
 await pendingVisit;
 assert.equal(page.page, 'home-pulls');
 assert.deepEqual(watched, []);
 assert.equal(page.workflowThreadReturnTarget, undefined);

 // 3. Staying on workflow-run completes openScopedThread cleanly and sets workflowThreadReturnTarget
 page.openWorkflowRun('loc-a', 'env-a', 'run-1', 'home-pulls');
 const pendingOk = page.openWorkflowThread('loc-a', 'env-a', 't-scoped', '');
 await new Promise(setImmediate);
 resolveSelect();
 await new Promise(setImmediate);
 resolveVisit();
 await pendingOk;
 assert.equal(page.page, 'chat');
 assert.equal(page.projectId, 'proj-1');
 assert.deepEqual(watched, ['t-scoped']);
 assert.equal(page.workflowThreadReturnTarget.returnPage, 'home-pulls');
});

test('Batch 7A Round 2 Extra #1: PR -> workflow-run -> direct chat / linked-thread -> workflow-run -> PR keeps source PullRequestsPanel mounted across both paths', async () => {
 const { Page } = await buildWorkflowIntegrationClass();
 const clientA = {
  ready: true,
  workflowsEnabled: true,
  environmentLabel: 'Mac A',
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  canScope: () => true,
  linkedEnvironmentsEnabled: () => true,
  peerLinkNamesSnapshot: () => [{ environmentId: 'env-remote', label: 'Remote' }],
  peerLinkLabel: () => 'Remote',
  refreshPeerLinkNamesLacking: async () => [{ environmentId: 'env-remote', label: 'Remote' }]
 };
 const registry = { clients: new Map([['loc-a', clientA]]), select: async () => {} };
 const page = makeWorkflowPage(Page, registry, {
  environmentEntries: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  watch: async (_tid, _preserveScroll, isStillValid, onBeforeCommit) => {
   if (isStillValid && !isStillValid()) return false;
   if (onBeforeCommit) onBeforeCommit();
   page.page = 'chat';
   return true;
  }
 });

 // Path 1: home-pulls -> workflow-run -> direct chat -> workflow-run -> linked-thread -> workflow-run -> home-pulls -> sessions
 page.page = 'home-pulls';
 page.homeTabDetailOpen = true;
 assert.equal(page.keepHomePullsMounted(), true);

 page.openWorkflowRunFromPullRequest('loc-a', 'env-a', 'run-pr-1', 'home-pulls');
 assert.equal(page.page, 'workflow-run');
 assert.equal(page.keepHomePullsMounted(), true);
 assert.equal(page.isHomePullsWithWorkflowOverlay(), true);

 await page.openWorkflowThread('loc-a', 'env-a', 't-direct', '');
 assert.equal(page.page, 'chat');
 assert.equal(page.workflowThreadReturnTarget.returnPage, 'home-pulls');
 assert.equal(page.keepHomePullsMounted(), true, 'home-pulls PullRequestsPanel must stay mounted in direct workflow chat');

 // Return from direct chat -> workflow-run
 assert.equal(page.onBackPress(), true);
 assert.equal(page.page, 'workflow-run');
 assert.equal(page.workflowReturnPage, 'home-pulls');
 assert.equal(page.keepHomePullsMounted(), true);

 // Open linked-thread from workflow-run and escalate to main page -> home-pulls stays mounted
 await page.openWorkflowThread('loc-a', 'env-a', 't-remote', 'env-remote');
 assert.equal(page.panel, 'linked-thread');
 assert.equal(page.linkedThreadReturnPage, 'workflow-run');
 page.panelOpen = false;
 page.page = 'linked-thread';
 assert.equal(page.keepHomePullsMounted(), true, 'home-pulls PullRequestsPanel must stay mounted in linked-thread');

 // Leave linked-thread -> workflow-run -> home-pulls
 await page.leaveLinkedThreadPage();
 assert.equal(page.page, 'workflow-run');
 assert.equal(page.keepHomePullsMounted(), true);
 page.leaveWorkflowRun();
 assert.equal(page.page, 'home-pulls');
 assert.equal(page.homeTabDetailOpen, true);
 assert.equal(page.keepHomePullsMounted(), true);

 // Explicitly leaving to sessions unmounts hidden home-pulls panel
 page.selectHomeTab('sessions');
 assert.equal(page.keepHomePullsMounted(), false);

 // Path 2: chat pull-requests -> workflow-run -> direct chat -> workflow-run -> linked-thread -> workflow-run -> pull-requests -> chat
 page.page = 'pull-requests';
 assert.equal(page.keepChatPullRequestsMounted(), true);

 page.openWorkflowRunFromPullRequest('loc-a', 'env-a', 'run-pr-2', 'pull-requests');
 assert.equal(page.page, 'workflow-run');
 assert.equal(page.isChatSubpage(), true);
 assert.equal(page.keepChatPullRequestsMounted(), true);

 await page.openWorkflowThread('loc-a', 'env-a', 't-direct-2', '');
 assert.equal(page.page, 'chat');
 assert.equal(page.workflowThreadReturnTarget.returnPage, 'pull-requests');
 assert.equal(page.keepChatPullRequestsMounted(), true, 'chat pull-requests panel must stay mounted in direct workflow chat');

 assert.equal(page.onBackPress(), true);
 assert.equal(page.page, 'workflow-run');
 assert.equal(page.keepChatPullRequestsMounted(), true);

 await page.openWorkflowThread('loc-a', 'env-a', 't-remote-2', 'env-remote');
 page.panelOpen = false;
 page.page = 'linked-thread';
 assert.equal(page.isChatSubpage(), true);
 assert.equal(page.keepChatPullRequestsMounted(), true, 'chat pull-requests panel must stay mounted in linked-thread');

 await page.leaveLinkedThreadPage();
 assert.equal(page.page, 'workflow-run');
 assert.equal(page.keepChatPullRequestsMounted(), true);

 page.leaveWorkflowRun();
 assert.equal(page.page, 'pull-requests');
 assert.equal(page.keepChatPullRequestsMounted(), true);

 // Returning from pull-requests to chat unmounts PullRequestsPanel
 assert.equal(page.onBackPress(), true);
 assert.equal(page.page, 'chat');
 assert.equal(page.keepChatPullRequestsMounted(), false);

 // Static source verification: both keep-alive hosts hide non-active PullRequestsPanel safely
 assert.ok(source.includes('if (this.keepHomePullsMounted())'));
 assert.ok(source.includes('if (this.keepChatPullRequestsMounted())'));
 assert.ok(source.includes(".hitTestBehavior(this.page === 'home-pulls' ? HitTestMode.Default : HitTestMode.None)"));
 assert.ok(source.includes(".hitTestBehavior(this.page === 'pull-requests' ? HitTestMode.Default : HitTestMode.None)"));
});

test('Batch 7A Round 2 Extra #2: stale in-flight workflowCounts response never overwrites newer subscription count', async () => {
 const { Page } = await buildWorkflowIntegrationClass();
 let resolveStaleCounts;
 let onFrame;
 const clientA = {
  ready: true,
  workflowsEnabled: true,
  environmentLabel: 'Mac A',
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  canScope: () => true,
  linkedEnvironmentsEnabled: () => false,
  peerLinkNamesSnapshot: () => [],
  peerLinkLabel: () => '',
  workflowCounts: () => new Promise((resolve) => { resolveStaleCounts = resolve; }),
  subscribeWorkflows: (frameCb) => { onFrame = frameCb; return () => {}; }
 };
 const registry = { clients: new Map([['loc-a', clientA]]), select: async () => {} };
 const page = makeWorkflowPage(Page, registry, {
  page: 'sessions',
  environmentEntries: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }]
 });

 // 1. Kick off workflowCounts() on sessions (stays pending)
 page.syncWorkflowsLifecycle();
 assert.equal(typeof resolveStaleCounts, 'function');

 // 2. Switch to workflows -> subscribeWorkflows delivers fresher count = 1 and bumps workflowSnapshotEpoch
 page.page = 'workflows';
 page.syncWorkflowsLifecycle();
 onFrame({
  workflows: [{ name: 'release', version: 1, triggers: ['manual'], asks: [] }],
  runs: [{
   runId: 'r1', workflow: 'release', version: 1, title: 'Release', status: 'waiting',
   detail: null, result: null, pauses: 0, retired: false, resumesAt: null,
   parentRunId: null, parentStep: null,
   startedAt: '2026-11-28T00:00:00Z', updatedAt: '2026-11-28T00:01:00Z', endedAt: null
  }],
  questions: [{ runId: 'r1', name: 'q1', request: { title: 'Confirm?' }, askedAt: '2026-11-28T00:01:00Z', thread: null }]
 });
 assert.equal(page.workflowsNeedsYouCount(), 1);

 // 3. Leave workflows back to sessions (unsubscribes) -> then stale workflowCounts resolves with 9 -> MUST BE DROPPED
 page.page = 'sessions';
 page.syncWorkflowsLifecycle();
 assert.equal(page.workflowUnsubs.has('loc-a'), false);
 resolveStaleCounts({ needsYou: 9, active: 9, total: 9 });
 await new Promise(setImmediate);
 assert.equal(page.workflowsNeedsYouCount(), 1, 'late workflowCounts must never regress badge from 1 back to 9');
 assert.equal(page.workflowCountsCache.get('loc-a'), 1);
});

test('Batch 7A Round 2 Extra #3: workflowBadgeCount deduplicates direct and cloud entries by server environmentId', async () => {
 const { Page } = await buildWorkflowIntegrationClass();
 let directFrameCb;
 let directCounts = { needsYou: 3, active: 3, total: 3 };
 let cloudCounts = { needsYou: 3, active: 3, total: 3 };
 let resolveCloudCounts;
 const clientDirect = {
  ready: true,
  workflowsEnabled: true,
  environmentLabel: 'Mac Direct',
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-shared',
  canScope: () => true,
  linkedEnvironmentsEnabled: () => false,
  peerLinkNamesSnapshot: () => [],
  peerLinkLabel: () => '',
  workflowCounts: async () => directCounts,
  subscribeWorkflows: (cb) => { directFrameCb = cb; return () => {}; }
 };
 const clientCloud = {
  ready: true,
  workflowsEnabled: true,
  environmentLabel: 'Mac Cloud',
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-shared',
  canScope: () => true,
  linkedEnvironmentsEnabled: () => false,
  peerLinkNamesSnapshot: () => [],
  peerLinkLabel: () => '',
  workflowCounts: () => new Promise((resolve) => { resolveCloudCounts = resolve; }),
  subscribeWorkflows: () => () => {}
 };
 const clientOther = {
  ready: true,
  workflowsEnabled: true,
  environmentLabel: 'Linux Box',
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-other',
  canScope: () => true,
  linkedEnvironmentsEnabled: () => false,
  peerLinkNamesSnapshot: () => [],
  peerLinkLabel: () => '',
  workflowCounts: async () => ({ needsYou: 2, active: 2, total: 2 }),
  subscribeWorkflows: () => () => {}
 };
 const registry = {
  clients: new Map([
   ['loc-direct', clientDirect],
   ['loc-cloud', clientCloud],
   ['loc-other', clientOther]
  ]),
  select: async () => {}
 };
 const page = makeWorkflowPage(Page, registry, {
  page: 'sessions',
  environmentEntries: [
   { localId: 'loc-direct', environmentId: 'env-shared', label: 'Mac Direct', enabled: true, deleting: false },
   { localId: 'loc-cloud', environmentId: 'env-shared', label: 'Mac Cloud', enabled: true, deleting: false },
   { localId: 'loc-other', environmentId: 'env-other', label: 'Linux Box', enabled: true, deleting: false }
  ]
 });

 // 1. Direct (3) + Cloud (later resolves 4) for SAME env-shared, plus Other (2) -> deduplicated, newer count wins!
 page.syncWorkflowsLifecycle();
 await new Promise(setImmediate);
 assert.equal(page.workflowsNeedsYouCount(), 5, 'direct(3) + other(2) = 5');
 cloudCounts = { needsYou: 4, active: 4, total: 4 };
 resolveCloudCounts(cloudCounts);
 await new Promise(setImmediate);
 assert.equal(page.workflowsNeedsYouCount(), 6, 'same env-shared must not double-count (fresher 4 + other 2 = 6, never 9)');

  // 2. Active subscription snapshot on loc-direct (1) takes priority over cached count (4) on loc-cloud for env-shared
  page.page = 'workflows';
  page.syncWorkflowsLifecycle();
  directFrameCb({
   workflows: [{ name: 'release', version: 1, triggers: ['manual'], asks: [] }],
   runs: [{
    runId: 'r1', workflow: 'release', version: 1, title: 'Release', status: 'waiting',
    detail: null, result: null, pauses: 0, retired: false, resumesAt: null,
    parentRunId: null, parentStep: null,
    startedAt: '2026-11-28T00:00:00Z', updatedAt: '2026-11-28T00:01:00Z', endedAt: null
   }],
   questions: [{ runId: 'r1', name: 'q1', request: { title: 'Confirm?' }, askedAt: '2026-11-28T00:01:00Z', thread: null }]
  });
  assert.equal(page.workflowsNeedsYouCount(), 3, 'active subscription on loc-direct (1) overrides loc-cloud cached (4) + other (2) = 3');
});

async function buildWorkflowRunPanelClass() {
 const panelSource = await readFile(new URL('../entry/src/main/ets/components/WorkflowRunPanel.ets', import.meta.url), 'utf8');
 const workflowsSource = (await readFile(new URL('../entry/src/main/ets/protocol/Workflows.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
 const workflowsMod = await import(data(compile(workflowsSource)));
 const wireMod = await import(wireUrl);
 const helperSlice = panelSource.slice(
  panelSource.indexOf('function questionDraftKey('),
  panelSource.indexOf('@Component\nstruct WorkflowQuestionCard')
 );
 const methodsSlice = panelSource.slice(
  panelSource.indexOf('  private hasReadAccess(): boolean'),
  panelSource.indexOf('  private toggleQuick(')
 );
 const actionsSlice = panelSource.slice(
  panelSource.indexOf('  private async resumeRun('),
  panelSource.indexOf('  private shouldShowRunResult(')
 );
 const refKeySlice = panelSource.slice(
  panelSource.indexOf('  private referenceItemKey('),
  panelSource.indexOf('  private referenceMetaLine(')
 );
 const compiled = ts.transpileModule(
  helperSlice + '\nreturn class { ' + methodsSlice + '\n' + actionsSlice + '\n' + refKeySlice + ' }',
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
 ).outputText;
 const Panel = new Function(
  'RpcFailure',
  'allWorkflowRunNodes',
  'buildWorkflowFeed',
  'buildWorkflowTimeline',
  'groupWorkflowRuns',
  'isWorkflowAccessDeniedOrDisabledError',
  'isWorkflowAuthorizationError',
  'isWorkflowDisabledError',
  'parseWorkflowRunDetail',
  'workflowPausedBeat',
  'workflowQuestionKey',
  'workflowRunRefreshKey',
  compiled
 )(
  wireMod.RpcFailure,
  workflowsMod.allWorkflowRunNodes,
  workflowsMod.buildWorkflowFeed,
  workflowsMod.buildWorkflowTimeline,
  workflowsMod.groupWorkflowRuns,
  workflowsMod.isWorkflowAccessDeniedOrDisabledError,
  workflowsMod.isWorkflowAuthorizationError,
  workflowsMod.isWorkflowDisabledError,
  workflowsMod.parseWorkflowRunDetail,
  workflowsMod.workflowPausedBeat,
  workflowsMod.workflowQuestionKey,
  workflowsMod.workflowRunRefreshKey
 );
 return { Panel, workflowsMod, wireMod, panelSource };
}

function makeWorkflowRunPanel(Panel, connection, overrides = {}) {
 return Object.assign(new Panel(), {
  connection,
  localId: 'loc-a',
  environmentId: 'env-a',
  environmentLabel: 'Mac A',
  runId: 'run-a',
  snapshot: undefined,
  snapshotRevision: 0,
  sessionId: 'sess-a',
  canRead: true,
  workflowsEnabled: true,
  canOperate: true,
  onRefreshList: () => {},
  onAccessDeniedOrDisabled: () => {},
  detail: undefined,
  detailLoading: false,
  detailError: '',
  accessRevoked: false,
  accessRevokedDisabled: false,
  activeNode: undefined,
  activeTimeline: undefined,
  actionError: '',
  actionNotice: '',
  resuming: false,
  cancelling: false,
  cancelDialogOpen: false,
  cancelReason: '',
  cancelDialogError: '',
  expandedQuick: {},
  expandedSaid: {},
  questionDraftReasons: new Map(),
  questionDraftChoices: new Map(),
  questionSubmittingChoices: new Map(),
  questionSubmitErrors: new Map(),
  questionReasonExpanded: new Map(),
  draftVersion: 0,
  nowMs: Date.parse('2026-11-28T00:05:00Z'),
  alive: true,
  detailGeneration: 0,
  detailInFlight: false,
  detailInFlightTarget: '',
  detailInFlightClient: undefined,
  detailInFlightClientGen: -1,
  detailRefreshQueued: false,
  lastDetailRefreshKey: '',
  lastTargetKey: 'loc-a\0run-a',
  actionSeq: 0,
  acting: false,
  questionSubmitSeqs: new Map(),
  clockTimer: -1,
  ...overrides
 });
}

test('Batch 7A Round 3 #2: operate Forbidden immediately clears detail & enters restricted state, counts rejection bumps workflowRevision, and not-found runId with "permission" stays non-auth', async () => {
 const { Panel, wireMod } = await buildWorkflowRunPanelClass();
 const sampleDetail = {
  run: {
   runId: 'run-a', workflow: 'deploy', version: 1, title: 'Deploy Prod', status: 'paused',
   detail: 'rate limited', result: null, pauses: 1, retired: false, resumesAt: null,
   parentRunId: null, parentStep: null,
   startedAt: '2026-11-28T00:00:00Z', updatedAt: '2026-11-28T00:01:00Z', endedAt: null
  },
  steps: [
   { name: 'build', kind: 'step', status: 'completed', attempts: 1, startedAt: '2026-11-28T00:00:00Z', endedAt: '2026-11-28T00:00:05Z', detail: null, result: null, said: null, thread: null, childRunId: null }
  ],
  references: []
 };
 const sampleQuestion = {
  runId: 'run-a',
  name: 'approve',
  request: { title: 'Ship?', choices: ['Approve'] },
  askedAt: '2026-11-28T00:01:00Z',
  thread: null
 };

  // 1. resumeRun, cancelRun, and submitQuestionAnswer receiving Forbidden while local read scope is STILL true must clear detail & set accessRevoked=true immediately
 for (const action of ['resume', 'cancel', 'answer']) {
  let refreshAccessCalls = 0;
  let deniedNotifications = [];
  const conn = {
   ready: true,
   workflowsEnabled: true,
   generationValue: () => 1,
   canScope: () => true,
   refreshSessionAccess: async () => { refreshAccessCalls += 1; },
   refreshPeerAccess: async () => {},
   workflowRunDetail: async () => sampleDetail,
   resumeWorkflowRun: async () => { throw new Error('Forbidden'); },
   cancelWorkflowRun: async () => { throw new Error('Forbidden'); },
   answerWorkflowQuestion: async () => { throw new Error('Forbidden'); }
  };
  const panel = makeWorkflowRunPanel(Panel, conn, {
   detail: sampleDetail,
   activeNode: { run: sampleDetail.run, children: [], questions: [sampleQuestion] },
   onAccessDeniedOrDisabled: (localId, sourceClient, clientGen, err) => {
    deniedNotifications.push({ localId, sourceClient, clientGen, err });
   }
  });
  if (action === 'resume') await panel.resumeRun('run-a');
  else if (action === 'cancel') await panel.cancelRun('run-a');
  else await panel.submitQuestionAnswer(sampleQuestion, { value: 'Approve', description: null, requireReason: false });

  assert.equal(panel.detail, undefined, `${action}: detail must be cleared immediately on Forbidden`);
  assert.equal(panel.activeNode, undefined, `${action}: activeNode must be cleared immediately on Forbidden`);
  assert.equal(panel.activeTimeline, undefined, `${action}: activeTimeline must be cleared immediately on Forbidden`);
  assert.equal(panel.accessRevoked, true, `${action}: accessRevoked must become true immediately on Forbidden`);
  assert.equal(panel.accessRevokedDisabled, false);
  assert.equal(refreshAccessCalls, 1, `${action}: must trigger refreshSessionAccess`);
  assert.equal(deniedNotifications.length, 1, `${action}: must notify parent onAccessDeniedOrDisabled`);
  assert.equal(deniedNotifications[0].localId, 'loc-a');
 }

 // 2. loadDetail receiving upstream "Workflow run permission-check was not found." must NOT trip accessRevoked
 let notFoundAccessRefresh = 0;
 const notFoundConn = {
  ready: true,
  workflowsEnabled: true,
  generationValue: () => 1,
  canScope: () => true,
  refreshSessionAccess: async () => { notFoundAccessRefresh += 1; },
  workflowRunDetail: async () => {
   throw new wireMod.RpcFailure(
    '服务端拒绝请求或任务失败，请在远端服务端核对详情',
    true,
    'WorkflowRequestError',
    '',
    'Workflow run permission-check was not found.'
   );
  }
 };
 const notFoundPanel = makeWorkflowRunPanel(Panel, notFoundConn, {
  runId: 'permission-check',
  lastTargetKey: 'loc-a\0permission-check'
 });
 await notFoundPanel.loadDetail(true);
 assert.equal(notFoundPanel.accessRevoked, false);
 assert.equal(notFoundAccessRefresh, 0);
 assert.match(notFoundPanel.detailError, /permission-check was not found/);

 // 3. workflowCounts rejection on auth denial clears caches AND increments workflowRevision
 const { Page } = await buildWorkflowIntegrationClass();
 let countsRefreshAccess = 0;
 const countsConn = {
  ready: true,
  workflowsEnabled: true,
  environmentLabel: 'Mac A',
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  canScope: () => true,
  linkedEnvironmentsEnabled: () => false,
  peerLinkNamesSnapshot: () => [],
  peerLinkLabel: () => '',
  refreshSessionAccess: async () => { countsRefreshAccess += 1; },
  workflowCounts: async () => { throw new Error('Forbidden'); }
 };
 const registry = { clients: new Map([['loc-a', countsConn]]), select: async () => {} };
 const page = makeWorkflowPage(Page, registry, {
  page: 'sessions',
  environmentEntries: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  workflowSnapshots: new Map([['loc-a', { workflows: [], runs: [], questions: [] }]]),
  workflowCountsCache: new Map([['loc-a', 3]])
 });
 const revBefore = page.workflowRevision;
 page.refreshWorkflowBadgeCounts();
 await new Promise(setImmediate);
 assert.equal(page.workflowSnapshots.has('loc-a'), false);
 assert.equal(page.workflowCountsCache.has('loc-a'), false);
 assert.equal(page.workflowBadgeCount, 0);
 assert.equal(countsRefreshAccess, 1);
 assert.ok(page.workflowRevision > revBefore, 'workflowCounts denial must increment workflowRevision');
});

test('Batch 7A Round 3 #3: openWorkflowSubject refuses to fabricate prOpenTarget when source environmentId or localId is empty', async () => {
 const { Page } = await buildWorkflowIntegrationClass();
 const openedExternal = [];
 const clientA = {
  ready: true,
  workflowsEnabled: true,
  environmentLabel: 'Mac A',
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  canScope: () => true,
  linkedEnvironmentsEnabled: () => false,
  peerLinkNamesSnapshot: () => [],
  peerLinkLabel: () => ''
 };
 const registry = { clients: new Map([['loc-a', clientA]]), select: async () => {} };
 const page = makeWorkflowPage(Page, registry, {
  page: 'workflow-run',
  selectedLocalId: 'loc-a',
  environmentEntries: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  openExternalUrl: async (url) => { openedExternal.push(url); }
 });
 const prSubject = {
  kind: 'pullRequest',
  key: 'pr:77',
  address: { projectId: 'p1', repository: 'org/repo', number: 77 },
  title: 'Fix auth',
  url: 'https://github.com/org/repo/pull/77'
 };

 // Empty environmentId must NOT fall back to liveEnvId
 page.openWorkflowSubject('loc-a', '', prSubject);
 assert.equal(page.prOpenTarget, undefined);
 assert.equal(page.page, 'workflow-run');
 assert.deepEqual(openedExternal, ['https://github.com/org/repo/pull/77']);

 // Empty localId must NOT fall back to selectedLocalId
 page.openWorkflowSubject('', 'env-a', { ...prSubject, url: null });
 assert.equal(page.prOpenTarget, undefined);
 assert.equal(page.page, 'workflow-run');
 assert.match(page.status, /无法打开拉取请求/);

 // Valid matching localId + environmentId still opens PR natively
 page.openWorkflowSubject('loc-a', 'env-a', prSubject);
 assert.equal(page.page, 'home-pulls');
 assert.equal(page.prOpenTarget.localId, 'loc-a');
 assert.equal(page.prOpenTarget.environmentId, 'env-a');
 assert.equal(page.prOpenTarget.number, 77);
});

test('Batch 7A Round 3 #5: WorkflowRunPanel keeps question in-flight submit lock across Run A -> child Run B -> Run A navigation', async () => {
 const { Panel } = await buildWorkflowRunPanelClass();
 let resolveAnswerA;
 let answerCalls = 0;
 const detailRequests = [];
 const makeDetail = (runId) => ({
  run: {
   runId, workflow: 'deploy', version: 1, title: runId, status: 'waiting',
   detail: null, result: null, pauses: 0, retired: false, resumesAt: null,
   parentRunId: runId === 'run-b' ? 'run-a' : null, parentStep: null,
   startedAt: '2026-11-28T00:00:00Z', updatedAt: '2026-11-28T00:01:00Z', endedAt: null
  },
  steps: [],
  references: []
 });
 const conn = {
  ready: true,
  workflowsEnabled: true,
  generationValue: () => 1,
  canScope: () => true,
  workflowRunDetail: async (id) => {
   detailRequests.push(id);
   return makeDetail(id);
  },
  answerWorkflowQuestion: () => {
   answerCalls += 1;
   return new Promise((resolve) => { resolveAnswerA = resolve; });
  }
 };
 const qA = {
  runId: 'run-a',
  name: 'approve',
  request: { title: 'Ship A?', choices: ['Approve'] },
  askedAt: '2026-11-28T00:01:00Z',
  thread: null
 };
 const choiceA = { value: 'Approve', description: null, requireReason: false };
 const panel = makeWorkflowRunPanel(Panel, conn, {
  runId: 'run-a',
  lastTargetKey: 'loc-a\0run-a'
 });
 const keyA = panel.draftKeyFor(qA);

 // 1. Submit answer on Run A (RPC #1 stays pending)
 const pendingA = panel.submitQuestionAnswer(qA, choiceA);
 assert.equal(answerCalls, 1);
 assert.equal(panel.questionSubmittingChoices.get(keyA), 'Approve');

 // 2. Navigate to child Run B and immediately return to Run A while RPC #1 is still pending
 panel.runId = 'run-b';
 panel.onTargetChange();
 await new Promise(setImmediate);
 assert.equal(panel.questionSubmittingChoices.get(keyA), 'Approve', 'switching to child Run B must keep Run A in-flight lock');

 panel.runId = 'run-a';
 panel.onTargetChange();
 await new Promise(setImmediate);
 assert.equal(panel.questionSubmittingChoices.get(keyA), 'Approve', 'returning to Run A must still show in-flight lock');

 // 3. Clicking Approve again while RPC #1 is still in-flight MUST be blocked (never 2 concurrent RPCs!)
 await panel.submitQuestionAnswer(qA, choiceA);
 assert.equal(answerCalls, 1);

 // 4. Resolving RPC #1 unlocks keyA cleanly
 resolveAnswerA();
 await pendingA;
 assert.equal(panel.questionSubmittingChoices.has(keyA), false);

 // 5. If an in-flight submit settles while viewing child Run B, the lock is STILL released and Run B detail is not clobbered
 const pendingA2 = panel.submitQuestionAnswer(qA, choiceA);
 assert.equal(answerCalls, 2);
 panel.runId = 'run-b';
 panel.onTargetChange();
 await new Promise(setImmediate);
 const detailCountOnB = detailRequests.length;
 resolveAnswerA();
 await pendingA2;
 assert.equal(panel.questionSubmittingChoices.has(keyA), false, 'lock must release even when settled on another run');
 assert.equal(detailRequests.length, detailCountOnB, 'settling Run A answer on Run B must not trigger extra Run B detail load');
});

test('Batch 7A Round 3 #8 + Extra #1 + #9: real select->notify->bindEnvironment preserves page & home-pulls mount across cross-env open, and real watch guards persistDraft()', async () => {
 const workflowsSource = (await readFile(new URL('../entry/src/main/ets/protocol/Workflows.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
 const workflowsMod = await import(data(compile(workflowsSource)));
 const linkedThreadSource = (await readFile(new URL('../entry/src/main/ets/protocol/LinkedThread.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
 const linkedMod = await import(data(compile(linkedThreadSource)));
 const wireMod = await import(wireUrl);
 const projectsMod = await import(projectsUrl);

 const bindEnvMethod = source.slice(
  source.indexOf('  private bindEnvironment(): void'),
  source.indexOf('  private workspace(): WorkspaceActions')
 );
 const watchMethod = source.slice(
  source.indexOf('  private async watch('),
  source.indexOf('  private async send()')
 );
 const wfMethods = source.slice(
  source.indexOf('  private optionalRegistry()'),
  source.indexOf('  private hasEnabledEnvironment()')
 );
 const tabMethods = source.slice(
  source.indexOf('  private isRootTab()'),
  source.indexOf('  private toggleHomeSearch()')
 );
 const backMethod = source.slice(
  source.indexOf('  onBackPress()'),
  source.indexOf('  private async refreshPeerPermission()')
 );
 const leaveMethods = source.slice(
  source.indexOf('  private returnToWorkflowFromChat()'),
  source.indexOf('  private async openSideThread(')
 );
 const openScopedMethod = source.slice(
  source.indexOf('  private async openScopedThread('),
  source.indexOf('  private environmentOptions()')
 );
 const compiled = ts.transpileModule(
  'let client = initialClient;\n' +
  'const bindClient = (next) => { if (next) client = next; };\n' +
  'return class { ' +
  bindEnvMethod + '\n' +
  watchMethod + '\n' +
  wfMethods + '\n' +
  tabMethods + '\n' +
  backMethod + '\n' +
  leaveMethods + '\n' +
  openScopedMethod + ' }',
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
 ).outputText;

 const watchedByClient = [];
 const makeRealClient = (id, envId, label) => ({
  id,
  ready: true,
  workflowsEnabled: true,
  environmentLabel: label,
  draftScope: '',
  connectionPending: false,
  reconnectPending: false,
  scratchWorkspaceRoot: '',
  shell: { liveSynced: true, hasSnapshot: true, threads: [], projects: [] },
  generationValue: () => 1,
  currentEnvironmentId: () => envId,
  canScope: () => true,
  supports: () => false,
  linkedEnvironmentsEnabled: () => false,
  peerLinkNamesSnapshot: () => [],
  peerLinkLabel: () => '',
  watch: async (tid) => { watchedByClient.push(id + ':' + tid); }
 });
 const clientA = makeRealClient('loc-a', 'env-a', 'Mac A');
 const clientBCloud = makeRealClient('loc-b-cloud', 'env-b', 'Mac B Cloud');

 const Page = new Function(
  'initialClient',
  'applyWorkflowRunsUpdate',
  'isWorkflowAccessDeniedOrDisabledError',
  'isWorkflowDisabledError',
  'workflowNeedsYouCount',
  'parseWorkflowCounts',
  'parseWorkflowRunsUpdate',
  'workflowReferenceIssue',
  'workflowReferencePullRequest',
  'workflowReferenceThreadId',
  'workflowSafeWebUrl',
  'isIssueAuthorizationError',
  'isIssueUnavailableError',
  'issueSafeWebUrl',
  'setHomeReviewSubTab',
  'resolveLinkedThreadOpen',
  'optionalRecord',
  'emptyWorkMap',
  'emptyLiveThinkingRow',
  'emptyFloatingCapsule',
  'attachPendingSubagentRequests',
  'buildProjectGroups',
  'workspacePrefs',
  'scopedProjectView',
  'scopedThreadView',
  'samePath',
  'AttachmentPicker',
  compiled
 )(
  clientA,
  workflowsMod.applyWorkflowRunsUpdate,
  workflowsMod.isWorkflowAccessDeniedOrDisabledError,
  workflowsMod.isWorkflowDisabledError,
  workflowsMod.workflowNeedsYouCount,
  workflowsMod.parseWorkflowCounts,
  workflowsMod.parseWorkflowRunsUpdate,
  workflowsMod.workflowReferenceIssue,
  workflowsMod.workflowReferencePullRequest,
  workflowsMod.workflowReferenceThreadId,
  workflowsMod.workflowSafeWebUrl,
  () => false,
  () => false,
  () => null,
  async () => {},
  linkedMod.resolveLinkedThreadOpen,
  wireMod.optionalRecord,
  emptyWorkMap,
  emptyLiveThinkingRow,
  () => ({}),
  attachPendingSubagentRequests,
  projectsMod.buildProjectGroups,
  { projectGroupingMode: 'flat' },
  projectsMod.scopedProjectView,
  projectsMod.scopedThreadView,
  projectsMod.samePath,
  class {
   constructor(owner) { this.owner = owner; }
   belongsTo(c) { return this.owner === c; }
   canRetry() { return false; }
  }
 );

 const mountHistory = [];
 let page;
 const registry = {
  directory: {
   selectedLocalId: 'loc-a',
   entries: [
    { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', base: 'https://a.test', enabled: true, deleting: false },
    { localId: 'loc-b-cloud', environmentId: 'env-b', label: 'Mac B Cloud', base: 'https://b.test', enabled: true, deleting: false }
   ]
  },
  clients: new Map([['loc-a', clientA], ['loc-b-cloud', clientBCloud]]),
  entryVisible: () => true,
  select: async (id) => {
   registry.directory.selectedLocalId = id;
   // Real EnvironmentRegistry.commit() notifies Index -> bindEnvironment() synchronously!
   page.bindEnvironment();
   mountHistory.push({ step: 'after-bind-' + id, page: page.page, keepHomePulls: page.keepHomePullsMounted() });
  }
 };

 let resolvePersistDraft;
 page = makeWorkflowPage(Page, registry, {
  page: 'home-pulls',
  homeTabDetailOpen: true,
  environmentEntries: registry.directory.entries,
  pickers: new Map(),
  picker: { canRetry: () => false },
  textDrafts: new Map(),
  contextDrafts: new Map(),
  draftContext: [],
  prompt: '',
  source: { update() {} },
  savingShare: false,
  clearInlineMention: () => {},
  draftKey: () => page.selectedLocalId + '\nT:' + page.threadId,
  syncProjectFilter: () => {},
  ensureBrowserPreviewWatch: () => {},
  refreshFloatingCapsule: () => {},
  resolveActiveModel: () => {},
  currentWorkspace: () => undefined,
  rememberProject: () => {},
  incomingPairing: () => {},
  persistDraft: () => new Promise((resolve) => { resolvePersistDraft = resolve; }),
  workspace: () => ({ visit: async () => {} }),
  watch: Page.prototype.watch,
  bindEnvironment: Page.prototype.bindEnvironment
 });

 // 1. Cross-environment direct open (thread NOT in scopedThreads) from home-pulls -> workflow-run
 page.openWorkflowRunFromPullRequest('loc-a', 'env-a', 'run-pr-cross', 'home-pulls');
 assert.equal(page.keepHomePullsMounted(), true);
 await page.openWorkflowThread('loc-a', 'env-a', 't-remote-unscoped', 'env-b');
 assert.equal(page.selectedLocalId, 'loc-b-cloud');
 assert.equal(page.page, 'chat');
 assert.deepEqual(watchedByClient, ['loc-b-cloud:t-remote-unscoped']);
 assert.equal(page.keepHomePullsMounted(), true, 'home-pulls must remain mounted on cross-env chat');
 assert.equal(mountHistory[0].page, 'workflow-run', 'bindEnvironment during select must not jump to sessions');
 assert.equal(mountHistory[0].keepHomePulls, true, 'home-pulls must never unmount during bindEnvironment');

 // Return all the way back to home-pulls
 assert.equal(page.onBackPress(), true);
 assert.equal(page.page, 'workflow-run');
 assert.equal(page.keepHomePullsMounted(), true);
 page.leaveWorkflowRun();
 assert.equal(page.page, 'home-pulls');
 assert.equal(page.homeTabDetailOpen, true);

 // 2. Cross-environment direct open (thread IN scopedThreads -> openScopedThread path) from home-pulls -> workflow-run
 registry.directory.selectedLocalId = 'loc-a';
 page.selectedLocalId = 'loc-a';
 page.bindEnvironment();
 page.page = 'home-pulls';
 page.homeTabDetailOpen = true;
 page.openWorkflowRunFromPullRequest('loc-a', 'env-a', 'run-pr-cross-2', 'home-pulls');
 page.scopedThreads = [{ localId: 'loc-b-cloud', id: 't-remote-scoped', projectId: 'p-b', label: 'B Thread', projectLabel: 'Proj B' }];
 await page.openWorkflowThread('loc-a', 'env-a', 't-remote-scoped', 'env-b');
 assert.equal(page.selectedLocalId, 'loc-b-cloud');
 assert.equal(page.page, 'chat');
 assert.equal(page.projectId, 'p-b');
 assert.deepEqual(watchedByClient, ['loc-b-cloud:t-remote-unscoped', 'loc-b-cloud:t-remote-scoped']);
 assert.equal(page.keepHomePullsMounted(), true);

 // 3. Round 3 #9: real watch() in draftMode awaits persistDraft(); backing out to sessions mid-save must abort chat switch, client.watch, and workflowThreadReturnTarget
 page.page = 'workflow-run';
 page.workflowRunLocalId = 'loc-b-cloud';
 page.workflowRunEnvironmentId = 'env-b';
 page.workflowRunId = 'run-draft-guard';
 page.workflowReturnPage = 'home-pulls';
 page.workflowThreadReturnTarget = undefined;
 page.draftMode = true;
 const watchedCountBeforeAbort = watchedByClient.length;
 const pendingDraftOpen = page.openWorkflowThread('loc-b-cloud', 'env-b', 't-draft-abort', '');
 await new Promise(setImmediate);
 assert.equal(typeof resolvePersistDraft, 'function');
 page.selectHomeTab('sessions');
 assert.equal(page.page, 'sessions');
 resolvePersistDraft();
 await pendingDraftOpen;
 assert.equal(page.page, 'sessions', 'late persistDraft completion must not hijack back to chat');
 assert.equal(watchedByClient.length, watchedCountBeforeAbort, 'client.watch must not be called after abort');
 assert.equal(page.workflowThreadReturnTarget, undefined, 'workflowThreadReturnTarget must not be recorded on aborted open');

 // 4. Same-env draftMode open where user stays on workflow-run commits cleanly after persistDraft resolves
 page.openWorkflowRunFromPullRequest('loc-b-cloud', 'env-b', 'run-draft-ok', 'home-pulls');
 page.draftMode = true;
 resolvePersistDraft = undefined;
 const pendingDraftOk = page.openWorkflowThread('loc-b-cloud', 'env-b', 't-draft-ok', '');
 await new Promise(setImmediate);
 assert.equal(typeof resolvePersistDraft, 'function');
 resolvePersistDraft();
 await pendingDraftOk;
 assert.equal(page.page, 'chat');
 assert.equal(page.workflowThreadReturnTarget.runId, 'run-draft-ok');
 assert.equal(watchedByClient[watchedByClient.length - 1], 'loc-b-cloud:t-draft-ok');
});

test('Batch 7A Real-Device P0 Regression: WorkflowsPanel and WorkflowRunPanel use zero-arg reactive @Builders and update activeNode/activeTimeline on cold detail load', async () => {
 const workflowsPanelSource = await readFile(new URL('../entry/src/main/ets/components/WorkflowsPanel.ets', import.meta.url), 'utf8');
 const { Panel, panelSource } = await buildWorkflowRunPanelClass();

 // Static ArkUI reactivity guards: no top-level computed pass-by-value @Builder calls
 assert.ok(workflowsPanelSource.includes('this.contentBody()'));
 assert.ok(!workflowsPanelSource.includes('this.contentBody(this.computeState())'));
 assert.ok(workflowsPanelSource.includes('this.segmentedTabs()'));
 assert.ok(workflowsPanelSource.includes('this.kindFilterRow()'));
 assert.ok(workflowsPanelSource.includes('radius: Radius.full'));

 assert.ok(panelSource.includes('this.mainBody()'));
 assert.ok(!panelSource.includes('this.mainBody(this.resolveRunNode())'));
 assert.ok(panelSource.includes('this.runSummaryHeader()'));
 assert.ok(panelSource.includes('this.runTimelineSection()'));
 assert.ok(panelSource.includes('this.cancelConfirmModal()'));
 assert.ok(panelSource.includes('this.pauseCard()'));
 assert.ok(panelSource.includes('this.referencesCard()'));

 // Cold PR entry (snapshot === undefined) must populate activeNode & activeTimeline as soon as loadDetail resolves
 const coldDetail = {
  run: {
   runId: 'run-cold', workflow: 'ci', version: 1, title: 'Cold PR Run', status: 'running',
   detail: null, result: null, pauses: 0, retired: false, resumesAt: null,
   parentRunId: null, parentStep: null,
   startedAt: '2026-11-28T00:00:00Z', updatedAt: '2026-11-28T00:01:00Z', endedAt: null
  },
  steps: [
   { name: 'prep', kind: 'step', status: 'completed', attempts: 1, startedAt: '2026-11-28T00:00:00Z', endedAt: '2026-11-28T00:00:00.200Z', detail: null, result: null, said: null, thread: null, childRunId: null },
   { name: 'review', kind: 'agent', status: 'completed', attempts: 1, startedAt: '2026-11-28T00:00:01Z', endedAt: '2026-11-28T00:00:10Z', detail: null, result: { ok: true }, said: 'Looks good.', thread: null, childRunId: null }
  ],
  references: []
 };
 const coldConn = {
  ready: true,
  workflowsEnabled: true,
  generationValue: () => 1,
  canScope: () => true,
  workflowRunDetail: async () => coldDetail
 };
 const panel = makeWorkflowRunPanel(Panel, coldConn, {
  runId: 'run-cold',
  lastTargetKey: 'loc-a\0run-cold',
  snapshot: undefined
 });
 assert.equal(panel.activeNode, undefined);
 assert.equal(panel.activeTimeline, undefined);
 await panel.loadDetail(true);
 assert.equal(panel.activeNode?.run.runId, 'run-cold');
 assert.ok(panel.activeTimeline);
 assert.equal(panel.activeTimeline.feed.length, 2);

 // Round 4 P2 ArkUI reactivity: updating same kind/key reference with new steps, origin, url, or address MUST change ForEach key
 const refBase = {
  kind: 'pullRequest',
  key: 'pr:42',
  address: { projectId: 'p1', repository: 'org/repo', number: 42 },
  title: 'PR 42',
  url: 'https://github.com/org/repo/pull/42',
  state: 'open',
  origin: 'step',
  steps: ['build']
 };
 const k0 = panel.referenceItemKey(refBase, 0);
 const kSteps = panel.referenceItemKey({ ...refBase, steps: ['build', 'verify'] }, 0);
 const kOrigin = panel.referenceItemKey({ ...refBase, origin: 'trigger' }, 0);
 const kUrl = panel.referenceItemKey({ ...refBase, url: 'https://github.com/org/repo/pull/42/files' }, 0);
 const kAddr = panel.referenceItemKey({ ...refBase, address: { projectId: 'p2', repository: 'org/repo', number: 42 } }, 0);
 assert.notEqual(kSteps, k0, 'appending steps must change reference row key');
 assert.notEqual(kOrigin, k0, 'changing origin must change reference row key');
 assert.notEqual(kUrl, k0, 'changing url must change reference row key');
 assert.notEqual(kAddr, k0, 'changing address must change reference row key');
 // Round 5 P2 ArkUI: steps array boundaries must never collide on comma-containing step names
 const kCommaSingle = panel.referenceItemKey({ ...refBase, steps: ['build,verify'] }, 0);
 const kCommaSplit = panel.referenceItemKey({ ...refBase, steps: ['build', 'verify'] }, 0);
 assert.notEqual(kCommaSingle, kCommaSplit, '["build,verify"] and ["build","verify"] must produce distinct keys');
 assert.ok(panelSource.includes('this.referenceItemKey(ref, index)'));
});

test('Batch 7A Round 4 P1 #8/#9: rapid double-tap (Env B thread then Env A thread while visit(B) is pending) never watches Env B thread on Env A client', async () => {
 const workflowsSource = (await readFile(new URL('../entry/src/main/ets/protocol/Workflows.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
 const workflowsMod = await import(data(compile(workflowsSource)));
 const linkedThreadSource = (await readFile(new URL('../entry/src/main/ets/protocol/LinkedThread.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
 const linkedMod = await import(data(compile(linkedThreadSource)));
 const wireMod = await import(wireUrl);
 const projectsMod = await import(projectsUrl);

 const bindEnvMethod = source.slice(
  source.indexOf('  private bindEnvironment(): void'),
  source.indexOf('  private workspace(): WorkspaceActions')
 );
 const watchMethod = source.slice(
  source.indexOf('  private async watch('),
  source.indexOf('  private async send()')
 );
 const wfMethods = source.slice(
  source.indexOf('  private optionalRegistry()'),
  source.indexOf('  private hasEnabledEnvironment()')
 );
 const tabMethods = source.slice(
  source.indexOf('  private isRootTab()'),
  source.indexOf('  private toggleHomeSearch()')
 );
 const backMethod = source.slice(
  source.indexOf('  onBackPress()'),
  source.indexOf('  private async refreshPeerPermission()')
 );
 const leaveMethods = source.slice(
  source.indexOf('  private returnToWorkflowFromChat()'),
  source.indexOf('  private async openSideThread(')
 );
 const openScopedMethod = source.slice(
  source.indexOf('  private async openScopedThread('),
  source.indexOf('  private environmentOptions()')
 );
 const compiled = ts.transpileModule(
  'let client = initialClient;\n' +
  'const bindClient = (next) => { if (next) client = next; };\n' +
  'return class { ' +
  bindEnvMethod + '\n' +
  watchMethod + '\n' +
  wfMethods + '\n' +
  tabMethods + '\n' +
  backMethod + '\n' +
  leaveMethods + '\n' +
  openScopedMethod + ' }',
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
 ).outputText;

 const watchedByClient = [];
 const makeRealClient = (id, envId, label) => ({
  id,
  ready: true,
  workflowsEnabled: true,
  environmentLabel: label,
  draftScope: '',
  connectionPending: false,
  reconnectPending: false,
  scratchWorkspaceRoot: '',
  shell: { liveSynced: true, hasSnapshot: true, threads: [], projects: [] },
  generationValue: () => 1,
  currentEnvironmentId: () => envId,
  canScope: () => true,
  supports: () => false,
  linkedEnvironmentsEnabled: () => false,
  peerLinkNamesSnapshot: () => [],
  peerLinkLabel: () => '',
  watch: async (tid) => { watchedByClient.push(id + ':' + tid); }
 });
 const clientA = makeRealClient('loc-a', 'env-a', 'Mac A');
 clientA.shell.projects = [{ id: 'PA', label: 'Proj A', workspaceRoot: '/a' }];
 clientA.shell.threads = [{ id: 'A-only', projectId: 'PA', title: 'Thread A', updatedAt: '2026-11-28T00:01:00Z' }];
 const clientB = makeRealClient('loc-b', 'env-b', 'Mac B');
 clientB.shell.projects = [{ id: 'PB', label: 'Proj B', workspaceRoot: '/b' }];
 clientB.shell.threads = [{ id: 'B-only', projectId: 'PB', title: 'Thread B', updatedAt: '2026-11-28T00:01:00Z' }];

 const Page = new Function(
  'initialClient',
  'applyWorkflowRunsUpdate',
  'isWorkflowAccessDeniedOrDisabledError',
  'isWorkflowDisabledError',
  'workflowNeedsYouCount',
  'parseWorkflowCounts',
  'parseWorkflowRunsUpdate',
  'workflowReferenceIssue',
  'workflowReferencePullRequest',
  'workflowReferenceThreadId',
  'workflowSafeWebUrl',
  'isIssueAuthorizationError',
  'isIssueUnavailableError',
  'issueSafeWebUrl',
  'setHomeReviewSubTab',
  'resolveLinkedThreadOpen',
  'optionalRecord',
  'emptyWorkMap',
  'emptyLiveThinkingRow',
  'emptyFloatingCapsule',
  'attachPendingSubagentRequests',
  'buildProjectGroups',
  'workspacePrefs',
  'scopedProjectView',
  'scopedThreadView',
  'samePath',
  'AttachmentPicker',
  compiled
 )(
  clientA,
  workflowsMod.applyWorkflowRunsUpdate,
  workflowsMod.isWorkflowAccessDeniedOrDisabledError,
  workflowsMod.isWorkflowDisabledError,
  workflowsMod.workflowNeedsYouCount,
  workflowsMod.parseWorkflowCounts,
  workflowsMod.parseWorkflowRunsUpdate,
  workflowsMod.workflowReferenceIssue,
  workflowsMod.workflowReferencePullRequest,
  workflowsMod.workflowReferenceThreadId,
  workflowsMod.workflowSafeWebUrl,
  () => false,
  () => false,
  () => null,
  async () => {},
  linkedMod.resolveLinkedThreadOpen,
  wireMod.optionalRecord,
  emptyWorkMap,
  emptyLiveThinkingRow,
  () => ({}),
  attachPendingSubagentRequests,
  projectsMod.buildProjectGroups,
  { projectGroupingMode: 'flat' },
  projectsMod.scopedProjectView,
  projectsMod.scopedThreadView,
  projectsMod.samePath,
  class {
   constructor(owner) { this.owner = owner; }
   belongsTo(c) { return this.owner === c; }
   canRetry() { return false; }
  }
 );

 let page;
 const registry = {
  directory: {
   selectedLocalId: 'loc-a',
   entries: [
    { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', base: 'https://a.test', enabled: true, deleting: false },
    { localId: 'loc-b', environmentId: 'env-b', label: 'Mac B', base: 'https://b.test', enabled: true, deleting: false }
   ]
  },
  clients: new Map([['loc-a', clientA], ['loc-b', clientB]]),
  entryVisible: () => true,
  select: async (id) => {
   registry.directory.selectedLocalId = id;
   page.bindEnvironment();
  }
 };

 let resolveVisitB;
 let resolveVisitA;
 page = makeWorkflowPage(Page, registry, {
  page: 'workflow-run',
  workflowRunLocalId: 'loc-a',
  workflowRunEnvironmentId: 'env-a',
  workflowRunId: 'run-race',
  workflowReturnPage: 'workflows',
  environmentEntries: registry.directory.entries,
  scopedThreads: [
   { localId: 'loc-b', id: 'B-only', projectId: 'PB', label: 'Thread B', projectLabel: 'Proj B' },
   { localId: 'loc-a', id: 'A-only', projectId: 'PA', label: 'Thread A', projectLabel: 'Proj A' }
  ],
  pickers: new Map(),
  picker: { canRetry: () => false },
  textDrafts: new Map(),
  contextDrafts: new Map(),
  draftContext: [],
  prompt: '',
  source: { update() {} },
  savingShare: false,
  clearInlineMention: () => {},
  draftKey: () => page.selectedLocalId + '\nT:' + page.threadId,
  syncProjectFilter: () => {},
  ensureBrowserPreviewWatch: () => {},
  refreshFloatingCapsule: () => {},
  resolveActiveModel: () => {},
  currentWorkspace: () => undefined,
  rememberProject: () => {},
  incomingPairing: () => {},
  persistDraft: async () => {},
  workspace: () => ({
   visit: (thread) => new Promise((resolve) => {
    if (thread.id === 'B-only') resolveVisitB = resolve;
    else resolveVisitA = resolve;
   })
  }),
  watch: Page.prototype.watch,
  bindEnvironment: Page.prototype.bindEnvironment
 });

 // Tap 1: open B-only (selects loc-b, pauses in visit(B-only))
 const tapB = page.openWorkflowThread('loc-a', 'env-a', 'B-only', 'env-b');
 await new Promise(setImmediate);
 assert.equal(typeof resolveVisitB, 'function');
 assert.equal(page.selectedLocalId, 'loc-b');

 // Tap 2 before visit(B-only) resolves: open A-only (selects loc-a, claims a newer epoch)
 const tapA = page.openWorkflowThread('loc-a', 'env-a', 'A-only', '');
 await new Promise(setImmediate);
 assert.equal(typeof resolveVisitA, 'function');
 assert.equal(page.selectedLocalId, 'loc-a');

 // Now resolve Tap 1's stale visit(B-only) FIRST -> MUST be ignored, NEVER calling loc-a:B-only or setting projectId='PB'!
 resolveVisitB();
 await tapB;
 assert.deepEqual(watchedByClient, [], 'stale Tap 1 must never watch B-only against loc-a');
 assert.notEqual(page.projectId, 'PB');
 assert.equal(page.page, 'workflow-run');

 // Resolve Tap 2's visit(A-only) -> cleanly opens A-only on loc-a with projectId='PA'
 resolveVisitA();
 await tapA;
 assert.equal(page.page, 'chat');
 assert.equal(page.selectedLocalId, 'loc-a');
 assert.equal(page.projectId, 'PA');
 assert.deepEqual(watchedByClient, ['loc-a:A-only']);
});

test('Batch 7A Round 4 P1 #2: detail Forbidden/disabled immediately clears parent list snapshot & badge before backing out, and pure disabled triggers refreshPeerAccess', async () => {
 const { Panel } = await buildWorkflowRunPanelClass();
 const { Page } = await buildWorkflowIntegrationClass();
 let refreshAccessCalls = 0;
 let refreshPeerCalls = 0;
 let unsubCalls = 0;
 let subCalls = 0;
 let frameCb;
 const sampleRun = {
  runId: 'run-a', workflow: 'deploy', version: 1, title: 'Deploy Prod', status: 'paused',
  detail: 'rate limited', result: null, pauses: 1, retired: false, resumesAt: null,
  parentRunId: null, parentStep: null,
  startedAt: '2026-11-28T00:00:00Z', updatedAt: '2026-11-28T00:01:00Z', endedAt: null
 };
 const sampleQuestion = {
  runId: 'run-a', name: 'approve', request: { title: 'Ship?', choices: ['Approve'] },
  askedAt: '2026-11-28T00:01:00Z', thread: null
 };
 const sampleDetail = { run: sampleRun, steps: [], references: [] };
 let resumeErr = new Error('Forbidden');
 let cancelErr = new Error('Workflows are off on this server.');
 let answerErr = new Error('Workflows are off on this server.');
 let detailErr = new Error('Workflows are off on this server.');
 const clientA = {
  ready: true,
  workflowsEnabled: true,
  environmentLabel: 'Mac A',
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  canScope: () => true,
  linkedEnvironmentsEnabled: () => false,
  peerLinkNamesSnapshot: () => [],
  peerLinkLabel: () => '',
  refreshSessionAccess: () => new Promise(() => { refreshAccessCalls += 1; }),
  refreshPeerAccess: () => new Promise(() => { refreshPeerCalls += 1; }),
  workflowCounts: async () => ({ needsYou: 2, active: 2, total: 2 }),
  subscribeWorkflows: (cb) => {
   subCalls += 1;
   frameCb = cb;
   return () => { unsubCalls += 1; };
  },
  resumeWorkflowRun: async () => { throw resumeErr; },
  cancelWorkflowRun: async () => { throw cancelErr; },
  answerWorkflowQuestion: async () => { throw answerErr; },
  workflowRunDetail: async () => { throw detailErr; }
 };
 const registry = { clients: new Map([['loc-a', clientA]]), select: async () => {} };
 const page = makeWorkflowPage(Page, registry, {
  page: 'workflows',
  environmentEntries: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }]
 });

 // Populate parent list with Deploy Prod + badge = 2 (1 paused + 1 open question)
 page.syncWorkflowsLifecycle();
 frameCb({ workflows: [], runs: [sampleRun], questions: [sampleQuestion] });
 assert.equal(page.workflowEntries[0].snapshot.runs.length, 1);
 assert.equal(page.workflowBadgeCount, 2);

 // Enter detail, wire onAccessDeniedOrDisabled -> page.handleWorkflowAccessOrOffError
 page.openWorkflowRun('loc-a', 'env-a', 'run-a', 'workflows');
 const panel = makeWorkflowRunPanel(Panel, clientA, {
  detail: sampleDetail,
  activeNode: { run: sampleRun, children: [], questions: [sampleQuestion] },
  onAccessDeniedOrDisabled: (localId, sourceClient, clientGen, err) =>
   page.handleWorkflowAccessOrOffError(localId, sourceClient, clientGen, err)
 });

 // Trigger Forbidden on resumeRun while refreshSessionAccess stays pending, then immediately leave back to list!
 await panel.resumeRun('run-a');
 assert.equal(panel.detail, undefined);
 assert.equal(panel.accessRevoked, true);
 assert.equal(unsubCalls, 1);
 page.leaveWorkflowRun();
 page.syncWorkflowsLifecycle();
 assert.equal(page.page, 'workflows');
 assert.equal(page.workflowSnapshots.has('loc-a'), false, 'parent snapshot must be cleared immediately');
 assert.equal(page.workflowEntries[0].snapshot, undefined, 'returning to list must not show stale Deploy Prod');
 assert.equal(page.workflowCountsCache.has('loc-a'), false);
 assert.equal(page.workflowBadgeCount, 0, 'badge must drop to 0 immediately');
 assert.equal(subCalls, 1, 'must not immediately resubscribe on stale local scope before refresh settles');

 // Pure disabledError on cancelRun, submitQuestionAnswer, resumeRun, and loadDetail must trigger refreshPeerAccess
 const peerBefore = refreshPeerCalls;
 for (const mode of ['resume', 'cancel', 'answer', 'detail']) {
  resumeErr = new Error('Workflows are off on this server.');
  const p2 = makeWorkflowRunPanel(Panel, clientA, {
   detail: sampleDetail,
   activeNode: { run: sampleRun, children: [], questions: [sampleQuestion] },
   onAccessDeniedOrDisabled: () => {}
  });
  if (mode === 'resume') await p2.resumeRun('run-a');
  else if (mode === 'cancel') await p2.cancelRun('run-a');
  else if (mode === 'answer') await p2.submitQuestionAnswer(sampleQuestion, { value: 'Approve', description: null, requireReason: false });
  else await p2.loadDetail(true);
  assert.equal(p2.accessRevoked, true);
  assert.equal(p2.accessRevokedDisabled, true);
 }
 assert.equal(refreshPeerCalls, peerBefore + 4, 'all 4 pure disabledError paths must trigger refreshPeerAccess');
});

test('Batch 7A Round 5 P1 #8/#9 & P1 #2: queued select(B) cannot overwrite unscoped tap on A, and post-unmount Forbidden on all 4 RPCs still clears parent list & badge', async () => {
 // Part 1: Queued select(B) vs unscoped tap on A
 const workflowsSource = (await readFile(new URL('../entry/src/main/ets/protocol/Workflows.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
 const workflowsMod = await import(data(compile(workflowsSource)));
 const linkedThreadSource = (await readFile(new URL('../entry/src/main/ets/protocol/LinkedThread.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
 const linkedMod = await import(data(compile(linkedThreadSource)));
 const wireMod = await import(wireUrl);
 const projectsMod = await import(projectsUrl);

 const bindEnvMethod = source.slice(
  source.indexOf('  private bindEnvironment(): void'),
  source.indexOf('  private workspace(): WorkspaceActions')
 );
 const watchMethod = source.slice(
  source.indexOf('  private async watch('),
  source.indexOf('  private async send()')
 );
 const wfMethods = source.slice(
  source.indexOf('  private optionalRegistry()'),
  source.indexOf('  private hasEnabledEnvironment()')
 );
 const tabMethods = source.slice(
  source.indexOf('  private isRootTab()'),
  source.indexOf('  private toggleHomeSearch()')
 );
 const backMethod = source.slice(
  source.indexOf('  onBackPress()'),
  source.indexOf('  private async refreshPeerPermission()')
 );
 const leaveMethods = source.slice(
  source.indexOf('  private returnToWorkflowFromChat()'),
  source.indexOf('  private async openSideThread(')
 );
 const openScopedMethod = source.slice(
  source.indexOf('  private async openScopedThread('),
  source.indexOf('  private environmentOptions()')
 );
 const compiled = ts.transpileModule(
  'let client = initialClient;\n' +
  'const bindClient = (next) => { if (next) client = next; };\n' +
  'return class { ' +
  bindEnvMethod + '\n' +
  watchMethod + '\n' +
  wfMethods + '\n' +
  tabMethods + '\n' +
  backMethod + '\n' +
  leaveMethods + '\n' +
  openScopedMethod + ' }',
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
 ).outputText;

 const watched = [];
 const makeRealClient = (id, envId, label) => ({
  id,
  ready: true,
  workflowsEnabled: true,
  environmentLabel: label,
  draftScope: '',
  connectionPending: false,
  reconnectPending: false,
  scratchWorkspaceRoot: '',
  shell: { liveSynced: true, hasSnapshot: true, threads: [], projects: [] },
  generationValue: () => 1,
  currentEnvironmentId: () => envId,
  canScope: () => true,
  supports: () => false,
  linkedEnvironmentsEnabled: () => false,
  peerLinkNamesSnapshot: () => [],
  peerLinkLabel: () => '',
  watch: async (tid) => { watched.push(id + ':' + tid); }
 });
 const clientA = makeRealClient('loc-a', 'env-a', 'Mac A');
 const clientB = makeRealClient('loc-b', 'env-b', 'Mac B');
 const Page = new Function(
  'initialClient',
  'applyWorkflowRunsUpdate',
  'isWorkflowAccessDeniedOrDisabledError',
  'isWorkflowDisabledError',
  'workflowNeedsYouCount',
  'parseWorkflowCounts',
  'parseWorkflowRunsUpdate',
  'workflowReferenceIssue',
  'workflowReferencePullRequest',
  'workflowReferenceThreadId',
  'workflowSafeWebUrl',
  'isIssueAuthorizationError',
  'isIssueUnavailableError',
  'issueSafeWebUrl',
  'setHomeReviewSubTab',
  'resolveLinkedThreadOpen',
  'optionalRecord',
  'emptyWorkMap',
  'emptyLiveThinkingRow',
  'emptyFloatingCapsule',
  'attachPendingSubagentRequests',
  'buildProjectGroups',
  'workspacePrefs',
  'scopedProjectView',
  'scopedThreadView',
  'samePath',
  'AttachmentPicker',
  compiled
 )(
  clientA,
  workflowsMod.applyWorkflowRunsUpdate,
  workflowsMod.isWorkflowAccessDeniedOrDisabledError,
  workflowsMod.isWorkflowDisabledError,
  workflowsMod.workflowNeedsYouCount,
  workflowsMod.parseWorkflowCounts,
  workflowsMod.parseWorkflowRunsUpdate,
  workflowsMod.workflowReferenceIssue,
  workflowsMod.workflowReferencePullRequest,
  workflowsMod.workflowReferenceThreadId,
  workflowsMod.workflowSafeWebUrl,
  () => false,
  () => false,
  () => null,
  async () => {},
  linkedMod.resolveLinkedThreadOpen,
  wireMod.optionalRecord,
  emptyWorkMap,
  emptyLiveThinkingRow,
  () => ({}),
  attachPendingSubagentRequests,
  projectsMod.buildProjectGroups,
  { projectGroupingMode: 'flat' },
  projectsMod.scopedProjectView,
  projectsMod.scopedThreadView,
  projectsMod.samePath,
  class {
   constructor(owner) { this.owner = owner; }
   belongsTo(c) { return this.owner === c; }
   canRetry() { return false; }
  }
 );

 let page;
 let writeQueue = Promise.resolve();
 let releaseFirstSelect;
 let firstSelectHeld = true;
 const registry = {
  directory: {
   selectedLocalId: 'loc-a',
   entries: [
    { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', base: 'https://a.test', enabled: true, deleting: false },
    { localId: 'loc-b', environmentId: 'env-b', label: 'Mac B', base: 'https://b.test', enabled: true, deleting: false }
   ]
  },
  clients: new Map([['loc-a', clientA], ['loc-b', clientB]]),
  entryVisible: () => true,
  select: (id) => {
   const task = writeQueue.then(async () => {
    if (firstSelectHeld && id === 'loc-b') {
     firstSelectHeld = false;
     await new Promise((resolve) => { releaseFirstSelect = resolve; });
    }
    if (registry.directory.selectedLocalId === id) return;
    registry.directory.selectedLocalId = id;
    page.bindEnvironment();
   });
   writeQueue = task.catch(() => {});
   return task;
  }
 };

 page = makeWorkflowPage(Page, registry, {
  page: 'workflow-run',
  workflowRunLocalId: 'loc-a',
  workflowRunEnvironmentId: 'env-a',
  workflowRunId: 'run-q',
  workflowReturnPage: 'workflows',
  environmentEntries: registry.directory.entries,
  scopedThreads: [],
  pickers: new Map(),
  picker: { canRetry: () => false },
  textDrafts: new Map(),
  contextDrafts: new Map(),
  draftContext: [],
  prompt: '',
  source: { update() {} },
  savingShare: false,
  clearInlineMention: () => {},
  draftKey: () => page.selectedLocalId + '\nT:' + page.threadId,
  syncProjectFilter: () => {},
  ensureBrowserPreviewWatch: () => {},
  refreshFloatingCapsule: () => {},
  resolveActiveModel: () => {},
  currentWorkspace: () => undefined,
  rememberProject: () => {},
  incomingPairing: () => {},
  persistDraft: async () => {},
  workspace: () => ({ visit: async () => {} }),
  watch: Page.prototype.watch,
  bindEnvironment: Page.prototype.bindEnvironment
 });

 // Tap 1: unscoped B -> pauses inside serialized registry.select('loc-b')
 const tapB = page.openWorkflowThread('loc-a', 'env-a', 't-b-unscoped', 'env-b');
 await new Promise(setImmediate);
 assert.equal(typeof releaseFirstSelect, 'function');

 // Tap 2: unscoped A -> MUST still queue select('loc-a') behind select('loc-b')!
 const tapA = page.openWorkflowThread('loc-a', 'env-a', 't-a-unscoped', '');
 await new Promise(setImmediate);
 assert.deepEqual(watched, [], 'Tap 2 must wait behind queued select(B) instead of racing ahead');

 releaseFirstSelect();
 await Promise.all([tapB, tapA]);
 assert.equal(page.selectedLocalId, 'loc-a');
 assert.equal(page.page, 'chat');
 assert.equal(page.threadId, 't-a-unscoped');
 assert.deepEqual(watched, ['loc-a:t-a-unscoped']);

 // Part 2: Back out to list (unmounting WorkflowRunPanel -> alive=false) BEFORE in-flight Forbidden returns on all 4 RPCs
 const { Panel } = await buildWorkflowRunPanelClass();
 const { Page: WfPage } = await buildWorkflowIntegrationClass();
 const sampleRun = {
  runId: 'run-a', workflow: 'deploy', version: 1, title: 'Deploy Prod', status: 'paused',
  detail: 'paused', result: null, pauses: 1, retired: false, resumesAt: null,
  parentRunId: null, parentStep: null,
  startedAt: '2026-11-28T00:00:00Z', updatedAt: '2026-11-28T00:01:00Z', endedAt: null
 };
 const sampleQuestion = {
  runId: 'run-a', name: 'approve', request: { title: 'Ship?', choices: ['Approve'] },
  askedAt: '2026-11-28T00:01:00Z', thread: null
 };
 for (const rpcKind of ['detail', 'answer', 'resume', 'cancel']) {
  let gen = 1;
  let unsubCount = 0;
  let refreshAccessCount = 0;
  let frameCb;
  let rejectRpc;
  const conn = {
   ready: true,
   workflowsEnabled: true,
   environmentLabel: 'Mac A',
   generationValue: () => gen,
   currentEnvironmentId: () => 'env-a',
   canScope: () => true,
   linkedEnvironmentsEnabled: () => false,
   peerLinkNamesSnapshot: () => [],
   peerLinkLabel: () => '',
   refreshSessionAccess: () => new Promise(() => { refreshAccessCount += 1; }),
   refreshPeerAccess: async () => {},
   workflowCounts: async () => ({ needsYou: 2, active: 2, total: 2 }),
   subscribeWorkflows: (cb) => {
    frameCb = cb;
    return () => { unsubCount += 1; };
   },
   workflowRunDetail: () => new Promise((_res, rej) => { rejectRpc = rej; }),
   answerWorkflowQuestion: () => new Promise((_res, rej) => { rejectRpc = rej; }),
   resumeWorkflowRun: () => new Promise((_res, rej) => { rejectRpc = rej; }),
   cancelWorkflowRun: () => new Promise((_res, rej) => { rejectRpc = rej; })
  };
  const wfRegistry = { clients: new Map([['loc-a', conn]]), select: async () => {} };
  const wfPage = makeWorkflowPage(WfPage, wfRegistry, {
   page: 'workflows',
   environmentEntries: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }]
  });
  wfPage.syncWorkflowsLifecycle();
  frameCb({ workflows: [], runs: [sampleRun], questions: [sampleQuestion] });
  assert.equal(wfPage.workflowBadgeCount, 2);

  wfPage.openWorkflowRun('loc-a', 'env-a', 'run-a', 'workflows');
  const detailPanel = makeWorkflowRunPanel(Panel, conn, {
   onAccessDeniedOrDisabled: (localId, sourceClient, clientGen, err) =>
    wfPage.handleWorkflowAccessOrOffError(localId, sourceClient, clientGen, err)
  });

  const pending = rpcKind === 'detail'
   ? detailPanel.loadDetail(true)
   : rpcKind === 'answer'
    ? detailPanel.submitQuestionAnswer(sampleQuestion, { value: 'Approve', description: null, requireReason: false })
    : rpcKind === 'resume'
     ? detailPanel.resumeRun('run-a')
     : detailPanel.cancelRun('run-a');

  // Leave back to list & unmount WorkflowRunPanel BEFORE server returns Forbidden!
  wfPage.leaveWorkflowRun();
  detailPanel.aboutToDisappear();
  assert.equal(detailPanel.alive, false);

  rejectRpc(new Error('Forbidden'));
  await pending;

  assert.equal(wfPage.workflowSnapshots.has('loc-a'), false, `${rpcKind}: parent snapshot cleared after unmount`);
  assert.equal(wfPage.workflowEntries[0].snapshot, undefined, `${rpcKind}: list entry snapshot cleared after unmount`);
  assert.equal(wfPage.workflowBadgeCount, 0, `${rpcKind}: badge dropped to 0 after unmount`);
  assert.equal(unsubCount, 1, `${rpcKind}: active list subscription stopped after unmount`);
  assert.ok(refreshAccessCount >= 1, `${rpcKind}: session access refresh triggered after unmount`);
 }

 // Stale generation Forbidden after reconnect must NOT clear the fresh generation's snapshot/badge
 let gen2 = 1;
 let rejectStale;
 let staleFrameCb;
 const conn2 = {
  ready: true,
  workflowsEnabled: true,
  environmentLabel: 'Mac A',
  generationValue: () => gen2,
  currentEnvironmentId: () => 'env-a',
  canScope: () => true,
  linkedEnvironmentsEnabled: () => false,
  peerLinkNamesSnapshot: () => [],
  peerLinkLabel: () => '',
  refreshSessionAccess: async () => {},
  subscribeWorkflows: (cb) => { staleFrameCb = cb; return () => {}; },
  workflowRunDetail: () => new Promise((_res, rej) => { rejectStale = rej; })
 };
 const reg2 = { clients: new Map([['loc-a', conn2]]), select: async () => {} };
 const page2 = makeWorkflowPage(WfPage, reg2, {
  page: 'workflows',
  environmentEntries: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }]
 });
 page2.syncWorkflowsLifecycle();
 staleFrameCb({ workflows: [], runs: [sampleRun], questions: [sampleQuestion] });
 const panel2 = makeWorkflowRunPanel(Panel, conn2, {
  onAccessDeniedOrDisabled: (localId, sourceClient, clientGen, err) =>
   page2.handleWorkflowAccessOrOffError(localId, sourceClient, clientGen, err)
 });
 const stalePending = panel2.loadDetail(true);
 // Connection reconnects with generation 2 before gen-1 Forbidden returns
 gen2 = 2;
 panel2.aboutToDisappear();
 rejectStale(new Error('Forbidden'));
 await stalePending;
 assert.equal(page2.workflowSnapshots.has('loc-a'), true, 'stale gen-1 Forbidden must not clear gen-2 snapshot');
 assert.equal(page2.workflowBadgeCount, 2);
});

async function buildIssueDetailPanelClass() {
 const panelSource = await readFile(new URL('../entry/src/main/ets/components/IssueDetailPanel.ets', import.meta.url), 'utf8');
 const issuesSource = (await readFile(new URL('../entry/src/main/ets/protocol/Issues.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
 const issuesMod = await import(data(compile(issuesSource)));
 const workflowsSource = (await readFile(new URL('../entry/src/main/ets/protocol/Workflows.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
 const workflowsMod = await import(data(compile(workflowsSource)));
 const wireMod = await import(wireUrl);
 const projectsMod = await import(projectsUrl);

 const helperSlice = panelSource.slice(
  panelSource.indexOf('const MAX_RETAINED_DRAFTS'),
  panelSource.indexOf('@Component\nexport struct IssueDetailPanel')
 ).replace(/\bexport\s+class\s+/g, 'class ').replace(/\bexport\s+interface\s+/g, 'interface ');
 const methodsSlice = panelSource.slice(
  panelSource.indexOf('  aboutToAppear(): void'),
  panelSource.indexOf('  @Builder\n')
 );
 const compiled = ts.transpileModule(
  helperSlice + '\nreturn { Panel: class { ' + methodsSlice + ' }, IssueDetailPanelController, retainedCommentDrafts, retainedCommentAudienceDrafts, retainedEditDrafts };',
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
 ).outputText;

 const built = new Function(
  'ISSUE_COMMENT_MAX_BODY',
  'ISSUE_CREATE_MAX_BODY',
  'ISSUE_CREATE_MAX_TITLE',
  'ISSUE_REACTION_CONTENTS',
  'isGitHostIssueTracker',
  'isIssueAuthorizationError',
  'isIssueUnavailableError',
  'issueAgentPrompt',
  'issueAgentTaskOptions',
  'issueAssigneesAfterPicks',
  'issueErrorMessage',
  'issueEventSentence',
  'issueLabelsAfterPicks',
  'issueReactionEmoji',
  'issueSafeWebUrl',
  'issueSessionIdentityKey',
  'issueSessionPrincipalKey',
  'issueStatusPresentation',
  'issueWriteAccess',
  'mergeIssueComments',
  'optionalRecord',
  'relativeTime',
  'allWorkflowRunNodes',
  'groupWorkflowRuns',
  'isWorkflowAuthorizationError',
  'parseWorkflowRunsAbout',
  'readWorkflowQuestion',
  'workflowRunsAboutPayload',
  'workflowRunState',
  compiled
 )(
  issuesMod.ISSUE_COMMENT_MAX_BODY,
  issuesMod.ISSUE_CREATE_MAX_BODY,
  issuesMod.ISSUE_CREATE_MAX_TITLE,
  issuesMod.ISSUE_REACTION_CONTENTS,
  issuesMod.isGitHostIssueTracker,
  issuesMod.isIssueAuthorizationError,
  issuesMod.isIssueUnavailableError,
  issuesMod.issueAgentPrompt,
  issuesMod.issueAgentTaskOptions,
  issuesMod.issueAssigneesAfterPicks,
  issuesMod.issueErrorMessage,
  issuesMod.issueEventSentence,
  issuesMod.issueLabelsAfterPicks,
  issuesMod.issueReactionEmoji,
  issuesMod.issueSafeWebUrl,
  issuesMod.issueSessionIdentityKey,
  issuesMod.issueSessionPrincipalKey,
  issuesMod.issueStatusPresentation,
  issuesMod.issueWriteAccess,
  issuesMod.mergeIssueComments,
  wireMod.optionalRecord,
  projectsMod.relativeTime,
  workflowsMod.allWorkflowRunNodes,
  workflowsMod.groupWorkflowRuns,
  workflowsMod.isWorkflowAuthorizationError,
  workflowsMod.parseWorkflowRunsAbout,
  workflowsMod.readWorkflowQuestion,
  workflowsMod.workflowRunsAboutPayload,
  workflowsMod.workflowRunState
 );
 return { ...built, issuesMod, wireMod, panelSource };
}

function makeIssueDetailPanel(Panel, connection, overrides = {}) {
 const panel = Object.assign(new Panel(), {
  connection,
  controller: undefined,
  foreground: true,
  localId: 'loc-a',
  environmentId: 'env-a',
  environmentLabel: 'Mac A',
  projectId: 'proj-1',
  tracker: 'github',
  host: 'github.com',
  scope: 'org/repo',
  issueKey: '42',
  initialSummary: undefined,
  initialSummaryOwner: undefined,
  refreshTick: 0,
  onBack: () => {},
  onStatus: () => {},
  onCopy: () => {},
  onOpenExternalLink: () => {},
  onStartAgentTask: () => {},
  onOpenWorkflowRun: () => {},
  onOpenThread: () => {},
  onOpenPullRequest: () => {},
  onOpenIssueRef: () => {},
  onRefreshList: () => {},
  onAccessDeniedOrDisabled: () => {},
  detail: undefined,
  summary: undefined,
  loading: false,
  error: '',
  accessRevoked: false,
  accessRevokedReason: '',
  mutationError: '',
  mutationNotice: '',
  olderCommentsLoading: false,
  olderCommentsError: '',
  comments: [],
  commentsCursor: null,
  timelineItems: [],
  activeAccess: { blocked: '', comment: false, edit: false, labels: false, assignees: false, react: false, states: [] },
  activeStatus: { label: 'Open', tone: 'success', closedNotPlanned: false },
  agentOptions: [],
  linkedThreads: [],
  aboutWorkflowRuns: [],
  displayTitleText: '',
  displayKeyText: '',
  displayAuthorText: '',
  displayTimeText: '',
  topBarSubtitle: '',
  safeWebUrl: '',
  isOffline: false,
  environmentMismatch: false,
  issuesUnsupported: false,
  canReadIssues: false,
  permissionDenied: false,
  permissionPending: false,
  showCommentComposer: false,
  showLinkedThreadsCard: false,
  showWorkflowRunsCard: false,
  activeLabels: [],
  activeAssignees: [],
  activeLinkedPrs: [],
  issueReactionItems: [],
  issueReactionChoices: [],
  hasIssueReactionsSection: false,
  stateSubmitting: false,
  editingOpen: false,
  editTitle: '',
  editBody: '',
  editSubmitting: false,
  editError: '',
  pickerMode: '',
  pickerQuery: '',
  pickerLoading: false,
  pickerError: '',
  pickerSubmitting: false,
  pickerTruncated: false,
  pickerAssigneeServerSearch: false,
  labelCandidateRows: [],
  assigneeCandidateRows: [],
  reactBusyKey: '',
  addReactionOpenTarget: '',
  commentBody: '',
  commentAudience: 'internal',
  commentSubmitting: false,
  nowMs: Date.now(),
  nowMinute: Math.floor(Date.now() / 60000),
  alive: true,
  boundBackHandler: undefined,
  lastTargetKey: '',
  lastClientGen: -1,
  lastLoadClient: undefined,
  lastLoadEnvId: '',
  lastLoadSessionRef: undefined,
  lastLoadSessionSig: '',
  detailOwnerClient: undefined,
  detailOwnerGen: -1,
  detailOwnerEnvId: '',
  detailOwnerTargetKey: '',
  detailOwnerSessionRef: undefined,
  detailOwnerSessionSig: '',
  summaryOwnerClient: undefined,
  summaryOwnerGen: -1,
  summaryOwnerEnvId: '',
  summaryOwnerTargetKey: '',
  summaryOwnerSessionRef: undefined,
  summaryOwnerSessionSig: '',
  loadedOlderComments: [],
  olderCommentsAnchorId: '',
  activeDraftClient: undefined,
  activeDraftGen: -1,
  activeDraftEnvId: '',
  activeDraftSessionRef: undefined,
  activeDraftPrincipalKey: '',
  activeDraftSessionSig: '',
  localEditDraft: undefined,
  loadSeq: 0,
  olderCommentsSeq: 0,
  linkedThreadsSeq: 0,
  linkedThreadsOwnerClient: undefined,
  linkedThreadsOwnerGen: -1,
  linkedThreadsOwnerEnvId: '',
  linkedThreadsOwnerTargetKey: '',
  linkedThreadsOwnerSessionRef: undefined,
  linkedThreadsOwnerSessionSig: '',
  aboutWorkflowSeq: 0,
  aboutWorkflowLoadedKey: '',
  aboutWorkflowOwnerSessionRef: undefined,
  candidatesSeq: 0,
  candidateSearchTimer: -1,
  clockTimer: -1,
  unsubscribeLinkedThreads: undefined,
  subscribedLinkedClient: undefined,
  subscribedLinkedGen: -1,
  subscribedLinkedEnvId: '',
  subscribedLinkedSessionRef: undefined,
  subscribedLinkedSessionSig: '',
  loadedLabelCandidates: [],
  loadedAssigneeCandidates: [],
  knownAssigneeCandidates: new Map(),
  selectedLabelSet: new Set(),
  selectedAssigneeSet: new Set(),
  ...overrides
 });
 if (
  !Object.prototype.hasOwnProperty.call(overrides, 'activeDraftClient') &&
  !Object.prototype.hasOwnProperty.call(overrides, 'activeDraftSessionRef') &&
  !Object.prototype.hasOwnProperty.call(overrides, 'activeDraftPrincipalKey')
 ) {
  panel.recordActiveDraftOwner(connection);
 }
 if (
  overrides.detail !== undefined &&
  connection !== undefined &&
  !Object.prototype.hasOwnProperty.call(overrides, 'detailOwnerClient')
 ) {
  const gen = typeof connection.generationValue === 'function' ? connection.generationValue() : 1;
  const envId = panel.liveEnvironmentId(connection);
  const targetKey = panel.issueTargetKey();
  const sessionRef = connection.sessionAccess;
  const sessionSig = panel.sessionSignature(connection);
  panel.detailOwnerClient = connection;
  panel.detailOwnerGen = gen;
  panel.detailOwnerEnvId = envId;
  panel.detailOwnerTargetKey = targetKey;
  panel.detailOwnerSessionRef = sessionRef;
  panel.detailOwnerSessionSig = sessionSig;
  panel.lastClientGen = gen;
  panel.lastLoadClient = connection;
  panel.lastLoadEnvId = envId;
  panel.lastLoadSessionRef = sessionRef;
  panel.lastLoadSessionSig = sessionSig;
 }
 return panel;
}

async function buildIssuesPanelClass(options = {}) {
 const panelSource = await readFile(new URL('../entry/src/main/ets/components/IssuesPanel.ets', import.meta.url), 'utf8');
 const issuesSource = (await readFile(new URL('../entry/src/main/ets/protocol/Issues.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
 const issuesMod = await import(data(compile(issuesSource)));
 const wireMod = await import(wireUrl);
 const r5Mod = await import(r5Url);
 const projectsMod = await import(projectsUrl);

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
 const compiled = ts.transpileModule(
  controllerSlice + '\n' + helperSlice + '\nreturn { Panel: class { ' + methodsSlice + ' }, IssuesPanelController };',
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
 ).outputText;

 const savedViewsStore = [];
 const { Panel, IssuesPanelController } = new Function(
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
  'subscribeWorkspacePrefs',
  compiled
 )(
  issuesMod.filterIssueEntriesFallback,
  issuesMod.findIssueSavedViewLabelOwners,
  issuesMod.hasIssueCursors,
  issuesMod.isIssueAuthorizationError,
  issuesMod.isIssueUnavailableError,
  issuesMod.isSystemGeneratedSavedViewName,
  issuesMod.ISSUE_CREATE_MAX_BODY,
  issuesMod.ISSUE_CREATE_MAX_TITLE,
  issuesMod.ISSUE_LIST_DEFAULT_LIMIT,
  issuesMod.ISSUE_LIST_MAX_LABELS,
  issuesMod.ISSUE_SAVED_VIEW_MAX_NAME,
  issuesMod.issueAssigneesAfterPicks,
  issuesMod.issueDisplayScopeKey,
  issuesMod.issueErrorMessage,
  issuesMod.issueRowIdentity,
  issuesMod.issueSafeWebUrl,
  issuesMod.issueSavedViewMatches,
  issuesMod.issueSessionIdentityKey,
  issuesMod.issueSessionPrincipalKey,
  issuesMod.issueStatusPresentation,
  issuesMod.mergeIssueCandidates,
  issuesMod.mergeIssueEntries,
  issuesMod.tagIssueEntries,
  projectsMod.relativeTime,
  r5Mod.pullRequestProjectChoices,
  wireMod.configEnvironmentId,
  options.deleteIssueSavedView ?? (async (id) => savedViewsStore.filter((v) => v.id !== id)),
  options.localIssueSavedViews ?? (() => savedViewsStore.slice()),
  options.pruneIssueSavedViews ?? (async (keep) => savedViewsStore.filter((v) => keep(v))),
  options.saveIssueSavedView ?? (async (v) => [...savedViewsStore.filter((x) => x.id !== v.id), v]),
  options.subscribeWorkspacePrefs ?? (() => () => {})
 );
 return { Panel, IssuesPanelController, issuesMod, wireMod, panelSource };
}

function makeIssuesPanel(Panel, overrides = {}) {
 return Object.assign(new Panel(), {
  controller: undefined,
  connection: undefined,
  environments: [],
  projects: [],
  activeLocalId: '',
  connectionFor: () => undefined,
  projectId: '',
  projectLabel: '',
  embedded: true,
  bottomInset: 88,
  refreshTick: 0,
  openTarget: undefined,
  onConsumeOpenTarget: () => {},
  onDetailChange: () => {},
  onDetailNavigate: () => {},
  onSwitchToPulls: () => {},
  onOpenTrackerSettings: () => {},
  onBack: () => {},
  onStatus: () => {},
  onCopy: () => {},
  onOpenExternalLink: () => {},
  onStartAgentTask: () => {},
  onOpenWorkflowRun: () => {},
  onOpenThread: () => {},
  onOpenPullRequest: () => {},
  onAccessDeniedOrDisabled: () => {},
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
  savedViewChips: [],
  activeSavedViewModified: false,
  filteredEntries: [],
  trackerNotices: [],
  partialErrors: [],
  loading: false,
  loadingMore: false,
  error: '',
  hasMorePages: false,
  selected: undefined,
  selectedInitialSummary: undefined,
  selectedInitialSummaryOwner: undefined,
  detailNavNonce: 0,
  filterSheetOpen: false,
  creating: false,
  canFilterScopeFlag: false,
  hasActiveFilter: false,
  hasActiveAdvancedFilter: false,
  scopeSummaryText: '所有项目',
  envFilterChipText: '全部环境',
  projectFilterChipText: '所有项目',
  advancedFilterSummaryText: '',
  enabledEnvs: [],
  projectChoiceRows: [],
  multiEnvironmentMode: false,
  emptyTitleText: '没有符合当前筛选条件的议题',
  emptyDetailText: '',
  canCreateIssue: false,
  filterCandidatesLoading: false,
  filterCandidatesError: '',
  filterNotice: '',
  filterCandidateLabels: [],
  filterCandidateAssignees: [],
  filteredFilterAssignees: [],
  filterAssigneeServerSearch: false,
  filterAssigneeSearchQuery: '',
  createScopeOptions: [],
  createSelectedScopeKey: '',
  createPinnedTargetLabel: '',
  createTargetInvalid: false,
  createTargetReadable: true,
  createTemplatesLoading: false,
  createTemplatesLoaded: false,
  createTemplatesError: '',
  createTemplates: [],
  createExternalTemplates: [],
  createBlankIssuesEnabled: true,
  createSelectedTemplateKey: '',
  createSelectedTemplateTargetKey: '',
  createTitle: '',
  createBody: '',
  createSelectedLabels: [],
  createSelectedAssignees: [],
  createCandidateLabels: [],
  createCandidateAssignees: [],
  filteredCreateAssignees: [],
  createAssigneeServerSearch: false,
  createAssigneeSearchQuery: '',
  createCandidatesLoading: false,
  createSubmitting: false,
  createError: '',
  nowMs: Date.now(),
  nowMinute: Math.floor(Date.now() / 60000),
  detailController: { handleBack: () => false },
  alive: true,
  listSeq: 0,
  filterCandidatesSeq: 0,
  filterAssigneeSearchSeq: 0,
  createMetaSeq: 0,
  createCandSeq: 0,
  createSubmitSeq: 0,
  createSheetInstanceId: 0,
  createAuthorLocalId: '',
  createAuthorEnvId: '',
  createAuthorGen: -1,
  createAuthorSessionRef: undefined,
  createAuthorSessionSig: '',
  createAuthorPrincipalKey: '',
  lastTargetsSignature: '',
  lastFilterScopesSig: '',
  lastOpenTargetNonce: 0,
  clockTimer: -1,
  filterAssigneeTimer: -1,
  createAssigneeTimer: -1,
  listNeedsRefreshOnDetailClose: false,
  listStaleWhileDetailOpen: false,
  discardedListDuringFilterSheet: false,
  detailStack: [],
  filterBackup: undefined,
  createPinnedTarget: undefined,
  createMetaLoadedKey: '',
  createMetaLoadedGen: -1,
  createMetaLoadedSessionSig: '',
  createMetaLoadedSessionRef: undefined,
  createMetaInFlightKey: '',
  createMetaInFlightGen: -1,
  createMetaInFlightSessionSig: '',
  createMetaInFlightSessionRef: undefined,
  createMetaAttemptedKey: '',
  createMetaAttemptedGen: -1,
  createMetaAttemptedSessionSig: '',
  createMetaAttemptedSessionRef: undefined,
  entriesByTarget: new Map(),
  cursorsByTarget: new Map(),
  trackersByTarget: new Map(),
  errorsByTarget: new Map(),
  scopesByTarget: new Map(),
  targetLocalByKey: new Map(),
  targetMetaByKey: new Map(),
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
  filterCandidatesErrorOwners: [],
  filterAssigneeSearchOwners: [],
  filterAssigneeSearchOwnerTargets: [],
  filterCandidateLabelOwners: new Map(),
  filterCandidateAssigneeOwners: new Map(),
  filterCandidatesPurgedSinceOpen: false,
  ...overrides
 });
}

async function buildIssueTrackerSettingsPanelClass(options = {}) {
 const panelSource = await readFile(new URL('../entry/src/main/ets/components/IssueTrackerSettingsPanel.ets', import.meta.url), 'utf8');
 const issuesSource = (await readFile(new URL('../entry/src/main/ets/protocol/Issues.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
 const issuesMod = await import(data(compile(issuesSource)));
 const wireMod = await import(wireUrl);

 const methodsSlice = panelSource.slice(
  panelSource.indexOf('  aboutToAppear(): void'),
  panelSource.indexOf('  @Builder\n  overviewBody()')
 );
 const detailHelperStart = panelSource.indexOf('  private detailEnvReady(): boolean');
 const detailHelperEnd = panelSource.indexOf('  @Builder\n  detailBody()');
 const detailHelpersSlice =
  detailHelperStart >= 0 && detailHelperEnd > detailHelperStart
   ? panelSource.slice(detailHelperStart, detailHelperEnd)
   : '';
 const compiled = ts.transpileModule(
  'return class { ' + methodsSlice + '\n' + detailHelpersSlice + ' };',
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
 ).outputText;

 const alertCalls = [];
 const Panel = new Function(
  'isIssueAuthorizationError',
  'isIssueUnavailableError',
  'issueErrorMessage',
  'issueSafeWebUrl',
  'issueSessionIdentityKey',
  'issueSessionPrincipalKey',
  'issueTrackerAccountKey',
  'issueTrackerAllBindings',
  'issueTrackerBindingFor',
  'issueTrackerBoundScopes',
  'issueTrackerFlatAccounts',
  'issueTrackerScopeOptions',
  'issueTrackerSummaryText',
  'AlertDialog',
  '$r',
  compiled
 )(
  issuesMod.isIssueAuthorizationError,
  issuesMod.isIssueUnavailableError,
  issuesMod.issueErrorMessage,
  issuesMod.issueSafeWebUrl,
  issuesMod.issueSessionIdentityKey,
  issuesMod.issueSessionPrincipalKey,
  issuesMod.issueTrackerAccountKey,
  issuesMod.issueTrackerAllBindings,
  issuesMod.issueTrackerBindingFor,
  issuesMod.issueTrackerBoundScopes,
  issuesMod.issueTrackerFlatAccounts,
  issuesMod.issueTrackerScopeOptions,
  issuesMod.issueTrackerSummaryText,
  options.AlertDialog ?? { show(cfg) { alertCalls.push(cfg); } },
  () => ''
 );
 Panel._issueSessionIdentityKey = issuesMod.issueSessionIdentityKey;
 return { Panel, issuesMod, wireMod, panelSource, alertCalls };
}

function makeIssueTrackerSettingsPanel(Panel, overrides = {}) {
 const panel = Object.assign(new Panel(), {
  environments: [],
  projects: [],
  connectionFor: () => undefined,
  onOpenExternalLink: () => {},
  onBack: () => {},
  envSnapshots: [],
  refreshing: false,
  notice: '',
  selectedLocalId: '',
  selectedTracker: '',
  selectedAccountId: '',
  addingAccount: false,
  tokenDraft: '',
  fieldDrafts: {},
  draftSession: 0,
  saving: false,
  detailError: '',
  detailNotice: '',
  expandedProjectId: '',
  savingProjectIds: {},
  savingEnvLocalIds: {},
  alive: true,
  pageEpoch: 0,
  detailEpoch: 0,
  detailOwnerClient: undefined,
  detailOwnerGen: -1,
  detailOwnerEnvId: '',
  detailOwnerSessionRef: undefined,
  detailOwnerSessionSig: '',
  refreshingCount: 0,
  bindSeqCounter: 0,
  projectBindSeq: {},
  envSnapshotSeq: new Map(),
  envSnapshotOwners: new Map(),
  envWriteQueues: new Map(),
  envWriteCount: new Map(),
  pendingReloadLocalIds: new Set(),
  lastObservedEnvs: new Map(),
  lastEnvSignature: '',
  ...overrides
 });
 if (
  panel.selectedLocalId &&
  !Object.prototype.hasOwnProperty.call(overrides, 'detailOwnerClient')
 ) {
  const conn = panel.connectionFor ? panel.connectionFor(panel.selectedLocalId) : undefined;
  if (conn) {
   panel.detailOwnerClient = conn;
   panel.detailOwnerGen = typeof conn.generationValue === 'function' ? conn.generationValue() : -1;
   panel.detailOwnerEnvId = typeof panel.clientEnvironmentId === 'function' ? panel.clientEnvironmentId(conn) : '';
   panel.detailOwnerSessionRef = conn.sessionAccess;
   panel.detailOwnerSessionSig =
    typeof Panel._issueSessionIdentityKey === 'function'
     ? Panel._issueSessionIdentityKey(conn.sessionAccess)
     : '';
  }
 }
 return panel;
}

test('Batch 7B static ArkUI & fail-closed guard regression across IssuesPanel, IssueDetailPanel, IssueTrackerSettingsPanel, and Index integration', async () => {
 const files = [
  'IssuesPanel.ets',
  'IssueDetailPanel.ets',
  'IssueTrackerSettingsPanel.ets'
 ];
 const extractBalancedCall = (src, openParenIdx) => {
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let escaped = false;
  for (let i = openParenIdx; i < src.length; i += 1) {
   const ch = src[i];
   if (escaped) { escaped = false; continue; }
   if (ch === '\\' && (inSingle || inDouble || inTemplate)) { escaped = true; continue; }
   if (!inDouble && !inTemplate && ch === "'") { inSingle = !inSingle; continue; }
   if (!inSingle && !inTemplate && ch === '"') { inDouble = !inDouble; continue; }
   if (!inSingle && !inDouble && ch === '`') { inTemplate = !inTemplate; continue; }
   if (inSingle || inDouble || inTemplate) continue;
   if (ch === '(') depth += 1;
   else if (ch === ')') {
    depth -= 1;
    if (depth === 0) return src.slice(openParenIdx + 1, i);
   }
  }
  return '';
 };
 const splitTopLevelArgs = (argText) => {
  const args = [];
  let start = 0;
  let paren = 0, brace = 0, bracket = 0;
  let inSingle = false, inDouble = false, inTemplate = false, escaped = false;
  for (let i = 0; i < argText.length; i += 1) {
   const ch = argText[i];
   if (escaped) { escaped = false; continue; }
   if (ch === '\\' && (inSingle || inDouble || inTemplate)) { escaped = true; continue; }
   if (!inDouble && !inTemplate && ch === "'") { inSingle = !inSingle; continue; }
   if (!inSingle && !inTemplate && ch === '"') { inDouble = !inDouble; continue; }
   if (!inSingle && !inDouble && ch === '`') { inTemplate = !inTemplate; continue; }
   if (inSingle || inDouble || inTemplate) continue;
   if (ch === '(') paren += 1;
   else if (ch === ')') paren -= 1;
   else if (ch === '{') brace += 1;
   else if (ch === '}') brace -= 1;
   else if (ch === '[') bracket += 1;
   else if (ch === ']') bracket -= 1;
   else if (ch === ',' && paren === 0 && brace === 0 && bracket === 0) {
    args.push(argText.slice(start, i));
    start = i + 1;
   }
  }
  args.push(argText.slice(start));
  return args;
 };

 for (const name of files) {
  const src = await readFile(new URL('../entry/src/main/ets/components/' + name, import.meta.url), 'utf8');

  // 1. Every @Builder declaration must have zero parameters
  const builderMatches = [...src.matchAll(/@Builder\s+([A-Za-z0-9_]+)\(([^)]*)\)/g)];
  assert.ok(builderMatches.length > 0, `${name} should declare at least one @Builder`);
  for (const m of builderMatches) {
   assert.match(m[0], /^@Builder\s+[A-Za-z0-9_]+\(\s*\)$/, `${name}: @Builder ${m[1]}(${m[2]}) must take zero parameters`);
  }

  // 2. Every .borderRadius(Radius.full) capsule with .border(...) must include radius: Radius.full
  for (const m of src.matchAll(/\.borderRadius\(Radius\.full\)/g)) {
   const windowText = src.slice(m.index, m.index + 320);
   const borderMatch = windowText.match(/\.border\(\{[\s\S]*?\}\)/);
   if (borderMatch) {
    // Only check when the .border(...) belongs to the same modifier chain (no new component/closing brace before it)
    const beforeBorder = windowText.slice(0, borderMatch.index);
    if (!beforeBorder.includes('}') && !beforeBorder.includes(';')) {
     assert.ok(
      borderMatch[0].includes('radius: Radius.full'),
      `${name}: .borderRadius(Radius.full) capsule border must specify radius: Radius.full: ${borderMatch[0]}`
     );
    }
   }
  }

  // 3. Zero fail-open canScope(...) !== false
  assert.equal(
   (src.match(/canScope\([^)]*\)\s*!==\s*false/g) || []).length,
   0,
   `${name} must use strict fail-closed canScope(...) === true`
  );

  // 4. Every ForEach key generator must use JSON.stringify (directly or via safeJsonKey)
  let forEachCount = 0;
  for (const m of src.matchAll(/\bForEach\s*\(/g)) {
   forEachCount += 1;
   const inner = extractBalancedCall(src, m.index + m[0].length - 1);
   const args = splitTopLevelArgs(inner);
   assert.equal(args.length, 3, `${name}: ForEach #${forEachCount} must provide an explicit key generator`);
   assert.ok(
    args[2].includes('safeJsonKey(') || args[2].includes('JSON.stringify('),
    `${name}: ForEach #${forEachCount} key generator must use JSON.stringify / safeJsonKey: ${args[2].trim()}`
   );
  }
  assert.ok(forEachCount > 0, `${name} should contain ForEach lists`);
  if (src.includes('function safeJsonKey(')) {
   assert.ok(src.includes('return JSON.stringify(parts);'), `${name}: safeJsonKey must delegate to JSON.stringify`);
  }
 }

 // 5. Index.ets Batch 7B integration static contracts
 assert.ok(source.includes("import { IssuesPanel, IssuesPanelController, IssueOpenTarget } from '../components/IssuesPanel';"));
 assert.ok(source.includes('controller: this.homeIssuesController,'));
 assert.ok(source.includes('controller: this.projectIssuesController,'));
 assert.ok(source.includes('controller: this.chatIssuesController,'));
 assert.ok(source.includes('workflowReferenceIssue,'));
 assert.ok(source.includes('isIssueAuthorizationError,'));
 assert.ok(source.includes('isIssueUnavailableError,'));
 assert.ok(source.includes('issueSafeWebUrl'));
 assert.ok(source.includes('setHomeReviewSubTab,'));
 assert.ok(source.includes('showIssuesSwitch: true,'));
 assert.ok(source.includes("onSwitchToIssues: () => { this.switchHomeReviewSubTab('issues'); },"));
 assert.ok(source.includes('showIssuesEntry: true,'));
 assert.ok(source.includes('this.openIssuesFromProjectOverview(localId, projectId, projectLabel);'));
 assert.ok(source.includes("label: '议题',"));
 assert.ok(source.includes('if (this.keepHomeIssuesMounted()) {'));
 assert.ok(source.includes('if (this.keepProjectIssuesMounted()) {'));
 assert.ok(source.includes('if (this.keepChatIssuesMounted()) {'));
 assert.ok(source.includes("if (this.page !== 'home-pulls' && this.page !== 'home-issues' && this.page !== 'project-issues') {"));
 assert.ok(source.includes("if (this.page !== 'chat' && this.page !== 'pull-requests' && this.page !== 'issues') {"));
 assert.ok(source.includes("} else if (this.page === 'workflow-run' && (this.workflowReturnPage === 'pull-requests' || this.workflowReturnPage === 'issues')) {"));
 assert.ok(source.includes("this.issueThreadReturnTarget ? '返回议题' : '返回会话列表'"));
 const homeIssuesMount = source.slice(source.indexOf('if (this.keepHomeIssuesMounted()) {'), source.indexOf('if (this.keepProjectIssuesMounted()) {'));
 const projIssuesMount = source.slice(source.indexOf('if (this.keepProjectIssuesMounted()) {'), source.indexOf("if (this.page !== 'home-pulls'"));
 const chatIssuesMount = source.slice(source.indexOf('if (this.keepChatIssuesMounted()) {'), source.indexOf('if (this.keepChatIssuesMounted()) {') + 1400);
 for (const [mountLabel, mountSrc] of [['home-issues', homeIssuesMount], ['project-issues', projIssuesMount], ['chat-issues', chatIssuesMount]]) {
  const navMatch = mountSrc.match(/onDetailNavigate:\s*\(\)\s*=>\s*\{[\s\S]*?\n\s*\},/);
  assert.ok(navMatch, `Index.ets ${mountLabel} IssuesPanel mount must wire onDetailNavigate`);
  assert.ok(navMatch[0].includes('this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;'), `Index.ets ${mountLabel} onDetailNavigate must bump issueNavEpoch`);
 }
});

test('Batch 7B Index openWorkflowSubject issue routing, shared home-pulls/home-issues tab slot, and issue navigation entry points', async () => {
 const prefs = { homeReviewSubTab: 'pulls' };
 const persistedSubTabs = [];
 const { Page, wireMod } = await buildWorkflowIntegrationClass(prefs, async (subTab) => {
  persistedSubTabs.push(subTab);
  prefs.homeReviewSubTab = subTab;
 });

 let genA = 1;
 let refreshAccessCount = 0;
 const clientA = {
  ready: true,
  workflowsEnabled: true,
  environmentLabel: 'Mac A',
  generationValue: () => genA,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  linkedEnvironmentsEnabled: () => false,
  peerLinkNamesSnapshot: () => [],
  peerLinkLabel: () => '',
  refreshSessionAccess: async () => { refreshAccessCount += 1; }
 };
 const clientNoIssues = {
  ready: true,
  workflowsEnabled: true,
  environmentLabel: 'Old Server',
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-old',
  supportsIssues: () => false,
  canScope: () => true,
  linkedEnvironmentsEnabled: () => false,
  peerLinkNamesSnapshot: () => [],
  peerLinkLabel: () => '',
  refreshSessionAccess: async () => {}
 };
 const registry = {
  clients: new Map([['loc-a', clientA], ['loc-old', clientNoIssues]]),
  select: async () => {}
 };
 const openedExternal = [];
 const page = makeWorkflowPage(Page, registry, {
  page: 'workflow-run',
  environmentEntries: [
   { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false },
   { localId: 'loc-old', environmentId: 'env-old', label: 'Old Server', enabled: true, deleting: false }
  ],
  openExternalUrl: async (url) => { openedExternal.push(url); }
 });

 const validIssueSubject = {
  kind: 'issue',
  key: 'issue:42',
  address: { projectId: 'proj-1', tracker: 'github', scope: 'org/repo', key: '42', host: 'github.com' },
  title: 'Fix crash on startup',
  url: 'https://github.com/org/repo/issues/42'
 };

 // 1. Valid connected matching localId + environmentId + supportsIssues() -> sets issueOpenTarget & navigates to home-issues
 page.openWorkflowSubject('loc-a', 'env-a', validIssueSubject);
 assert.equal(page.page, 'home-issues');
 assert.deepEqual(page.issueOpenTarget, {
  localId: 'loc-a',
  environmentId: 'env-a',
  projectId: 'proj-1',
  tracker: 'github',
  scope: 'org/repo',
  key: '42',
  host: 'github.com',
  title: 'Fix crash on startup',
  url: 'https://github.com/org/repo/issues/42',
  nonce: 1
 });

 // Second open increments nonce; consumeIssueOpenTarget only clears matching nonce
 page.openWorkflowSubject('loc-a', 'env-a', {
  ...validIssueSubject,
  address: { projectId: 'proj-1', tracker: 'linear', scope: 'ENG', key: 'ENG-99' },
  title: 'Linear task',
  url: 'https://linear.app/team/issue/ENG-99'
 });
 assert.equal(page.issueOpenTarget.nonce, 2);
 assert.equal(page.issueOpenTarget.tracker, 'linear');
 assert.equal(page.issueOpenTarget.host, '');
 page.consumeIssueOpenTarget(1);
 assert.ok(page.issueOpenTarget, 'mismatched nonce must not clear newer issueOpenTarget');
 page.consumeIssueOpenTarget(2);
 assert.equal(page.issueOpenTarget, undefined);

 // 2. Reject empty localId, empty environmentId, mismatched environmentId, offline client, and supportsIssues() === false
 const resetToWorkflow = () => {
  page.page = 'workflow-run';
  page.issueOpenTarget = undefined;
  page.status = '';
 };
 resetToWorkflow();
 page.openWorkflowSubject('', 'env-a', validIssueSubject);
 assert.equal(page.issueOpenTarget, undefined);
 assert.equal(page.page, 'workflow-run');
 assert.deepEqual(openedExternal, ['https://github.com/org/repo/issues/42']);

 resetToWorkflow();
 page.openWorkflowSubject('loc-a', '', validIssueSubject);
 assert.equal(page.issueOpenTarget, undefined);
 assert.equal(page.page, 'workflow-run');
 assert.equal(openedExternal.length, 2);

 resetToWorkflow();
 page.openWorkflowSubject('loc-a', 'env-wrong', validIssueSubject);
 assert.equal(page.issueOpenTarget, undefined);
 assert.equal(page.page, 'workflow-run');
 assert.equal(openedExternal.length, 3);

 resetToWorkflow();
 clientA.ready = false;
 page.openWorkflowSubject('loc-a', 'env-a', validIssueSubject);
 assert.equal(page.issueOpenTarget, undefined);
 assert.equal(page.page, 'workflow-run');
 assert.equal(openedExternal.length, 4);
 clientA.ready = true;

 resetToWorkflow();
 page.openWorkflowSubject('loc-old', 'env-old', validIssueSubject);
 assert.equal(page.issueOpenTarget, undefined);
 assert.equal(page.page, 'workflow-run');
 assert.equal(openedExternal.length, 5);

 // No safe URL -> sets Chinese error status and never calls openExternalUrl
 resetToWorkflow();
 page.openWorkflowSubject('loc-old', 'env-old', { ...validIssueSubject, url: 'javascript:alert(1)' });
 assert.equal(page.issueOpenTarget, undefined);
 assert.equal(openedExternal.length, 5);
 assert.equal(page.status, '对应环境未连接或不支持议题，无法打开议题');

 // 3. Shared home-pulls <-> home-issues tab slot persistence & bottom bar visibility
 page.switchHomeReviewSubTab('issues');
 assert.equal(page.page, 'home-issues');
 assert.deepEqual(persistedSubTabs, ['issues']);
 assert.equal(page.isRootTab(), true);
 assert.equal(page.activeHomeTab(), 'home-pulls');
 assert.equal(page.showHomeBottomBar(), true);
 page.homeTabDetailOpen = true;
 assert.equal(page.showHomeBottomBar(), false);
 page.selectHomeTab('sessions');
 assert.equal(page.page, 'sessions');
 page.selectHomeTab('home-pulls');
 assert.equal(page.page, 'home-issues', 'selecting shared home-pulls tab must restore saved issues subtab');
 page.switchHomeReviewSubTab('pulls');
 assert.equal(page.page, 'home-pulls');
 page.selectHomeTab('sessions');
 page.selectHomeTab('home-pulls');
 assert.equal(page.page, 'home-pulls');

 // 4. openPullRequestFromIssue, openIssueTrackerSettings, and handleIssueAccessOrUnavailableError
 page.openPullRequestFromIssue('loc-a', 'env-a', 'proj-1', 'org/repo', 77, 'github.com', 'https://github.com/org/repo/pull/77');
 assert.equal(page.page, 'home-pulls');
 assert.equal(page.prOpenTarget.number, 77);
 assert.equal(page.prOpenTarget.repository, 'org/repo');

 page.openIssueTrackerSettings();
 assert.equal(page.page, 'settings');
 assert.equal(page.settingsSection, 'issue-trackers');

 // Stale gen error ignored; matching gen auth error triggers refreshSessionAccess & bumps issueRevision
 genA = 2;
 page.handleIssueAccessOrUnavailableError('loc-a', clientA, 1, new Error('Forbidden'));
 assert.equal(refreshAccessCount, 0);
 assert.equal(page.issueRevision, 0);
 page.handleIssueAccessOrUnavailableError('loc-a', clientA, 2, new Error('Forbidden'));
 assert.equal(refreshAccessCount, 1);
 assert.equal(page.issueRevision, 1);
 const unavailErr = new wireMod.RpcFailure('Issues are disabled', true, 'IssueUnavailableError', 'tracker-unsupported');
 page.handleIssueAccessOrUnavailableError('loc-a', clientA, 2, unavailErr);
 assert.equal(refreshAccessCount, 1, 'non-auth unavailable error must not call refreshSessionAccess');
 assert.equal(page.issueRevision, 2);
});

test('Batch 7B Index openIssueLinkedThread real select->notify->bindEnvironment, preservePageDuringEnvSelectDepth, watch(persistDraft) guard, and rapid double-tap race', async () => {
 const workflowsSource = (await readFile(new URL('../entry/src/main/ets/protocol/Workflows.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
 const workflowsMod = await import(data(compile(workflowsSource)));
 const issuesSource = (await readFile(new URL('../entry/src/main/ets/protocol/Issues.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
 const issuesMod = await import(data(compile(issuesSource)));
 const linkedThreadSource = (await readFile(new URL('../entry/src/main/ets/protocol/LinkedThread.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
 const linkedMod = await import(data(compile(linkedThreadSource)));
 const wireMod = await import(wireUrl);
 const projectsMod = await import(projectsUrl);

 const bindEnvMethod = source.slice(
  source.indexOf('  private bindEnvironment(): void'),
  source.indexOf('  private workspace(): WorkspaceActions')
 );
 const watchMethod = source.slice(
  source.indexOf('  private async watch('),
  source.indexOf('  private async send()')
 );
 const wfMethods = source.slice(
  source.indexOf('  private optionalRegistry()'),
  source.indexOf('  private hasEnabledEnvironment()')
 );
 const tabMethods = source.slice(
  source.indexOf('  private isRootTab()'),
  source.indexOf('  private toggleHomeSearch()')
 );
 const backMethod = source.slice(
  source.indexOf('  onBackPress()'),
  source.indexOf('  private async refreshPeerPermission()')
 );
 const leaveMethods = source.slice(
  source.indexOf('  private returnToWorkflowFromChat()'),
  source.indexOf('  private async openSideThread(')
 );
 const openScopedMethod = source.slice(
  source.indexOf('  private async openScopedThread('),
  source.indexOf('  private environmentOptions()')
 );
 const compiled = ts.transpileModule(
  'let client = initialClient;\n' +
  'const bindClient = (next) => { if (next) client = next; };\n' +
  'return class { ' +
  bindEnvMethod + '\n' +
  watchMethod + '\n' +
  wfMethods + '\n' +
  tabMethods + '\n' +
  backMethod + '\n' +
  leaveMethods + '\n' +
  openScopedMethod + ' }',
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
 ).outputText;

 const watchedByClient = [];
 const makeRealClient = (id, envId, label) => ({
  id,
  ready: true,
  workflowsEnabled: true,
  environmentLabel: label,
  draftScope: '',
  connectionPending: false,
  reconnectPending: false,
  scratchWorkspaceRoot: '',
  shell: { liveSynced: true, hasSnapshot: true, threads: [], projects: [] },
  generationValue: () => 1,
  currentEnvironmentId: () => envId,
  supportsIssues: () => true,
  canScope: () => true,
  supports: () => false,
  linkedEnvironmentsEnabled: () => false,
  peerLinkNamesSnapshot: () => [],
  peerLinkLabel: () => '',
  watch: async (tid) => { watchedByClient.push(id + ':' + tid); }
 });
 const clientA = makeRealClient('loc-a', 'env-a', 'Mac A');
 clientA.shell.projects = [{ id: 'PA', label: 'Proj A', workspaceRoot: '/a' }];
 clientA.shell.threads = [{ id: 't-a', projectId: 'PA', title: 'Thread A', updatedAt: '2026-11-28T00:01:00Z' }];
 const clientB = makeRealClient('loc-b', 'env-b', 'Mac B');
 clientB.shell.projects = [{ id: 'PB', label: 'Proj B', workspaceRoot: '/b' }];
 clientB.shell.threads = [{ id: 't-b', projectId: 'PB', title: 'Thread B', updatedAt: '2026-11-28T00:01:00Z' }];

 const Page = new Function(
  'initialClient',
  'applyWorkflowRunsUpdate',
  'isWorkflowAccessDeniedOrDisabledError',
  'isWorkflowDisabledError',
  'workflowNeedsYouCount',
  'parseWorkflowCounts',
  'parseWorkflowRunsUpdate',
  'workflowReferenceIssue',
  'workflowReferencePullRequest',
  'workflowReferenceThreadId',
  'workflowSafeWebUrl',
  'isIssueAuthorizationError',
  'isIssueUnavailableError',
  'isGitHostIssueTracker',
  'issueSafeWebUrl',
  'issueSessionIdentityKey',
  'issueSessionPrincipalKey',
  'setHomeReviewSubTab',
  'resolveLinkedThreadOpen',
  'optionalRecord',
  'emptyWorkMap',
  'emptyLiveThinkingRow',
  'emptyFloatingCapsule',
  'attachPendingSubagentRequests',
  'buildProjectGroups',
  'workspacePrefs',
  'scopedProjectView',
  'scopedThreadView',
  'samePath',
  'AttachmentPicker',
  compiled
 )(
  clientA,
  workflowsMod.applyWorkflowRunsUpdate,
  workflowsMod.isWorkflowAccessDeniedOrDisabledError,
  workflowsMod.isWorkflowDisabledError,
  workflowsMod.workflowNeedsYouCount,
  workflowsMod.parseWorkflowCounts,
  workflowsMod.parseWorkflowRunsUpdate,
  workflowsMod.workflowReferenceIssue,
  workflowsMod.workflowReferencePullRequest,
  workflowsMod.workflowReferenceThreadId,
  workflowsMod.workflowSafeWebUrl,
  issuesMod.isIssueAuthorizationError,
  issuesMod.isIssueUnavailableError,
  issuesMod.isGitHostIssueTracker,
  issuesMod.issueSafeWebUrl,
  issuesMod.issueSessionIdentityKey,
  issuesMod.issueSessionPrincipalKey,
  async () => {},
  linkedMod.resolveLinkedThreadOpen,
  wireMod.optionalRecord,
  emptyWorkMap,
  emptyLiveThinkingRow,
  () => ({}),
  attachPendingSubagentRequests,
  projectsMod.buildProjectGroups,
  { projectGroupingMode: 'flat', homeReviewSubTab: 'issues' },
  projectsMod.scopedProjectView,
  projectsMod.scopedThreadView,
  projectsMod.samePath,
  class {
   constructor(owner) { this.owner = owner; }
   belongsTo(c) { return this.owner === c; }
   canRetry() { return false; }
  }
 );

 let page;
 const mountHistory = [];
 let holdSelectB = false;
 let releaseSelectB;
 let writeQueue = Promise.resolve();
 const registry = {
  directory: {
   selectedLocalId: 'loc-a',
   entries: [
    { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', base: 'https://a.test', enabled: true, deleting: false },
    { localId: 'loc-b', environmentId: 'env-b', label: 'Mac B', base: 'https://b.test', enabled: true, deleting: false }
   ]
  },
  clients: new Map([['loc-a', clientA], ['loc-b', clientB]]),
  entryVisible: () => true,
  select: (id) => {
   const task = writeQueue.then(async () => {
    if (holdSelectB && id === 'loc-b') {
     holdSelectB = false;
     await new Promise((resolve) => { releaseSelectB = resolve; });
    }
    if (registry.directory.selectedLocalId !== id) {
     registry.directory.selectedLocalId = id;
     page.bindEnvironment();
     mountHistory.push({
      page: page.page,
      keepHomeIssues: page.keepHomeIssuesMounted(),
      keepChatIssues: page.keepChatIssuesMounted(),
      keepProjectIssues: page.keepProjectIssuesMounted()
     });
    }
   });
   writeQueue = task.catch(() => {});
   return task;
  }
 };

 let visitHandler = async () => {};
 let persistDraftHandler = async () => {};
 page = makeWorkflowPage(Page, registry, {
  page: 'home-issues',
  selectedLocalId: 'loc-a',
  environmentEntries: registry.directory.entries,
  scopedThreads: [],
  pickers: new Map(),
  picker: { canRetry: () => false },
  textDrafts: new Map(),
  contextDrafts: new Map(),
  draftContext: [],
  prompt: '',
  source: { update() {} },
  savingShare: false,
  clearInlineMention: () => {},
  draftKey: () => page.selectedLocalId + '\nT:' + page.threadId,
  syncProjectFilter: () => {},
  ensureBrowserPreviewWatch: () => {},
  refreshFloatingCapsule: () => {},
  resolveActiveModel: () => {},
  currentWorkspace: () => undefined,
  rememberProject: () => {},
  incomingPairing: () => {},
  persistDraft: () => persistDraftHandler(),
  workspace: () => ({ visit: (thread) => visitHandler(thread) }),
  watch: Page.prototype.watch,
  bindEnvironment: Page.prototype.bindEnvironment
 });

 // 1. Cross-env unscoped open from home-issues preserves keepHomeIssuesMounted() across select->bindEnvironment and restores via onBackPress
 await page.openIssueLinkedThread('loc-b', 'env-b', 't-b-unscoped', 'home-issues');
 assert.equal(page.page, 'chat');
 assert.equal(page.selectedLocalId, 'loc-b');
 assert.deepEqual(page.issueThreadReturnTarget, { returnPage: 'home-issues' });
 assert.equal(page.keepHomeIssuesMounted(), true, 'home-issues must stay mounted while viewing linked thread');
 assert.equal(mountHistory[0].keepHomeIssues, true, 'home-issues must never unmount during bindEnvironment');
 assert.deepEqual(watchedByClient, ['loc-b:t-b-unscoped']);
 assert.equal(page.onBackPress(), true);
 assert.equal(page.page, 'home-issues');
 assert.equal(page.issueThreadReturnTarget, undefined);
 assert.equal(page.keepHomeIssuesMounted(), true);

 // 2. Cross-env open from chat subpage 'issues' preserves keepChatIssuesMounted() and returns via leaveChatOrReturnParent
 page.page = 'issues';
 await page.openIssueLinkedThread('loc-a', 'env-a', 't-a', 'issues');
 assert.equal(page.page, 'chat');
 assert.equal(page.selectedLocalId, 'loc-a');
 assert.deepEqual(page.issueThreadReturnTarget, { returnPage: 'issues' });
 assert.equal(page.keepChatIssuesMounted(), true);
 assert.equal(mountHistory[1].keepChatIssues, true, 'chat issues panel must never unmount during bindEnvironment');
 await page.leaveChatOrReturnParent();
 assert.equal(page.page, 'issues');
 assert.equal(page.issueThreadReturnTarget, undefined);

 // 3. Project-issues retention & back navigation chain: project-issues -> chat -> project-issues -> project-overview
 page.page = 'project-issues';
 await page.openIssueLinkedThread('loc-b', 'env-b', 't-b', 'project-issues');
 assert.equal(page.page, 'chat');
 assert.equal(page.keepProjectIssuesMounted(), true);
 assert.equal(page.onBackPress(), true);
 assert.equal(page.page, 'project-issues');
 assert.equal(page.onBackPress(), true);
 assert.equal(page.page, 'project-overview');

 // 4. watch(persistDraft) cancellation race: backing out while persistDraft() is pending aborts commit
 watchedByClient.length = 0;
 page.page = 'home-issues';
 page.draftMode = true;
 let resolvePersist;
 persistDraftHandler = () => new Promise((resolve) => { resolvePersist = resolve; });
 const pendingPersistOpen = page.openIssueLinkedThread('loc-b', 'env-b', 't-b-stale-draft', 'home-issues');
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.equal(typeof resolvePersist, 'function');
 assert.equal(page.onBackPress(), true);
 assert.equal(page.page, 'sessions');
 resolvePersist();
 await pendingPersistOpen;
 assert.equal(page.page, 'sessions', 'stale persistDraft completion must not hijack page back to chat');
 assert.deepEqual(watchedByClient, [], 'stale persistDraft must never call client.watch');
 persistDraftHandler = async () => {};
 page.draftMode = false;

 // 5. Rapid double-tap (Env B scoped thread then Env A scoped thread while visit(B) is pending) never watches Env B thread on Env A client
 watchedByClient.length = 0;
 page.page = 'home-issues';
 page.selectedLocalId = 'loc-a';
 registry.directory.selectedLocalId = 'loc-a';
 page.scopedThreads = [
  { localId: 'loc-b', id: 't-b', projectId: 'PB', label: 'Thread B', projectLabel: 'Proj B' },
  { localId: 'loc-a', id: 't-a', projectId: 'PA', label: 'Thread A', projectLabel: 'Proj A' }
 ];
 let resolveVisitB;
 let resolveVisitA;
 visitHandler = (thread) => new Promise((resolve) => {
  if (thread.id === 't-b') resolveVisitB = resolve;
  else resolveVisitA = resolve;
 });
 const tapB = page.openIssueLinkedThread('loc-b', 'env-b', 't-b', 'home-issues');
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.equal(typeof resolveVisitB, 'function');
 assert.equal(page.selectedLocalId, 'loc-b');

 const tapA = page.openIssueLinkedThread('loc-a', 'env-a', 't-a', 'home-issues');
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.equal(typeof resolveVisitA, 'function');
 assert.equal(page.selectedLocalId, 'loc-a');

 // Resolve stale tapB FIRST -> must be ignored completely
 resolveVisitB();
 await tapB;
 assert.deepEqual(watchedByClient, [], 'stale Env B tap must never watch t-b against loc-a');
 assert.notEqual(page.projectId, 'PB');
 assert.equal(page.page, 'home-issues');

 // Resolve tapA -> commits cleanly on loc-a
 resolveVisitA();
 await tapA;
 assert.equal(page.page, 'chat');
 assert.equal(page.selectedLocalId, 'loc-a');
 assert.equal(page.projectId, 'PA');
 assert.deepEqual(watchedByClient, ['loc-a:t-a']);

 // 6. Queued select(B) vs unscoped tap on A never lets B overwrite A
 watchedByClient.length = 0;
 visitHandler = async () => {};
 page.scopedThreads = [];
 page.page = 'home-issues';
 page.selectedLocalId = 'loc-a';
 registry.directory.selectedLocalId = 'loc-a';
 holdSelectB = true;
 const queuedB = page.openIssueLinkedThread('loc-b', 'env-b', 't-b-queued', 'home-issues');
 await new Promise(setImmediate);
 assert.equal(typeof releaseSelectB, 'function');
 const queuedA = page.openIssueLinkedThread('loc-a', 'env-a', 't-a-queued', 'home-issues');
 await new Promise(setImmediate);
 assert.deepEqual(watchedByClient, []);
 releaseSelectB();
 await Promise.all([queuedB, queuedA]);
 assert.equal(page.selectedLocalId, 'loc-a');
 assert.equal(page.page, 'chat');
 assert.equal(page.threadId, 't-a-queued');
 assert.deepEqual(watchedByClient, ['loc-a:t-a-queued']);
});

test('Batch 7B IssueDetailPanel post-unmount Forbidden/IssueUnavailableError clientGen guard and comment draft preservation', async () => {
 const { Panel, retainedCommentDrafts, wireMod } = await buildIssueDetailPanelClass();
 const makeDetail = (overrides = {}) => ({
  tracker: 'github',
  host: 'github.com',
  scope: 'org/repo',
  key: '42',
  displayKey: '#42',
  title: 'Crash when reloading',
  url: 'https://github.com/org/repo/issues/42',
  author: { login: 'alice', name: 'Alice' },
  state: { category: 'open', name: 'Open' },
  createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:01:00Z',
  closedAt: null,
  assignees: [],
  labels: [],
  commentCount: 0,
  projectId: 'proj-1',
  projectTitle: 'Proj 1',
  body: 'Steps to reproduce',
  comments: [],
  commentsCursor: null,
  events: [],
  linkedPullRequests: [],
  writable: true,
  states: [{ category: 'open', name: 'Open' }, { category: 'closed', name: 'Closed' }],
  capabilities: {
   comment: true,
   edit: true,
   labels: true,
   assignees: true,
   reactions: true
  },
  viewerPermissions: {
   comment: true,
   edit: true,
   labels: true,
   assignees: true,
   setState: true
  },
  commentAudiences: false,
  ...overrides
 });

 // 1. Post-unmount Forbidden on loadDetail, submitComment, changeIssueState, saveIssueEdit, and toggleReaction
 for (const rpcKind of ['detail', 'comment', 'state', 'edit', 'react']) {
  let gen = 1;
  let refreshAccessCalls = 0;
  const accessEvents = [];
  let rejectRpc;
  const conn = {
   ready: true,
   workflowsEnabled: false,
   sessionAccess: { authenticated: true, sessionId: 'sess-detail-1', permissions: ['orchestration:read', 'source-control:write'] },
   generationValue: () => gen,
   currentEnvironmentId: () => 'env-a',
   supportsIssues: () => true,
   supportsIssueLinkedThreads: () => false,
   supportsLinkedThreadRefreshes: () => false,
   canScope: () => true,
   refreshSessionAccess: () => new Promise(() => { refreshAccessCalls += 1; }),
   issueDetail: () => new Promise((_res, rej) => { rejectRpc = rej; }),
   commentOnIssue: () => new Promise((_res, rej) => { rejectRpc = rej; }),
   setIssueState: () => new Promise((_res, rej) => { rejectRpc = rej; }),
   updateIssue: () => new Promise((_res, rej) => { rejectRpc = rej; }),
   reactToIssue: () => new Promise((_res, rej) => { rejectRpc = rej; })
  };
  const detail = makeDetail();
  const panel = makeIssueDetailPanel(Panel, conn, {
   detail: rpcKind === 'detail' ? undefined : detail,
   commentBody: 'draft note',
   editTitle: 'Updated title',
   editBody: 'Updated body',
   onAccessDeniedOrDisabled: (localId, sourceClient, clientGen, err) => {
    accessEvents.push({ localId, sourceClient, clientGen, err });
   }
  });
  panel.syncViewState();

  const pending = rpcKind === 'detail'
   ? panel.loadDetail(true)
   : rpcKind === 'comment'
    ? panel.submitComment()
    : rpcKind === 'state'
     ? panel.changeIssueState('Closed')
     : rpcKind === 'edit'
      ? panel.saveIssueEdit()
      : panel.toggleReaction('THUMBS_UP', false);

  // Unmount panel BEFORE RPC rejects with Forbidden
  panel.aboutToDisappear();
  assert.equal(panel.alive, false);
  const authErr = new wireMod.RpcFailure('Forbidden', true, 'EnvironmentAuthorizationError', 'forbidden');
  rejectRpc(authErr);
  await pending;

  assert.equal(refreshAccessCalls, 1, `${rpcKind}: post-unmount Forbidden must still refresh session access`);
  assert.equal(accessEvents.length, 1, `${rpcKind}: post-unmount Forbidden must still notify parent`);
  assert.equal(accessEvents[0].localId, 'loc-a');
  assert.equal(accessEvents[0].sourceClient, conn);
  assert.equal(accessEvents[0].clientGen, 1);
 }

 // 2. Post-unmount IssueUnavailableError triggers onAccessDeniedOrDisabled WITHOUT calling refreshSessionAccess
 {
  let refreshAccessCalls = 0;
  const accessEvents = [];
  let rejectRpc;
  const conn = {
   ready: true,
   workflowsEnabled: false,
   sessionAccess: { authenticated: true, sessionId: 'sess-detail-2', permissions: ['orchestration:read'] },
   generationValue: () => 1,
   currentEnvironmentId: () => 'env-a',
   supportsIssues: () => true,
   supportsIssueLinkedThreads: () => false,
   supportsLinkedThreadRefreshes: () => false,
   canScope: () => true,
   refreshSessionAccess: async () => { refreshAccessCalls += 1; },
   issueDetail: () => new Promise((_res, rej) => { rejectRpc = rej; })
  };
  const panel = makeIssueDetailPanel(Panel, conn, {
   onAccessDeniedOrDisabled: (localId, sourceClient, clientGen, err) => {
    accessEvents.push({ localId, sourceClient, clientGen, err });
   }
  });
  const pending = panel.loadDetail(true);
  panel.aboutToDisappear();
  rejectRpc(new wireMod.RpcFailure('Issues are not enabled on this server', true, 'IssueUnavailableError', 'tracker-unsupported'));
  await pending;
  assert.equal(refreshAccessCalls, 0, 'IssueUnavailableError must not call refreshSessionAccess');
  assert.equal(accessEvents.length, 1, 'post-unmount IssueUnavailableError must notify parent');
 }

 // 3. Reconnected client (generationValue() !== clientGen) ignores stale gen-1 Forbidden completely
 {
  let gen = 1;
  let refreshAccessCalls = 0;
  const accessEvents = [];
  let rejectStale;
  const conn = {
   ready: true,
   workflowsEnabled: false,
   sessionAccess: { authenticated: true, sessionId: 'sess-detail-3', permissions: ['orchestration:read'] },
   generationValue: () => gen,
   currentEnvironmentId: () => 'env-a',
   supportsIssues: () => true,
   supportsIssueLinkedThreads: () => false,
   supportsLinkedThreadRefreshes: () => false,
   canScope: () => true,
   refreshSessionAccess: async () => { refreshAccessCalls += 1; },
   issueDetail: () => new Promise((_res, rej) => { rejectStale = rej; })
  };
  const liveDetail = makeDetail();
  const panel = makeIssueDetailPanel(Panel, conn, {
   detail: liveDetail,
   onAccessDeniedOrDisabled: (localId, sourceClient, clientGen, err) => {
    accessEvents.push({ localId, sourceClient, clientGen, err });
   }
  });
  const stalePending = panel.loadDetail(true);
  gen = 2;
  rejectStale(new wireMod.RpcFailure('Forbidden', true, 'EnvironmentAuthorizationError', 'forbidden'));
  await stalePending;
  assert.equal(refreshAccessCalls, 0, 'stale gen-1 Forbidden must not refresh access');
  assert.equal(accessEvents.length, 0, 'stale gen-1 Forbidden must not call onAccessDeniedOrDisabled');
  assert.equal(panel.accessRevoked, false, 'stale gen-1 Forbidden must not revoke fresh generation');
  assert.equal(panel.detail, liveDetail, 'stale gen-1 Forbidden must not wipe detail');
 }

 // 4. Comment draft preservation across refresh, failed comment RPC, in-flight edits, and confirmed success
 {
  let failComment = true;
  let resolveComment;
  let submittedBodies = [];
  const detail = makeDetail();
  const conn = {
   ready: true,
   workflowsEnabled: false,
   sessionAccess: { authenticated: true, sessionId: 'sess-detail-4', permissions: ['orchestration:read', 'source-control:write'] },
   generationValue: () => 1,
   currentEnvironmentId: () => 'env-a',
   supportsIssues: () => true,
   supportsIssueLinkedThreads: () => false,
   supportsLinkedThreadRefreshes: () => false,
   canScope: () => true,
   issueDetail: async () => detail,
   commentOnIssue: async (_ref, body) => {
    submittedBodies.push(body);
    if (failComment) throw new Error('Network timeout');
    if (resolveComment) {
     await new Promise((resolve) => { resolveComment = resolve; });
    }
   }
  };
  const panel = makeIssueDetailPanel(Panel, conn, { detail });
  panel.syncViewState();
  const draftKey = panel.issueDraftKey();
  const rawDraft = '  Preserve leading & trailing spaces  ';
  panel.commentBody = rawDraft;
  panel.persistCommentDraft(rawDraft);

  // Refresh must preserve commentBody & retained draft
  await panel.loadDetail(true);
  assert.equal(panel.commentBody, rawDraft);
  assert.equal(retainedCommentDrafts.get(draftKey), rawDraft);

  // Failed comment RPC must preserve draft verbatim & surface mutationError
  await panel.submitComment();
  assert.deepEqual(submittedBodies, [rawDraft]);
  assert.equal(panel.commentBody, rawDraft, 'failed comment RPC must keep commentBody intact');
  assert.equal(retainedCommentDrafts.get(draftKey), rawDraft, 'failed comment RPC must keep retained draft');
  assert.ok(panel.mutationError.length > 0);

  // Confirmed success clears commentBody & retained draft when unchanged
  failComment = false;
  await panel.submitComment();
  assert.equal(panel.commentBody, '', 'confirmed success must clear submitted commentBody');
  assert.equal(retainedCommentDrafts.has(draftKey), false, 'confirmed success must delete retained draft');

  // If user edits draft while comment RPC is in flight, confirmed success preserves the newer edit
  panel.commentBody = 'first body';
  panel.persistCommentDraft('first body');
  resolveComment = () => {};
  const inFlight = panel.submitComment();
  await new Promise(setImmediate);
  panel.commentBody = 'first body + extra edit';
  panel.persistCommentDraft(panel.commentBody);
  resolveComment();
  await inFlight;
  assert.equal(panel.commentBody, 'first body + extra edit', 'newer user edit during in-flight comment must be preserved');
 }
});

test('Batch 7B IssuesPanel openTarget strict verification, single-consume nonce, and handleChildAccessOrUnavailable parent cache clearing', async () => {
 const { Panel, wireMod } = await buildIssuesPanelClass();
 const { Page } = await buildWorkflowIntegrationClass();

 let genA = 1;
 let refreshAccessA = 0;
 const clientA = {
  ready: true,
  workflowsEnabled: false,
  environmentLabel: 'Mac A',
  sessionAccess: { authenticated: true, sessionId: 'sess-list-a', permissions: ['orchestration:read', 'source-control:write'] },
  generationValue: () => genA,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  refreshSessionAccess: async () => { refreshAccessA += 1; },
  listIssues: async () => ({
   entries: [{
    tracker: 'github', host: 'github.com', scope: 'org/repo', key: '10', displayKey: '#10',
    title: 'Env A Issue', url: 'https://github.com/org/repo/issues/10', author: null,
    state: { category: 'open', name: 'Open' }, createdAt: '2026-11-28T00:00:00Z',
    updatedAt: '2026-11-28T00:01:00Z', closedAt: null, assignees: [], labels: [],
    commentCount: 0, projectId: 'proj-a', projectTitle: 'Proj A'
   }],
   nextCursors: {},
   trackers: [],
   scopes: [],
   errors: []
  })
 };
 const clientB = {
  ready: true,
  workflowsEnabled: false,
  environmentLabel: 'Mac B',
  sessionAccess: { authenticated: true, sessionId: 'sess-list-b', permissions: ['orchestration:read', 'source-control:write'] },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-b',
  supportsIssues: () => true,
  canScope: () => true,
  refreshSessionAccess: async () => {},
  listIssues: async () => ({
   entries: [{
    tracker: 'linear', host: 'linear.app', scope: 'ENG', key: 'ENG-2', displayKey: 'ENG-2',
    title: 'Env B Issue', url: 'https://linear.app/team/issue/ENG-2', author: null,
    state: { category: 'open', name: 'Open' }, createdAt: '2026-11-28T00:00:00Z',
    updatedAt: '2026-11-28T00:02:00Z', closedAt: null, assignees: [], labels: [],
    commentCount: 0, projectId: 'proj-b', projectTitle: 'Proj B'
   }],
   nextCursors: {},
   trackers: [],
   scopes: [],
   errors: []
  })
 };
 const clientOld = {
  ready: true,
  workflowsEnabled: false,
  environmentLabel: 'Old Mac',
  sessionAccess: { authenticated: true, sessionId: 'sess-list-old', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-old',
  supportsIssues: () => false,
  canScope: () => true,
  refreshSessionAccess: async () => {}
 };
 const registry = {
  clients: new Map([['loc-a', clientA], ['loc-b', clientB], ['loc-old', clientOld]]),
  select: async () => {}
 };
 const indexPage = makeWorkflowPage(Page, registry, {
  page: 'home-issues',
  environmentEntries: [
   { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false },
   { localId: 'loc-b', environmentId: 'env-b', label: 'Mac B', enabled: true, deleting: false },
   { localId: 'loc-old', environmentId: 'env-old', label: 'Old Mac', enabled: true, deleting: false }
  ]
 });

 const consumedNonces = [];
 const statusMessages = [];
 const panel = makeIssuesPanel(Panel, {
  connection: clientA,
  activeLocalId: 'loc-a',
  environments: indexPage.environmentEntries,
  connectionFor: (id) => registry.clients.get(id),
  onConsumeOpenTarget: (token) => { consumedNonces.push(token); },
  onStatus: (msg) => { statusMessages.push(msg); },
  onAccessDeniedOrDisabled: (localId, sourceClient, clientGen, err) => {
   indexPage.handleIssueAccessOrUnavailableError(localId, sourceClient, clientGen, err);
  }
 });

 // 1. Strict openTarget rejection: missing environmentId, mismatched environmentId, offline client, !supportsIssues
 panel.openTarget = {
  localId: 'loc-a', environmentId: '', projectId: 'proj-a', tracker: 'github', scope: 'org/repo', key: '10', nonce: 1
 };
 panel.openTargetChanged();
 assert.equal(panel.selected, undefined, 'missing environmentId must be rejected');
 assert.deepEqual(consumedNonces, [1]);

 panel.openTarget = {
  localId: 'loc-a', environmentId: 'env-wrong', projectId: 'proj-a', tracker: 'github', scope: 'org/repo', key: '10', nonce: 2
 };
 panel.openTargetChanged();
 assert.equal(panel.selected, undefined, 'mismatched environmentId must be rejected');
 assert.deepEqual(consumedNonces, [1, 2]);

 clientA.ready = false;
 panel.openTarget = {
  localId: 'loc-a', environmentId: 'env-a', projectId: 'proj-a', tracker: 'github', scope: 'org/repo', key: '10', nonce: 3
 };
 panel.openTargetChanged();
 assert.equal(panel.selected, undefined, 'offline client must be rejected');
 assert.deepEqual(consumedNonces, [1, 2, 3]);
 clientA.ready = true;

 panel.openTarget = {
  localId: 'loc-old', environmentId: 'env-old', projectId: 'proj-old', tracker: 'github', scope: 'org/repo', key: '10', nonce: 4
 };
 panel.openTargetChanged();
 assert.equal(panel.selected, undefined, '!supportsIssues() must be rejected');
 assert.deepEqual(consumedNonces, [1, 2, 3, 4]);
 assert.ok(statusMessages.length >= 4);

 // 2. Valid openTarget opens once and strictly ignores duplicate calls for the same nonce
 panel.openTarget = {
  localId: 'loc-a', environmentId: 'env-a', projectId: 'proj-a', tracker: 'github', host: 'github.com', scope: 'org/repo', key: '10', title: 'Env A Issue', nonce: 5
 };
 panel.openTargetChanged();
 assert.equal(panel.selected?.key, '10');
 assert.equal(panel.selected?.environmentId, 'env-a');
 assert.deepEqual(consumedNonces, [1, 2, 3, 4, 5]);

 panel.selected = undefined;
 panel.openTargetChanged();
 assert.equal(panel.selected, undefined, 'same nonce must never be consumed twice');
 assert.deepEqual(consumedNonces, [1, 2, 3, 4, 5]);

 // 3. Load both loc-a and loc-b entries, then verify handleChildAccessOrUnavailable generation guard & scoped cache clearing
 await panel.loadList(false);
 assert.equal(panel.filteredEntries.length, 2);
 assert.equal(panel.entriesByTarget.has('loc-a'), true);
 assert.equal(panel.entriesByTarget.has('loc-b'), true);

 // Reconnect loc-a to gen 2 -> stale gen-1 child Forbidden must NOT clear loc-a cache or bump Index.issueRevision
 genA = 2;
 panel.handleChildAccessOrUnavailable('loc-a', clientA, 1, new wireMod.RpcFailure('Forbidden', true, 'EnvironmentAuthorizationError', 'forbidden'));
 assert.equal(panel.entriesByTarget.has('loc-a'), true, 'stale generation error must not clear loc-a cache');
 assert.equal(panel.filteredEntries.length, 2);
 assert.equal(indexPage.issueRevision, 0);
 assert.equal(refreshAccessA, 0);

 // Matching gen-2 child Forbidden clears ONLY loc-a cache, preserves loc-b, refreshes access, and bumps Index.issueRevision
 panel.handleChildAccessOrUnavailable('loc-a', clientA, 2, new wireMod.RpcFailure('Forbidden', true, 'EnvironmentAuthorizationError', 'forbidden'));
 assert.equal(panel.entriesByTarget.has('loc-a'), false, 'matching gen error must clear loc-a cache');
 assert.equal(panel.entriesByTarget.has('loc-b'), true, 'loc-b cache must remain untouched');
 assert.deepEqual(panel.filteredEntries.map((e) => e.key), ['ENG-2']);
 assert.equal(indexPage.issueRevision, 1);
 assert.equal(refreshAccessA, 1);
});

test('Batch 7B Round 1 P1 #1: IssueDetailPanel reconnect/session isolation, read-permission hiding, and same-session older-comments paging', async () => {
 const { Panel } = await buildIssueDetailPanelClass();
 const makeDetail = (comments = [], commentsCursor = null, overrides = {}) => ({
  tracker: 'jira',
  host: 'acme.atlassian.net',
  scope: 'SUP',
  key: 'SUP-42',
  displayKey: 'SUP-42',
  title: 'Customer ticket',
  url: 'https://acme.atlassian.net/browse/SUP-42',
  author: { login: 'alice', name: 'Alice' },
  state: { category: 'open', name: 'Open' },
  createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:05:00Z',
  closedAt: null,
  assignees: [],
  labels: [],
  commentCount: comments.length,
  projectId: 'proj-1',
  projectTitle: 'Support',
  body: 'Confidential ticket description',
  comments,
  commentsCursor,
  events: [{ id: 'ev-1', kind: 'labeled', createdAt: '2026-11-28T00:00:30Z', actor: { login: 'alice', name: 'Alice' }, label: 'urgent' }],
  linkedPullRequests: [],
  writable: true,
  states: [{ category: 'open', name: 'Open' }, { category: 'closed', name: 'Closed' }],
  capabilities: { comment: true, edit: true, labels: true, assignees: true, reactions: false },
  viewerPermissions: { comment: true, edit: true, labels: true, assignees: true, setState: true },
  commentAudiences: true,
  ...overrides
 });

 const makeComment = (id, body, createdAt, audience = 'internal') => ({
  id,
  body,
  createdAt,
  updatedAt: createdAt,
  author: { login: 'agent', name: 'Agent' },
  audience
 });

 // 1. Gen-1 holds internal comments (+ paged older internal comment); reconnect to Gen-2 returning 0 comments on loadDetail(false) MUST NOT preserve Gen-1 comments
 {
  let gen = 1;
  let readPerm = true;
  let sessionId = 'sess-gen1';
  let detailResponse = makeDetail(
   [makeComment('c-gen1-internal', 'Internal gen-1 secret', '2026-11-28T00:03:00Z', 'internal')],
   'cursor-old-1'
  );
  const conn = {
   ready: true,
   workflowsEnabled: true,
   get sessionAccess() {
    return { authenticated: true, sessionId, scopes: readPerm === true ? ['orchestration:read'] : [] };
   },
   generationValue: () => gen,
   currentEnvironmentId: () => 'env-a',
   supportsIssues: () => true,
   supportsIssueLinkedThreads: () => true,
   supportsLinkedThreadRefreshes: () => false,
   canScope: (scope) => (scope === 'orchestration:read' ? readPerm : true),
   issueDetail: async () => detailResponse,
   issueComments: async () => ({
    comments: [makeComment('c-gen1-older', 'Older internal gen-1 secret', '2026-11-28T00:01:00Z', 'internal')],
    nextCursor: null
   }),
   issueLinkedThreads: async () => ({ threads: [{ threadId: 't-1', title: 'Linked thread' }] }),
   workflowRunsAbout: async () => ({ runs: [], questions: [] })
  };
  const panel = makeIssueDetailPanel(Panel, conn, {
   tracker: 'jira',
   host: 'acme.atlassian.net',
   scope: 'SUP',
   issueKey: 'SUP-42'
  });

  await panel.loadDetail(false);
  assert.deepEqual(panel.comments.map((c) => c.id), ['c-gen1-internal']);
  await panel.loadOlderComments();
  assert.deepEqual(panel.comments.map((c) => c.id), ['c-gen1-older', 'c-gen1-internal']);
  assert.equal(panel.timelineItems.filter((i) => i.kind === 'comment').length, 2);

  // Reconnect to Gen-2 with 0 visible comments
  gen = 2;
  sessionId = 'sess-gen2';
  detailResponse = makeDetail([], null, { events: [] });

  // onRefreshTick immediately clears stale gen-1 detail before gen-2 finishes
  await panel.loadDetail(false);
  assert.deepEqual(panel.comments, [], 'Gen-2 loadDetail(false) must never preserve Gen-1 internal comments');
  assert.deepEqual(panel.timelineItems, [], 'Gen-2 timelineItems must not contain Gen-1 comments');
  assert.deepEqual(panel.loadedOlderComments, [], 'loadedOlderComments must be cleared across generation change');
  assert.equal(panel.commentsCursor, null);

  // 2. When canScope('orchestration:read') becomes undefined or false, syncViewState() / loadDetail() MUST clear protected detail
  detailResponse = makeDetail([makeComment('c-secret', 'Protected comment', '2026-11-28T00:04:00Z')], null);
  await panel.loadDetail(false);
  assert.equal(panel.detail?.body, 'Confidential ticket description');
  assert.equal(panel.comments.length, 1);
  assert.equal(panel.linkedThreads.length, 1);

  readPerm = undefined;
  panel.syncViewState();
  assert.equal(panel.permissionPending, true);
  assert.equal(panel.canReadIssues, false);
  assert.equal(panel.detail, undefined, 'undefined orchestration:read must clear detail');
  assert.equal(panel.summary, undefined);
  assert.deepEqual(panel.comments, []);
  assert.deepEqual(panel.timelineItems, []);
  assert.deepEqual(panel.linkedThreads, []);
  assert.equal(panel.displayTitleText, '');

  // Restore permission, reload, then flip to false and verify loadDetail() also clears
  readPerm = true;
  await panel.loadDetail(false);
  assert.equal(panel.detail?.body, 'Confidential ticket description');
  assert.equal(panel.comments.length, 1);

  readPerm = false;
  await panel.loadDetail(false);
  assert.equal(panel.permissionDenied, true);
  assert.equal(panel.canReadIssues, false);
  assert.equal(panel.detail, undefined, 'false orchestration:read must clear detail');
  assert.deepEqual(panel.comments, []);
  assert.deepEqual(panel.timelineItems, []);
  assert.equal(panel.displayTitleText, '');
 }

 // 3. Explicit loadOlderComments() within SAME (client, generation, envId, sessionSig, targetKey) prepends older pages, survives loadDetail(false), and clears on loadDetail(true)
 {
  const c1 = makeComment('c1', 'First', '2026-11-28T00:01:00Z', 'public');
  const c2 = makeComment('c2', 'Second', '2026-11-28T00:02:00Z', 'public');
  const c3 = makeComment('c3', 'Third', '2026-11-28T00:03:00Z', 'public');
  const c4 = makeComment('c4', 'Fourth', '2026-11-28T00:04:00Z', 'public');
  let detailComments = [c3];
  const pagesByCursor = new Map([
   ['cur-2', { comments: [c2], nextCursor: 'cur-1' }],
   ['cur-1', { comments: [c1], nextCursor: null }]
  ]);
  const conn = {
   ready: true,
   workflowsEnabled: false,
   sessionAccess: { authenticated: true, sessionId: 'same-sess', scopes: ['orchestration:read'] },
   generationValue: () => 5,
   currentEnvironmentId: () => 'env-a',
   supportsIssues: () => true,
   supportsIssueLinkedThreads: () => false,
   supportsLinkedThreadRefreshes: () => false,
   canScope: () => true,
   issueDetail: async () => makeDetail(detailComments, 'cur-2', { events: [] }),
   issueComments: async (_ref, cursor) => pagesByCursor.get(cursor)
  };
  const panel = makeIssueDetailPanel(Panel, conn, {
   tracker: 'jira',
   host: 'acme.atlassian.net',
   scope: 'SUP',
   issueKey: 'SUP-42'
  });

  await panel.loadDetail(false);
  assert.deepEqual(panel.comments.map((c) => c.id), ['c3']);
  assert.equal(panel.commentsCursor, 'cur-2');

  await panel.loadOlderComments();
  assert.deepEqual(panel.comments.map((c) => c.id), ['c2', 'c3']);
  assert.equal(panel.commentsCursor, 'cur-1');

  await panel.loadOlderComments();
  assert.deepEqual(panel.comments.map((c) => c.id), ['c1', 'c2', 'c3']);
  assert.equal(panel.commentsCursor, null);

  // Same-session non-manual refresh merges explicitly paged older comments with latest tail
  detailComments = [c3, c4];
  await panel.loadDetail(false);
  assert.deepEqual(panel.comments.map((c) => c.id), ['c1', 'c2', 'c3', 'c4']);

  // Manual refresh loadDetail(true) clears loadedOlderComments and resets to server tail + cursor
  await panel.loadDetail(true);
  assert.deepEqual(panel.loadedOlderComments, []);
  assert.deepEqual(panel.comments.map((c) => c.id), ['c3', 'c4']);
  assert.equal(panel.commentsCursor, 'cur-2');
 }
});

test('Batch 7B Round 1 P1 #2: IssuesPanel create sheet pins target on offline or write-scope loss without falling back to Env B', async () => {
 const { Panel } = await buildIssuesPanelClass();
 let writeA = true;
 const createdA = [];
 const createdB = [];
 const clientA = {
  ready: true,
  sessionAccess: { authenticated: true, sessionId: 'sess-pin-a', permissions: ['orchestration:read', 'source-control:write'] },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: (scope) => (scope === 'source-control:write' ? writeA : true),
  listIssues: async () => ({
   entries: [],
   nextCursors: {},
   trackers: [{ tracker: 'github', host: 'github.com', configured: true, capabilities: { templates: true } }],
   scopes: [{ projectId: 'proj-a', tracker: 'github', host: 'github.com', scope: 'org/repo-a' }],
   errors: []
  }),
  issueTemplates: async () => ({ templates: [], externalTemplates: [], blankIssuesEnabled: true }),
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false }),
  createIssue: async (req) => { createdA.push(req); return { key: '101', displayKey: '#101', url: 'https://github.com/org/repo-a/issues/101' }; }
 };
 const clientB = {
  ready: true,
  sessionAccess: { authenticated: true, sessionId: 'sess-pin-b', permissions: ['orchestration:read', 'source-control:write'] },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-b',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   entries: [],
   nextCursors: {},
   trackers: [{ tracker: 'github', host: 'github.com', configured: true, capabilities: { templates: true } }],
   scopes: [{ projectId: 'proj-b', tracker: 'github', host: 'github.com', scope: 'org/repo-b' }],
   errors: []
  }),
  issueTemplates: async () => ({ templates: [], externalTemplates: [], blankIssuesEnabled: true }),
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false }),
  createIssue: async (req) => { createdB.push(req); return { key: '202', displayKey: '#202', url: 'https://github.com/org/repo-b/issues/202' }; }
 };
 const clients = new Map([['loc-a', clientA], ['loc-b', clientB]]);
 const panel = makeIssuesPanel(Panel, {
  connection: clientA,
  activeLocalId: 'loc-a',
  environments: [
   { localId: 'loc-a', environmentId: 'env-a', label: 'Env A', enabled: true, deleting: false },
   { localId: 'loc-b', environmentId: 'env-b', label: 'Env B', enabled: true, deleting: false }
  ],
  projects: [
   { localId: 'loc-a', environmentId: 'env-a', environmentLabel: 'Env A', id: 'proj-a', label: 'Proj A', workspaceRoot: '/a' },
   { localId: 'loc-b', environmentId: 'env-b', environmentLabel: 'Env B', id: 'proj-b', label: 'Proj B', workspaceRoot: '/b' }
  ],
  connectionFor: (id) => clients.get(id)
 });

 await panel.loadList(false);
 panel.openCreateSheet();
 await new Promise(setImmediate);
 const optA = panel.createScopeOptions.find((o) => o.localId === 'loc-a');
 const optB = panel.createScopeOptions.find((o) => o.localId === 'loc-b');
 assert.ok(optA && optB, 'both Env A and Env B must be writable create options initially');
 panel.selectCreateScope(optA.key);
 await new Promise(setImmediate);

 panel.createTitle = 'Critical Env A Issue';
 panel.createBody = '  Keep exact body indentation  ';
 assert.equal(panel.createSelectedScopeKey, optA.key);
 assert.equal(panel.createTargetInvalid, false);
 assert.equal(panel.canSubmitCreateIssue(), true);

 // 1. Env A drops offline while create sheet is open -> MUST stay pinned to Env A, mark invalid, preserve draft, and refuse submit
 clientA.ready = false;
 panel.syncViewState();
 assert.equal(panel.createSelectedScopeKey, optA.key, 'createSelectedScopeKey must remain pinned to Env A');
 assert.equal(panel.createTargetInvalid, true);
 assert.equal(panel.createTitle, 'Critical Env A Issue');
 assert.equal(panel.createBody, '  Keep exact body indentation  ');
 assert.equal(panel.canSubmitCreateIssue(), false);
 await panel.submitCreateIssue();
 assert.equal(createdA.length, 0);
 assert.equal(createdB.length, 0, 'submitCreateIssue must NEVER fall back to Env B');
 assert.equal(panel.createTitle, 'Critical Env A Issue');
 assert.equal(panel.createBody, '  Keep exact body indentation  ');
 assert.ok(panel.createError.length > 0);

 // 2. Env A comes back online but loses source-control:write -> STILL pinned & invalid, 0 createIssue calls
 clientA.ready = true;
 writeA = false;
 panel.syncViewState();
 assert.equal(panel.createSelectedScopeKey, optA.key);
 assert.equal(panel.createTargetInvalid, true);
 assert.equal(panel.canSubmitCreateIssue(), false);
 await panel.submitCreateIssue();
 assert.equal(createdA.length, 0);
 assert.equal(createdB.length, 0, 'write-scope loss on Env A must NEVER fall back to Env B');

 // 3. Closing and reopening create sheet with unsent draft keeps Env A pinned & invalid
 panel.closeCreateSheet();
 panel.openCreateSheet();
 assert.equal(panel.createSelectedScopeKey, optA.key);
 assert.equal(panel.createTargetInvalid, true);
 assert.equal(panel.createTitle, 'Critical Env A Issue');
 assert.equal(panel.createBody, '  Keep exact body indentation  ');

 // 4. Restoring Env A write permission clears createTargetInvalid
 writeA = true;
 panel.syncViewState();
 await new Promise(setImmediate);
 assert.equal(panel.createTargetInvalid, false);
 assert.equal(panel.createSelectedScopeKey, optA.key);
});

test('Batch 7B Round 1 P1 #3: Index beginDraft explicit boolean, atomic prompt commit, and strict startIssueAgentTask guards', async () => {
 const projectsMod = await import(projectsUrl);
 const issuesSource = (await readFile(new URL('../entry/src/main/ets/protocol/Issues.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
 const issuesMod = await import(data(compile(issuesSource)));
 const bindEnvMethod = source.slice(
  source.indexOf('  private bindEnvironment(): void'),
  source.indexOf('  private workspace(): WorkspaceActions')
 );
 const beginDraftMethod = source.slice(
  source.indexOf('  private async beginDraft('),
  source.indexOf('  private refreshAttachments(): void')
 );
 const startIssueMethod = source.slice(
  source.indexOf('  private async startIssueAgentTask('),
  source.indexOf('  private optionalRegistry()')
 );
 const compiled = ts.transpileModule(
  'let client = initialClient;\n' +
  'const bindClient = (next) => { if (next) client = next; };\n' +
  'return class { ' +
  bindEnvMethod + '\n' +
  beginDraftMethod + '\n' +
  startIssueMethod + ' }',
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
 ).outputText;

 let uuidSeq = 0;
 let operatePermA = true;
 let operatePermB = true;
 const makeClient = (id, envId, label, canOperateFn) => ({
  id,
  ready: true,
  environmentLabel: label,
  draftScope: '',
  attachments: [],
  attachment: undefined,
  worktreeSetup: undefined,
  connectionPending: false,
  reconnectPending: false,
  scratchWorkspaceRoot: '',
  shell: { liveSynced: true, hasSnapshot: true, threads: [], projects: [] },
  generationValue: () => 1,
  currentEnvironmentId: () => envId,
  canScope: (scope) => (scope === 'orchestration:operate' ? canOperateFn() : true),
  supports: () => false,
  clearWorktreeSetup() { this.worktreeSetup = undefined; },
  bindDraftAttachments() {}
 });
 const clientA = makeClient('loc-a', 'env-a', 'Mac A', () => operatePermA);
 clientA.shell.projects = [
  { id: 'proj-a', label: 'Proj A', workspaceRoot: '/a' },
  { id: 'proj-archived', label: 'Archived A', workspaceRoot: '/a-old', archivedAt: '2026-11-01T00:00:00Z' }
 ];
 const clientB = makeClient('loc-b', 'env-b', 'Mac B', () => operatePermB);
 clientB.shell.projects = [{ id: 'proj-b', label: 'Proj B', workspaceRoot: '/b' }];

 const Page = new Function(
  'initialClient',
  'util',
  'draftSettings',
  'emptyWorkMap',
  'emptyLiveThinkingRow',
  'emptyFloatingCapsule',
  'attachPendingSubagentRequests',
  'buildProjectGroups',
  'workspacePrefs',
  'scopedProjectView',
  'scopedThreadView',
  'samePath',
  'AttachmentPicker',
  'issueSessionIdentityKey',
  'issueSessionPrincipalKey',
  compiled
 )(
  clientA,
  { generateRandomUUID: () => 'draft-' + String(++uuidSeq) },
  (existing) => existing.settings || { modelSelection: { instanceId: 'i1', model: 'm1' }, runtimeMode: 'auto', interactionMode: 'default' },
  emptyWorkMap,
  emptyLiveThinkingRow,
  () => ({}),
  attachPendingSubagentRequests,
  projectsMod.buildProjectGroups,
  { projectGroupingMode: 'flat' },
  projectsMod.scopedProjectView,
  projectsMod.scopedThreadView,
  projectsMod.samePath,
  class {
   constructor(owner) { this.owner = owner; }
   belongsTo(c) { return this.owner === c; }
   clear() {}
   canRetry() { return false; }
  },
  issuesMod.issueSessionIdentityKey,
  issuesMod.issueSessionPrincipalKey
 );

 let page;
 const bindObservations = [];
 const registry = {
  directory: {
   selectedLocalId: 'loc-a',
   entries: [
    { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', base: 'https://a.test', enabled: true, deleting: false },
    { localId: 'loc-b', environmentId: 'env-b', label: 'Mac B', base: 'https://b.test', enabled: true, deleting: false }
   ]
  },
  clients: new Map([['loc-a', clientA], ['loc-b', clientB]]),
  entryVisible: () => true,
  select: async (id) => {
   registry.directory.selectedLocalId = id;
   bindObservations.push({
    targetId: id,
    preserveDepth: page.preservePageDuringEnvSelectDepth,
    pageBeforeBind: page.page
   });
   page.bindEnvironment();
   bindObservations[bindObservations.length - 1].pageAfterBind = page.page;
  }
 };

 let defaultsCalls = 0;
 let defaultsHandler = async () => ({
  modelSelection: { instanceId: 'inst-1', model: 'model-1' },
  runtimeMode: 'auto',
  workspace: { worktreePath: '' }
 });
 const persistedPrompts = [];
 const loadBranchesCalls = [];

 page = Object.assign(new Page(), {
  alive: true,
  busy: false,
  unknown: false,
  page: 'home-issues',
  homeTabDetailOpen: true,
  selectedLocalId: 'loc-a',
  projectId: 'proj-a',
  threadId: 'existing-thread-1',
  draftMode: false,
  activeDraftId: '',
  prompt: 'existing thread prompt',
  draftContext: [],
  draftRecords: [],
  draftWorkspace: { worktreePath: '' },
  attachments: [],
  models: [{ instanceId: 'inst-1', model: 'model-1' }],
  status: '',
  panelOpen: false,
  panel: '',
  issueNavEpoch: 0,
  workflowNavEpoch: 0,
  preservePageDuringEnvSelectDepth: 0,
  environmentEntries: registry.directory.entries,
  scopedProjects: [
   { localId: 'loc-a', environmentId: 'env-a', id: 'proj-a', label: 'Proj A', workspaceRoot: '/a' },
   { localId: 'loc-a', environmentId: 'env-a', id: 'proj-archived', label: 'Archived A', workspaceRoot: '/a-old', archivedAt: '2026-11-01T00:00:00Z' },
   { localId: 'loc-b', environmentId: 'env-b', id: 'proj-b', label: 'Proj B', workspaceRoot: '/b' }
  ],
  scopedThreads: [],
  projects: clientA.shell.projects,
  pickers: new Map(),
  picker: { clear() {}, canRetry: () => false },
  textDrafts: new Map(),
  contextDrafts: new Map(),
  source: { update() {} },
  savingShare: false,
  registry: () => registry,
  draftKey: () => page.selectedLocalId + '\nT:' + page.threadId,
  newDraftDefaults: async (pid) => { defaultsCalls += 1; return await defaultsHandler(pid); },
  resolveDraftModelChoice: (choice, fallback) => choice || fallback || { instanceId: 'inst-1', model: 'model-1' },
  stopBrowserPreviewWatch: () => {},
  rememberProject: () => {},
  draftRecord: () => ({ draftId: page.activeDraftId, localId: page.selectedLocalId, projectId: page.projectId, text: page.prompt }),
  persistDraft: async () => { persistedPrompts.push(page.prompt); },
  loadBranches: async () => { loadBranchesCalls.push(page.selectedLocalId + ':' + page.projectId); },
  loadDraftRepositories: async () => {},
  openProjectPicker: () => { page.page = 'choose-project'; },
  clearInlineMention: () => {},
  syncProjectFilter: () => {},
  ensureBrowserPreviewWatch: () => {},
  refreshFloatingCapsule: () => {},
  resolveActiveModel: () => {},
  currentWorkspace: () => undefined,
  incomingPairing: () => {}
 });

 // 1. Archived project -> refuses before beginDraft, preserves existing thread prompt and page
 await page.startIssueAgentTask('loc-a', 'proj-archived', 'Should not overwrite', 'env-a');
 assert.equal(defaultsCalls, 0);
 assert.equal(page.prompt, 'existing thread prompt');
 assert.equal(page.threadId, 'existing-thread-1');
 assert.equal(page.page, 'home-issues');
 assert.equal(page.draftMode, false);

 // 2. beginDraft fails via rejected newDraftDefaults -> returns false, does NOT overwrite prompt or navigate to chat
 defaultsHandler = async () => { throw new Error('server disconnected'); };
 await page.startIssueAgentTask('loc-a', 'proj-a', 'Should not overwrite on error', 'env-a');
 assert.equal(defaultsCalls, 1);
 assert.equal(page.prompt, 'existing thread prompt');
 assert.equal(page.threadId, 'existing-thread-1');
 assert.equal(page.page, 'home-issues');
 assert.equal(page.draftMode, false);

 // 3. Navigation superseded while beginDraft awaits newDraftDefaults -> canCommit returns false, prompt & page untouched
 let resolveDefaults;
 defaultsHandler = () => new Promise((resolve) => { resolveDefaults = resolve; });
 const pendingSuperseded = page.startIssueAgentTask('loc-a', 'proj-a', 'Stale nav prompt', 'env-a');
 await new Promise(setImmediate);
 assert.equal(typeof resolveDefaults, 'function');
 page.issueNavEpoch += 1;
 resolveDefaults({ modelSelection: { instanceId: 'inst-1', model: 'model-1' }, runtimeMode: 'auto', workspace: { worktreePath: '' } });
 await pendingSuperseded;
 assert.equal(page.prompt, 'existing thread prompt', 'superseded nav must not overwrite prompt');
 assert.equal(page.threadId, 'existing-thread-1');
 assert.equal(page.page, 'home-issues', 'superseded nav must not navigate to chat');
 assert.equal(page.draftMode, false);

 // 4. Explicit localId removed from registry.clients -> MUST abort without falling back to selectedLocalId ('loc-a')
 defaultsCalls = 0;
 defaultsHandler = async () => ({
  modelSelection: { instanceId: 'inst-1', model: 'model-1' },
  runtimeMode: 'auto',
  workspace: { worktreePath: '' }
 });
 await page.startIssueAgentTask('loc-removed', 'proj-a', 'Must not target loc-a', 'env-a');
 assert.equal(defaultsCalls, 0, 'removed explicit localId must never fall back to selectedLocalId');
 assert.equal(page.prompt, 'existing thread prompt');
 assert.equal(page.page, 'home-issues');
 assert.match(page.status, /不可用/);

 // 5. canScope('orchestration:operate') !== true (false and undefined) -> aborts fail-closed
 for (const deniedPerm of [false, undefined]) {
  operatePermA = deniedPerm;
  await page.startIssueAgentTask('loc-a', 'proj-a', 'No operate perm', 'env-a');
  assert.equal(defaultsCalls, 0, `operatePerm=${String(deniedPerm)} must fail closed`);
  assert.equal(page.prompt, 'existing thread prompt');
  assert.equal(page.page, 'home-issues');
  assert.equal(page.draftMode, false);
 }
 operatePermA = true;

 // 6. Happy path: cross-env switch preserves page during select->bindEnvironment, commits draft atomically with prompt, navigates to chat
 await page.startIssueAgentTask('loc-b', 'proj-b', 'Fix issue #42 end-to-end', 'env-b');
 assert.equal(bindObservations.length, 1);
 assert.equal(bindObservations[0].targetId, 'loc-b');
 assert.equal(bindObservations[0].preserveDepth, 1, 'preservePageDuringEnvSelectDepth must be > 0 during select/bind');
 assert.equal(bindObservations[0].pageAfterBind, 'home-issues', 'bindEnvironment must not clobber page during switch');
 assert.equal(page.preservePageDuringEnvSelectDepth, 0, 'preservePageDuringEnvSelectDepth must be restored after select');
 assert.equal(page.selectedLocalId, 'loc-b');
 assert.equal(page.projectId, 'proj-b');
 assert.equal(page.draftMode, true);
 assert.equal(page.threadId, '');
 assert.equal(page.prompt, 'Fix issue #42 end-to-end');
 assert.equal(page.draftRecords[0].text, 'Fix issue #42 end-to-end', 'draft record must be created atomically with initialPrompt');
 assert.deepEqual(persistedPrompts, ['Fix issue #42 end-to-end']);
 assert.equal(page.page, 'chat');
 assert.equal(page.homeTabDetailOpen, false);
 assert.deepEqual(loadBranchesCalls, ['loc-b:proj-b']);
 // Existing thread's unsent prompt on loc-a was preserved in textDrafts
 assert.equal(page.textDrafts.get('loc-a\nT:existing-thread-1'), 'existing thread prompt');
});

test('Batch 7B Round 1 P1 #4: IssuesPanel immediately purges unauthorized Env B cache while viewing Env A detail', async () => {
 const { Panel } = await buildIssuesPanelClass();
 for (const trigger of ['scopeChanged', 'onRefreshTick']) {
  let canReadB = true;
  const clientA = {
   ready: true,
   sessionAccess: { authenticated: true, sessionId: 'sess-purge-a', permissions: ['orchestration:read'] },
   generationValue: () => 1,
   currentEnvironmentId: () => 'env-a',
   supportsIssues: () => true,
   canScope: () => true,
   listIssues: async () => ({
    entries: [{
     tracker: 'github', host: 'github.com', scope: 'org/repo', key: '10', displayKey: '#10',
     title: 'Env A Issue', url: 'https://github.com/org/repo/issues/10', author: null,
     state: { category: 'open', name: 'Open' }, createdAt: '2026-11-28T00:00:00Z',
     updatedAt: '2026-11-28T00:01:00Z', closedAt: null, assignees: [], labels: [],
     commentCount: 0, projectId: 'proj-a', projectTitle: 'Proj A'
    }],
    nextCursors: {}, trackers: [], scopes: [], errors: []
   })
  };
  const clientB = {
   ready: true,
   sessionAccess: { authenticated: true, sessionId: 'sess-purge-b', permissions: ['orchestration:read'] },
   generationValue: () => 1,
   currentEnvironmentId: () => 'env-b',
   supportsIssues: () => true,
   canScope: (scope) => (scope === 'orchestration:read' ? canReadB : true),
   listIssues: async () => ({
    entries: [{
     tracker: 'linear', host: 'linear.app', scope: 'SEC', key: 'SEC-9', displayKey: 'SEC-9',
     title: 'Restricted Env B Issue', url: 'https://linear.app/sec/issue/SEC-9', author: null,
     state: { category: 'open', name: 'Open' }, createdAt: '2026-11-28T00:00:00Z',
     updatedAt: '2026-11-28T00:02:00Z', closedAt: null, assignees: [], labels: [],
     commentCount: 0, projectId: 'proj-b', projectTitle: 'Proj B'
    }],
    nextCursors: {}, trackers: [], scopes: [], errors: []
   })
  };
  const clients = new Map([['loc-a', clientA], ['loc-b', clientB]]);
  const panel = makeIssuesPanel(Panel, {
   connection: clientA,
   activeLocalId: 'loc-a',
   environments: [
    { localId: 'loc-a', environmentId: 'env-a', label: 'Env A', enabled: true, deleting: false },
    { localId: 'loc-b', environmentId: 'env-b', label: 'Env B', enabled: true, deleting: false }
   ],
   connectionFor: (id) => clients.get(id)
  });

  await panel.loadList(false);
  assert.equal(panel.filteredEntries.length, 2);
  const envAEntry = panel.filteredEntries.find((e) => e.localId === 'loc-a');
  assert.ok(envAEntry);

  // Open Env A detail -> selected !== undefined
  panel.openIssueEntry(envAEntry);
  assert.equal(panel.selected?.key, '10');

  // Revoke Env B's orchestration:read while detail is open
  canReadB = false;
  panel[trigger]();

  assert.equal(panel.entriesByTarget.has('loc-b'), false, `${trigger}: Env B cache must be purged immediately while detail is open`);
  assert.deepEqual(panel.filteredEntries.map((e) => e.localId), ['loc-a'], `${trigger}: Env B rows must vanish from filteredEntries immediately`);
  assert.equal(panel.listStaleWhileDetailOpen, true);

  // Close detail -> must never display Env B's restricted issue
  panel.closeDetail();
  assert.equal(panel.selected, undefined);
  assert.equal(panel.entriesByTarget.has('loc-b'), false);
  assert.deepEqual(panel.filteredEntries.map((e) => e.localId), ['loc-a']);
 }
});

test('Batch 7B Round 1 P1 #5: IssuesPanel openFromTarget matches host strictly and never copies cached host when host is omitted', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const clientA = {
  ready: true,
  sessionAccess: { authenticated: true, sessionId: 'sess-host-a', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   entries: [{
    tracker: 'github', host: 'old.host', scope: 'org/repo', key: '42', displayKey: '#42',
    title: 'Old Host Cached Title', url: 'https://old.host/org/repo/issues/42', author: null,
    state: { category: 'open', name: 'Open' }, createdAt: '2026-11-28T00:00:00Z',
    updatedAt: '2026-11-28T00:01:00Z', closedAt: null, assignees: [], labels: [],
    commentCount: 3, projectId: 'proj-a', projectTitle: 'Proj A'
   }],
   nextCursors: {}, trackers: [], scopes: [], errors: []
  })
 };
 const panel = makeIssuesPanel(Panel, {
  connection: clientA,
  activeLocalId: 'loc-a',
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Env A', enabled: true, deleting: false }],
  connectionFor: (id) => (id === 'loc-a' ? clientA : undefined)
 });

 await panel.loadList(false);
 assert.equal(panel.entriesByTarget.get('loc-a')?.[0]?.host, 'old.host');

 // 1. Deep-link for new.host/org/repo#42 MUST NOT match old.host's cached entry
 panel.openTarget = {
  localId: 'loc-a',
  environmentId: 'env-a',
  projectId: 'proj-a',
  tracker: 'github',
  host: 'new.host',
  scope: 'org/repo',
  key: '42',
  title: 'New Host Deep Link',
  url: 'https://new.host/org/repo/issues/42',
  nonce: 1
 };
 panel.openTargetChanged();
 assert.equal(panel.selected?.host, 'new.host', 'explicit new.host must be preserved');
 assert.equal(panel.selected?.title, 'New Host Deep Link', 'must not match old.host cached entry');

 // 2. Deep-link with omitted host: '' MUST NOT copy cached old.host into selected.host
 panel.openTarget = {
  localId: 'loc-a',
  environmentId: 'env-a',
  projectId: 'proj-a',
  tracker: 'github',
  host: '',
  scope: 'org/repo',
  key: '42',
  title: 'Default Host Deep Link',
  nonce: 2
 };
 panel.openTargetChanged();
 assert.equal(panel.selected?.host, '', 'omitted host must stay empty so server resolves default host');

 // 3. Ambiguous multi-host cache with omitted host: '' must not pick either host or summary
 panel.entriesByTarget.get('loc-a').push({
  tracker: 'github', host: 'other.host', scope: 'org/repo', key: '42', displayKey: '#42',
  title: 'Other Host Title', url: 'https://other.host/org/repo/issues/42', author: null,
  state: { category: 'open', name: 'Open' }, createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:02:00Z', closedAt: null, assignees: [], labels: [],
  commentCount: 5, projectId: 'proj-a', projectTitle: 'Proj A', localId: 'loc-a', environmentId: 'env-a'
 });
 panel.openTarget = {
  localId: 'loc-a',
  environmentId: 'env-a',
  projectId: 'proj-a',
  tracker: 'github',
  host: '',
  scope: 'org/repo',
  key: '42',
  title: 'Ambiguous Default Host',
  nonce: 3
 };
 panel.openTargetChanged();
 assert.equal(panel.selected?.host, '');
 assert.equal(panel.selected?.title, 'Ambiguous Default Host');
});

test('Batch 7B Round 1 P1 #6: IssueTrackerSettingsPanel immediately purges snapshot on Forbidden/Unavailable, exits detail, refreshes access when unmounted, and ignores stale gen errors', async () => {
 const { Panel, wireMod } = await buildIssueTrackerSettingsPanelClass();
 const makeTrackerList = (boundScopes = ['ENG']) => ({
  trackers: [{
   tracker: 'linear',
   displayName: 'Linear',
   accountId: 'acc-1',
   connected: true,
   workspace: 'Acme',
   account: { login: 'alice', name: 'Alice' },
   credential: { label: 'API Key', placeholder: 'lin_api_...', fields: [] },
   fields: {},
   scopes: [{ key: 'ENG', name: 'Engineering' }, { key: 'OPS', name: 'Operations' }]
  }],
  accounts: [],
  bindings: {},
  accountBindings: {
   'proj-1': { tracker: 'linear', accountId: 'acc-1', scope: boundScopes[0] || '', additionalScopes: boundScopes.slice(1) }
  }
 });

 let gen = 1;
 let refreshAccessCalls = 0;
 let listHandler = async () => makeTrackerList(['ENG']);
 const connA = {
  ready: true,
  sessionAccess: { authenticated: true, sessionId: 'sess-tracker-6', permissions: ['orchestration:read', 'settings:write'] },
  generationValue: () => gen,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  supportsIssueTrackerAccounts: () => true,
  canScope: () => true,
  refreshSessionAccess: async () => { refreshAccessCalls += 1; },
  listIssueTrackers: () => listHandler()
 };
 const panel = makeIssueTrackerSettingsPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  projects: [{ localId: 'loc-a', environmentId: 'env-a', id: 'proj-1', label: 'Proj 1', workspaceRoot: '/p1' }],
  connectionFor: (id) => (id === 'loc-a' ? connA : undefined)
 });

 // 1. Initial load populates tracker accounts + bindings, enter detail mode
 await panel.refreshAll();
 assert.equal(panel.snapshotFor('loc-a')?.list?.trackers.length, 1);
 assert.equal(panel.snapshotFor('loc-a')?.canRead, true);
 assert.equal(panel.snapshotFor('loc-a')?.canWrite, true);
 panel.openTrackerDetail('loc-a', panel.snapshotFor('loc-a').list.trackers[0], false);
 assert.equal(panel.isDetailMode(), true);
 assert.equal(panel.selectedLocalId, 'loc-a');

 // 2. Refresh fails with EnvironmentAuthorizationError (Forbidden) -> IMMEDIATELY clears list/canRead/canWrite, exits detail mode, refreshes session access
 listHandler = async () => {
  throw new wireMod.RpcFailure('Forbidden', true, 'EnvironmentAuthorizationError', 'forbidden');
 };
 await panel.refreshEnvironment('loc-a');
 const snapAfterForbidden = panel.snapshotFor('loc-a');
 assert.equal(snapAfterForbidden.list, undefined, 'Forbidden must immediately purge snapshot list');
 assert.equal(snapAfterForbidden.canRead, false);
 assert.equal(snapAfterForbidden.canWrite, false);
 assert.equal(snapAfterForbidden.supportsAccounts, false);
 assert.equal(panel.selectedLocalId, '', 'Forbidden must exit detail mode for revoked localId');
 assert.equal(panel.isDetailMode(), false);
 assert.equal(refreshAccessCalls, 1);

 // 3. IssueUnavailableError also immediately purges snapshot & exits detail WITHOUT calling refreshSessionAccess
 listHandler = async () => makeTrackerList(['ENG']);
 await panel.refreshEnvironment('loc-a');
 panel.openTrackerDetail('loc-a', panel.snapshotFor('loc-a').list.trackers[0], false);
 assert.equal(panel.isDetailMode(), true);
 listHandler = async () => {
  throw new wireMod.RpcFailure('Issues disabled', true, 'IssueUnavailableError', 'disabled');
 };
 await panel.refreshEnvironment('loc-a');
 assert.equal(panel.snapshotFor('loc-a').list, undefined);
 assert.equal(panel.snapshotFor('loc-a').canRead, false);
 assert.equal(panel.snapshotFor('loc-a').canWrite, false);
 assert.equal(panel.isDetailMode(), false);
 assert.equal(refreshAccessCalls, 1, 'IssueUnavailableError must not call refreshSessionAccess');

 // 4. Unmounted panel receiving matching-gen Forbidden STILL calls refreshSessionAccess()
 let rejectUnmounted;
 listHandler = () => new Promise((_res, rej) => { rejectUnmounted = rej; });
 const pendingUnmounted = panel.refreshEnvironment('loc-a');
 await new Promise(setImmediate);
 panel.aboutToDisappear();
 assert.equal(panel.alive, false);
 rejectUnmounted(new wireMod.RpcFailure('Forbidden', true, 'EnvironmentAuthorizationError', 'forbidden'));
 await pendingUnmounted;
 assert.equal(refreshAccessCalls, 2, 'unmounted Forbidden for live generation must still call refreshSessionAccess');

 // 5. Stale gen-1 Forbidden after reconnect to gen-2 is IGNORED completely
 panel.alive = true;
 gen = 1;
 listHandler = async () => makeTrackerList(['ENG']);
 await panel.refreshAll();
 let rejectStaleGen1;
 listHandler = () => new Promise((_res, rej) => { rejectStaleGen1 = rej; });
 const staleRefresh = panel.loadEnvironment({ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false });
 await new Promise(setImmediate);
 // Reconnect to gen 2 before gen-1 Forbidden settles
 gen = 2;
 listHandler = async () => makeTrackerList(['OPS']);
 await panel.loadEnvironment({ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false });
 assert.deepEqual(panel.snapshotFor('loc-a')?.list?.accountBindings['proj-1'].scope, 'OPS');
 rejectStaleGen1(new wireMod.RpcFailure('Forbidden', true, 'EnvironmentAuthorizationError', 'forbidden'));
 await staleRefresh;
 assert.equal(refreshAccessCalls, 2, 'stale gen-1 Forbidden must NOT call refreshSessionAccess');
 assert.deepEqual(panel.snapshotFor('loc-a')?.list?.accountBindings['proj-1'].scope, 'OPS', 'stale gen-1 Forbidden must NOT purge gen-2 snapshot');
 assert.equal(panel.snapshotFor('loc-a')?.canRead, true);
});

test('Batch 7B Round 1 P1 #7: IssueDetailPanel Jira JSM commentAudience resets to internal after submit or empty toggle, and preserves public only for unsent non-empty draft', async () => {
 const { Panel, retainedCommentDrafts, retainedCommentAudienceDrafts } = await buildIssueDetailPanelClass();
 const submitted = [];
 const jiraDetail = {
  tracker: 'jira',
  host: 'acme.atlassian.net',
  scope: 'JSM',
  key: 'JSM-7',
  displayKey: 'JSM-7',
  title: 'Service Desk Ticket',
  url: 'https://acme.atlassian.net/browse/JSM-7',
  author: { login: 'customer', name: 'Customer' },
  state: { category: 'open', name: 'Open' },
  createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:01:00Z',
  closedAt: null,
  assignees: [],
  labels: [],
  commentCount: 0,
  projectId: 'proj-jsm',
  projectTitle: 'Service Desk',
  body: 'Need help',
  comments: [],
  commentsCursor: null,
  events: [],
  linkedPullRequests: [],
  writable: true,
  states: [{ category: 'open', name: 'Open' }],
  capabilities: { comment: true, edit: true, labels: true, assignees: true, reactions: false },
  viewerPermissions: { comment: true, edit: true, labels: true, assignees: true, setState: true },
  commentAudiences: true
 };
 const conn = {
  ready: true,
  workflowsEnabled: false,
  sessionAccess: { authenticated: true, sessionId: 'sess-jira-7', permissions: ['orchestration:read', 'source-control:write'] },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  supportsIssueLinkedThreads: () => false,
  supportsLinkedThreadRefreshes: () => false,
  canScope: () => true,
  issueDetail: async () => jiraDetail,
  commentOnIssue: async (_ref, body, audience) => { submitted.push({ body, audience }); }
 };
 const makeJiraPanel = (overrides = {}) => makeIssueDetailPanel(Panel, conn, {
  projectId: 'proj-jsm',
  tracker: 'jira',
  host: 'acme.atlassian.net',
  scope: 'JSM',
  issueKey: 'JSM-7',
  detail: jiraDetail,
  ...overrides
 });

 // 1. Set public, type draft, submit -> clears draft & retained audience, resets to internal; reopen starts with internal
 const panel1 = makeJiraPanel();
 panel1.syncViewState();
 const key = panel1.issueDraftKey();
 panel1.commentAudience = 'public';
 panel1.commentBody = 'Public customer response';
 panel1.persistCommentDraft(panel1.commentBody);
 assert.equal(retainedCommentDrafts.get(key), 'Public customer response');
 assert.equal(retainedCommentAudienceDrafts.get(key), 'public');

 await panel1.submitComment();
 assert.deepEqual(submitted, [{ body: 'Public customer response', audience: 'public' }]);
 assert.equal(panel1.commentBody, '');
 assert.equal(panel1.commentAudience, 'internal', 'successful submit must reset commentAudience to internal');
 assert.equal(retainedCommentDrafts.has(key), false);
 assert.equal(retainedCommentAudienceDrafts.has(key), false);

 const reopenedAfterSubmit = makeJiraPanel({ detail: undefined });
 reopenedAfterSubmit.restoreDraftsForCurrentTarget();
 assert.equal(reopenedAfterSubmit.commentAudience, 'internal', 'reopening after submit must default to internal');
 assert.equal(reopenedAfterSubmit.commentBody, '');

 // 2. Toggling to public with empty draft and reopening ALSO starts with internal
 const panel2 = makeJiraPanel();
 panel2.commentBody = '';
 panel2.commentAudience = 'public';
 panel2.persistCommentAudience('public');
 assert.equal(retainedCommentAudienceDrafts.has(key), false, 'empty draft must not retain public audience');
 const reopenedAfterEmptyToggle = makeJiraPanel({ detail: undefined });
 reopenedAfterEmptyToggle.restoreDraftsForCurrentTarget();
 assert.equal(reopenedAfterEmptyToggle.commentAudience, 'internal');

 // 3. Unsent non-empty draft preserves BOTH draft body AND public audience on reopen
 const panel3 = makeJiraPanel();
 panel3.commentBody = 'Unsent reply to customer';
 panel3.commentAudience = 'public';
 panel3.persistCommentDraft(panel3.commentBody);
 panel3.persistCommentAudience('public');
 const reopenedWithDraft = makeJiraPanel({ detail: undefined });
 reopenedWithDraft.restoreDraftsForCurrentTarget();
 assert.equal(reopenedWithDraft.commentBody, 'Unsent reply to customer');
 assert.equal(reopenedWithDraft.commentAudience, 'public', 'unsent non-empty draft must restore retained public audience');
});

test('Batch 7B Round 1 P2 #8: IssueDetailPanel foreground resume restores subscribeLinkedThreadRefreshes after background onEnded', async () => {
 const { Panel } = await buildIssueDetailPanelClass();
 let subscribeCount = 0;
 let unsubscribeCount = 0;
 let linkedThreadFetches = 0;
 let latestOnRefresh;
 let latestOnEnded;
 const conn = {
  ready: true,
  workflowsEnabled: false,
  sessionAccess: { authenticated: true, sessionId: 'sess-fg-8', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  supportsIssueLinkedThreads: () => true,
  supportsLinkedThreadRefreshes: () => true,
  canScope: () => true,
  issueDetail: async () => ({
   tracker: 'github', host: 'github.com', scope: 'org/repo', key: '42', displayKey: '#42',
   title: 'Test', url: 'https://github.com/org/repo/issues/42', author: null,
   state: { category: 'open', name: 'Open' }, createdAt: '2026-11-28T00:00:00Z',
   updatedAt: '2026-11-28T00:01:00Z', closedAt: null, assignees: [], labels: [],
   commentCount: 0, projectId: 'proj-1', projectTitle: 'Proj 1', body: '',
   comments: [], commentsCursor: null, events: [], linkedPullRequests: [],
   writable: false, states: [],
   capabilities: { comment: false, edit: false, labels: false, assignees: false, reactions: false },
   viewerPermissions: { comment: false, edit: false, labels: false, assignees: false, setState: false },
   commentAudiences: false
  }),
  issueLinkedThreads: async () => {
   linkedThreadFetches += 1;
   return { threads: [{ threadId: 't-linked', title: 'Linked' }] };
  },
  subscribeLinkedThreadRefreshes: (onRefresh, _onError, onEnded) => {
   subscribeCount += 1;
   latestOnRefresh = onRefresh;
   latestOnEnded = onEnded;
   return () => { unsubscribeCount += 1; };
  }
 };
 const panel = makeIssueDetailPanel(Panel, conn, { foreground: true });
 panel.aboutToAppear();
 try {
  await new Promise(setImmediate);
  assert.equal(subscribeCount, 1);
  assert.equal(typeof panel.unsubscribeLinkedThreads, 'function');

  // Simulate T3Client.enterBackground() ending the subscription stream via onEnded
  latestOnEnded();
  assert.equal(panel.unsubscribeLinkedThreads, undefined, 'onEnded must clear stale subscription handle');
  assert.equal(panel.subscribedLinkedClient, undefined);
  assert.equal(panel.subscribedLinkedGen, -1);

  panel.foreground = false;
  panel.foregroundChanged();
  assert.equal(subscribeCount, 1);

  // Resume foreground -> must re-subscribe subscribeLinkedThreadRefreshes
  panel.foreground = true;
  panel.foregroundChanged();
  await new Promise(setImmediate);
  assert.equal(subscribeCount, 2, 'foreground resume must re-subscribe linked thread refreshes');
  assert.equal(typeof panel.unsubscribeLinkedThreads, 'function');

  const beforeEventFetches = linkedThreadFetches;
  latestOnRefresh(2);
  await new Promise(setImmediate);
  assert.equal(linkedThreadFetches, beforeEventFetches + 1, 'restored subscription must handle live refresh callbacks');
 } finally {
  panel.aboutToDisappear();
  assert.ok(unsubscribeCount >= 1);
 }
});

test('Batch 7B Round 1 P2 #9: Standalone tracker linked PRs open externally in IssueDetailPanel and defensively in Index.openPullRequestFromIssue', async () => {
 const { Panel } = await buildIssueDetailPanelClass();
 const { Page } = await buildWorkflowIntegrationClass();

 // 1. IssueDetailPanel: Linear tracker opens linked GitHub PR externally; GitHub tracker opens in-app PR
 const openedPrs = [];
 const openedExternal = [];
 const statuses = [];
 const conn = {
  ready: true,
  workflowsEnabled: false,
  sessionAccess: { authenticated: true, sessionId: 'sess-pr-9', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  supportsIssueLinkedThreads: () => false,
  supportsLinkedThreadRefreshes: () => false,
  canScope: () => true
 };
 const linearPanel = makeIssueDetailPanel(Panel, conn, {
  tracker: 'linear',
  host: 'linear.app',
  scope: 'ENG',
  issueKey: 'ENG-12',
  detail: { tracker: 'linear', host: 'linear.app', scope: 'ENG', key: 'ENG-12', projectId: 'proj-1' },
  onOpenPullRequest: (...args) => openedPrs.push(args),
  onOpenExternalLink: (url) => openedExternal.push(url),
  onStatus: (msg) => statuses.push(msg)
 });
 linearPanel.openPullRequestReference('proj-1', 'org/repo', 88, 'linear.app', 'https://github.com/org/repo/pull/88');
 assert.equal(openedPrs.length, 0, 'Linear tracker must never route linked PR to onOpenPullRequest with Linear host');
 assert.deepEqual(openedExternal, ['https://github.com/org/repo/pull/88']);

 // Unsafe URL on standalone tracker is rejected cleanly
 linearPanel.openPullRequestReference('proj-1', 'org/repo', 88, 'linear.app', 'javascript:alert(1)');
 assert.equal(openedPrs.length, 0);
 assert.equal(openedExternal.length, 1);
 assert.equal(statuses[statuses.length - 1], '外部 PR 链接无效');

 const githubPanel = makeIssueDetailPanel(Panel, conn, {
  tracker: 'github',
  host: 'github.com',
  scope: 'org/repo',
  issueKey: '42',
  detail: { tracker: 'github', host: 'github.com', scope: 'org/repo', key: '42', projectId: 'proj-1' },
  onOpenPullRequest: (...args) => openedPrs.push(args),
  onOpenExternalLink: (url) => openedExternal.push(url)
 });
 githubPanel.openPullRequestReference('proj-1', 'org/repo', 88, 'github.com', 'https://github.com/org/repo/pull/88');
 assert.equal(openedPrs.length, 1, 'git-host tracker must call onOpenPullRequest');
 assert.deepEqual(openedPrs[0], ['loc-a', 'env-a', 'proj-1', 'org/repo', 88, 'github.com', 'https://github.com/org/repo/pull/88']);
 assert.equal(openedExternal.length, 1);

 // 2. Index.openPullRequestFromIssue defensively routes standalone hosts to openExternalUrl
 const indexExternal = [];
 const registry = { clients: new Map([['loc-a', conn]]) };
 const page = makeWorkflowPage(Page, registry, {
  page: 'home-issues',
  openExternalUrl: async (url) => { indexExternal.push(url); }
 });
 for (const standaloneHost of ['linear.app', 'acme.atlassian.net', 'linear', 'jira']) {
  page.prOpenTarget = undefined;
  page.page = 'home-issues';
  page.openPullRequestFromIssue('loc-a', 'env-a', 'proj-1', 'org/repo', 88, standaloneHost, 'https://github.com/org/repo/pull/88');
  assert.equal(page.prOpenTarget, undefined, `${standaloneHost} must never set prOpenTarget`);
  assert.equal(page.page, 'home-issues');
 }
 assert.equal(indexExternal.length, 4);

 // Valid git host matching URL opens in-app PR
 page.openPullRequestFromIssue('loc-a', 'env-a', 'proj-1', 'org/repo', 88, 'github.com', 'https://github.com/org/repo/pull/88');
 assert.equal(page.page, 'home-pulls');
 assert.equal(page.prOpenTarget?.host, 'github.com');
 assert.equal(page.prOpenTarget?.number, 88);
});

test('Batch 7B Round 1 P2 #10: IssuesPanel enforces blankIssuesEnabled === false and fails closed when issueTemplates() errors', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const created = [];
 let templateBehavior = 'disabled-blank';
 const tplBug = {
  key: 'bug.md',
  name: 'Bug Report',
  about: 'Report a bug',
  title: '[Bug] ',
  body: '### Repro\n',
  labels: ['bug'],
  assignees: []
 };
 const clientA = {
  ready: true,
  sessionAccess: { authenticated: true, sessionId: 'sess-tpl-10', permissions: ['orchestration:read', 'source-control:write'] },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   entries: [],
   nextCursors: {},
   trackers: [{ tracker: 'github', host: 'github.com', configured: true, capabilities: { templates: true } }],
   scopes: [{ projectId: 'proj-a', tracker: 'github', host: 'github.com', scope: 'org/repo' }],
   errors: []
  }),
  issueTemplates: async () => {
   if (templateBehavior === 'fail') throw new Error('Templates RPC failed');
   return { templates: [tplBug], externalTemplates: [], blankIssuesEnabled: false };
  },
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false }),
  createIssue: async (req) => {
   created.push(req);
   return { key: '55', displayKey: '#55', url: 'https://github.com/org/repo/issues/55' };
  }
 };
 const panel = makeIssuesPanel(Panel, {
  connection: clientA,
  activeLocalId: 'loc-a',
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Env A', enabled: true, deleting: false }],
  projects: [{ localId: 'loc-a', environmentId: 'env-a', id: 'proj-a', label: 'Proj A', workspaceRoot: '/a' }],
  connectionFor: (id) => (id === 'loc-a' ? clientA : undefined)
 });

 await panel.loadList(false);
 panel.openCreateSheet();
 await new Promise(setImmediate);

 // 1. blankIssuesEnabled === false blocks submit until a template for the current target is explicitly selected
 assert.equal(panel.createTemplatesLoaded, true);
 assert.equal(panel.createBlankIssuesEnabled, false);
 panel.createTitle = 'Blank issue attempt';
 assert.equal(panel.canSubmitCreateIssue(), false, 'blank issue must be disallowed when blankIssuesEnabled === false');
 await panel.submitCreateIssue();
 assert.equal(created.length, 0);
 assert.match(panel.createError, /禁止创建空白议题/);

 // Stale template selection from a different target key is also rejected
 panel.createSelectedTemplateKey = tplBug.key;
 panel.createSelectedTemplateTargetKey = 'different-target-key';
 assert.equal(panel.canSubmitCreateIssue(), false);
 await panel.submitCreateIssue();
 assert.equal(created.length, 0);

 // Explicitly selecting template for current target unlocks submit
 panel.applyCreateTemplate(tplBug);
 panel.createTitle = '[Bug] Crash on boot';
 assert.equal(panel.canSubmitCreateIssue(), true);
 await panel.submitCreateIssue();
 assert.equal(created.length, 1);
 assert.equal(created[0].title, '[Bug] Crash on boot');

 // 2. When issueTemplates() fails, createTemplatesLoaded stays false and does NOT silently enable blank issues
 templateBehavior = 'fail';
 panel.closeDetail();
 panel.openCreateSheet();
 await new Promise(setImmediate);
 assert.equal(panel.createTemplatesLoaded, false, 'failed issueTemplates() must keep createTemplatesLoaded === false');
 assert.ok(panel.createTemplatesError.length > 0);
 panel.createTitle = 'Trying to bypass failed templates';
 assert.equal(panel.canSubmitCreateIssue(), false, 'failed template policy load must block submit fail-closed');
 await panel.submitCreateIssue();
 assert.equal(created.length, 1, 'must refuse submit when template policy failed to load');
 assert.match(panel.createError, /模板策略/);
});

test('Batch 7B Round 1 P2 #11: System Back hierarchy via IssuesPanelController and IssueDetailPanelController', async () => {
 const { Panel: DetailPanel, IssueDetailPanelController } = await buildIssueDetailPanelClass();
 const { Panel: ListPanel, IssuesPanelController } = await buildIssuesPanelClass();
 const { Page } = await buildWorkflowIntegrationClass();

 const conn = {
  ready: true,
  workflowsEnabled: false,
  sessionAccess: { authenticated: true, sessionId: 'sess-back-11', permissions: ['orchestration:read', 'source-control:write'] },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  supportsIssueLinkedThreads: () => false,
  supportsLinkedThreadRefreshes: () => false,
  canScope: () => true,
  listIssues: async () => ({ entries: [], nextCursors: {}, trackers: [], scopes: [], errors: [] }),
  issueDetail: async () => ({
   tracker: 'github', host: 'github.com', scope: 'org/repo', key: '42', displayKey: '#42',
   title: 'Back test', url: 'https://github.com/org/repo/issues/42', author: null,
   state: { category: 'open', name: 'Open' }, createdAt: '2026-11-28T00:00:00Z',
   updatedAt: '2026-11-28T00:01:00Z', closedAt: null, assignees: [], labels: [],
   commentCount: 0, projectId: 'proj-1', projectTitle: 'Proj 1', body: 'Body',
   comments: [], commentsCursor: null, events: [], linkedPullRequests: [],
   writable: true, states: [],
   capabilities: { comment: true, edit: true, labels: true, assignees: true, reactions: false },
   viewerPermissions: { comment: true, edit: true, labels: true, assignees: true, setState: true },
   commentAudiences: false
  })
 };
 const homeController = new IssuesPanelController();
 const detailController = new IssueDetailPanelController();
 const registry = { clients: new Map([['loc-a', conn]]) };
 const page = makeWorkflowPage(Page, registry, {
  page: 'home-issues',
  homeIssuesController: homeController
 });
 const issuesPanel = makeIssuesPanel(ListPanel, {
  controller: homeController,
  detailController,
  connection: conn,
  activeLocalId: 'loc-a',
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Env A', enabled: true, deleting: false }],
  connectionFor: (id) => (id === 'loc-a' ? conn : undefined)
 });
 const detailPanel = makeIssueDetailPanel(DetailPanel, conn, {
  controller: detailController
 });

 issuesPanel.aboutToAppear();
 detailPanel.aboutToAppear();
 try {
  await new Promise(setImmediate);
  issuesPanel.openIssueEntry({
   tracker: 'github', host: 'github.com', scope: 'org/repo', key: '42', displayKey: '#42',
   title: 'Back test', url: 'https://github.com/org/repo/issues/42', author: null,
   state: { category: 'open', name: 'Open' }, createdAt: '2026-11-28T00:00:00Z',
   updatedAt: '2026-11-28T00:01:00Z', closedAt: null, assignees: [], labels: [],
   commentCount: 0, projectId: 'proj-1', projectTitle: 'Proj 1', localId: 'loc-a', environmentId: 'env-a'
  });
  detailPanel.editingOpen = true;
  detailPanel.pickerMode = 'labels';
  issuesPanel.filterSheetOpen = true;
  issuesPanel.creating = true;
  issuesPanel.createTitle = 'Preserved draft title';
  issuesPanel.createBody = 'Preserved draft body';

  // 1. Closes create sheet while preserving draft
  assert.equal(page.onBackPress(), true);
  assert.equal(issuesPanel.creating, false);
  assert.equal(issuesPanel.createTitle, 'Preserved draft title', 'closing create sheet on Back must preserve draft');
  assert.equal(issuesPanel.createBody, 'Preserved draft body');
  assert.equal(page.page, 'home-issues');

  // 2. Closes filter sheet
  assert.equal(page.onBackPress(), true);
  assert.equal(issuesPanel.filterSheetOpen, false);
  assert.equal(page.page, 'home-issues');

  // 3. Closes detail picker
  assert.equal(page.onBackPress(), true);
  assert.equal(detailPanel.pickerMode, '');
  assert.equal(detailPanel.editingOpen, true);
  assert.ok(issuesPanel.selected);
  assert.equal(page.page, 'home-issues');

  // 4. Closes detail edit card
  assert.equal(page.onBackPress(), true);
  assert.equal(detailPanel.editingOpen, false);
  assert.ok(issuesPanel.selected);
  assert.equal(page.page, 'home-issues');

  // 5. Closes detail view
  assert.equal(page.onBackPress(), true);
  assert.equal(issuesPanel.selected, undefined);
  assert.equal(page.page, 'home-issues');

  // 6. Controller now returns false -> Index.onBackPress() exits home-issues to sessions
  assert.equal(homeController.handleBack(), false);
  assert.equal(page.onBackPress(), true);
  assert.equal(page.page, 'sessions');

  // 7. On root sessions tab, onBackPress returns false
  assert.equal(page.onBackPress(), false);

  // Also verify chatIssuesController ('issues') and projectIssuesController ('project-issues') delegation
  const chatController = new IssuesPanelController();
  let chatHandled = true;
  chatController.handleBack = () => { const was = chatHandled; chatHandled = false; return was; };
  page.chatIssuesController = chatController;
  page.page = 'issues';
  assert.equal(page.onBackPress(), true);
  assert.equal(page.page, 'issues', 'chatIssuesController handled back must keep issues page');
  assert.equal(page.onBackPress(), true);
  assert.equal(page.page, 'chat', 'once chatIssuesController returns false, issues exits to chat');

  const projController = new IssuesPanelController();
  let projHandled = true;
  projController.handleBack = () => { const was = projHandled; projHandled = false; return was; };
  page.projectIssuesController = projController;
  page.page = 'project-issues';
  assert.equal(page.onBackPress(), true);
  assert.equal(page.page, 'project-issues');
  assert.equal(page.onBackPress(), true);
  assert.equal(page.page, 'project-overview');
 } finally {
  detailPanel.aboutToDisappear();
  issuesPanel.aboutToDisappear();
 }
});

test('Batch 7B Round 1 P2 #12: IssuesPanel createTemplates ForEach key includes createSelectedScopeKey, body, labels, and assignees', async () => {
 const issuesPanelSrc = await readFile(new URL('../entry/src/main/ets/components/IssuesPanel.ets', import.meta.url), 'utf8');
 const marker = 'ForEach(\n                      this.createTemplates,';
 const markerIdx = issuesPanelSrc.indexOf(marker);
 assert.ok(markerIdx >= 0, 'IssuesPanel must render createTemplates via ForEach');
 const openParenIdx = issuesPanelSrc.indexOf('(', markerIdx);

 let depth = 0;
 let inSingle = false, inDouble = false, inTemplate = false, escaped = false;
 let inner = '';
 for (let i = openParenIdx; i < issuesPanelSrc.length; i += 1) {
  const ch = issuesPanelSrc[i];
  if (escaped) { escaped = false; continue; }
  if (ch === '\\' && (inSingle || inDouble || inTemplate)) { escaped = true; continue; }
  if (!inDouble && !inTemplate && ch === "'") { inSingle = !inSingle; continue; }
  if (!inSingle && !inTemplate && ch === '"') { inDouble = !inDouble; continue; }
  if (!inSingle && !inDouble && ch === '`') { inTemplate = !inTemplate; continue; }
  if (inSingle || inDouble || inTemplate) continue;
  if (ch === '(') depth += 1;
  else if (ch === ')') {
   depth -= 1;
   if (depth === 0) {
    inner = issuesPanelSrc.slice(openParenIdx + 1, i);
    break;
   }
  }
 }
 const args = [];
 {
  let start = 0, paren = 0, brace = 0, bracket = 0;
  let s = false, d = false, t = false, e = false;
  for (let i = 0; i < inner.length; i += 1) {
   const ch = inner[i];
   if (e) { e = false; continue; }
   if (ch === '\\' && (s || d || t)) { e = true; continue; }
   if (!d && !t && ch === "'") { s = !s; continue; }
   if (!s && !t && ch === '"') { d = !d; continue; }
   if (!s && !d && ch === '`') { t = !t; continue; }
   if (s || d || t) continue;
   if (ch === '(') paren += 1;
   else if (ch === ')') paren -= 1;
   else if (ch === '{') brace += 1;
   else if (ch === '}') brace -= 1;
   else if (ch === '[') bracket += 1;
   else if (ch === ']') bracket -= 1;
   else if (ch === ',' && paren === 0 && brace === 0 && bracket === 0) {
    args.push(inner.slice(start, i));
    start = i + 1;
   }
  }
  args.push(inner.slice(start));
 }
 assert.equal(args.length, 3);
 const keyGenExpr = args[2].trim();
 for (const requiredToken of [
  'this.createSelectedScopeKey',
  'tpl.body',
  'tpl.labels',
  'tpl.assignees'
 ]) {
  assert.ok(keyGenExpr.includes(requiredToken), `createTemplates ForEach key must include ${requiredToken}: ${keyGenExpr}`);
 }

 // Execute the real extracted key generator across two projects sharing identical key/name/title
 const compiledKeyGen = ts.transpileModule(
  'const safeJsonKey = (parts, idx) => JSON.stringify(parts); return function() { return (' + keyGenExpr + '); };',
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
 ).outputText;
 const bindKeyFn = new Function(compiledKeyGen)();
 const ctxA = { createSelectedScopeKey: 'scope-A', isCreateTemplateSelected: () => false, createSubmitting: false };
 const ctxB = { createSelectedScopeKey: 'scope-B', isCreateTemplateSelected: () => false, createSubmitting: false };
 const keyFnA = bindKeyFn.call(ctxA);
 const keyFnB = bindKeyFn.call(ctxB);
 const baseTpl = { key: 'bug.md', name: 'Bug', about: 'Report', title: '[Bug] ', body: 'Body A', labels: ['bug'], assignees: ['alice'] };
 const keyProjectA = keyFnA(baseTpl, 0);
 const keyProjectB = keyFnB(baseTpl, 0);
 const keyDiffBody = keyFnA({ ...baseTpl, body: 'Body B' }, 0);
 const keyDiffLabels = keyFnA({ ...baseTpl, labels: ['p0'] }, 0);
 const keyDiffAssignees = keyFnA({ ...baseTpl, assignees: ['bob'] }, 0);
 assert.notEqual(keyProjectA, keyProjectB, 'different projects with identical template must produce distinct keys');
 assert.notEqual(keyProjectA, keyDiffBody, 'different body must produce distinct key');
 assert.notEqual(keyProjectA, keyDiffLabels, 'different labels must produce distinct key');
 assert.notEqual(keyProjectA, keyDiffAssignees, 'different assignees must produce distinct key');
});

test('Batch 7B Round 1 P2 #14: IssueTrackerSettingsPanel snapshot ordering prevents stale loadEnvironment from overwriting newer updateProjectScopes and serializes per-env writes', async () => {
 const { Panel } = await buildIssueTrackerSettingsPanelClass();
 const makeBinding = (scopes) => (
  scopes.length > 0
   ? { tracker: 'linear', accountId: 'acc-1', scope: scopes[0], additionalScopes: scopes.slice(1) }
   : undefined
 );
 const makeList = (proj1Scopes, proj2Scopes = []) => {
  const accountBindings = {};
  const b1 = makeBinding(proj1Scopes);
  if (b1) accountBindings['proj-1'] = b1;
  const b2 = makeBinding(proj2Scopes);
  if (b2) accountBindings['proj-2'] = b2;
  return {
   trackers: [{
    tracker: 'linear',
    displayName: 'Linear',
    accountId: 'acc-1',
    connected: true,
    workspace: 'Acme',
    account: { login: 'alice', name: 'Alice' },
    credential: { label: 'API Key', placeholder: 'lin_api_...', fields: [] },
    fields: {},
    scopes: [{ key: 'OLD', name: 'Old' }, { key: 'NEW', name: 'New' }, { key: 'P2', name: 'P2' }]
   }],
   accounts: [],
   bindings: {},
   accountBindings
  };
 };

 let currentBindings = { 'proj-1': ['OLD'], 'proj-2': [] };
 let resolveSlowSeq1;
 let holdNextList = false;
 let bindCalls = 0;
 let resolveBind1;
 let holdFirstBind = false;
 const connA = {
  ready: true,
  sessionAccess: { authenticated: true, sessionId: 'sess-tracker-14', permissions: ['orchestration:read', 'settings:write'] },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  supportsIssueTrackerAccounts: () => true,
  canScope: () => true,
  refreshSessionAccess: async () => {},
  listIssueTrackers: () => {
   if (holdNextList) {
    holdNextList = false;
    return new Promise((resolve) => { resolveSlowSeq1 = resolve; });
   }
   return Promise.resolve(makeList(currentBindings['proj-1'], currentBindings['proj-2']));
  },
  bindIssueTrackerProject: async (req) => {
   bindCalls += 1;
   if (holdFirstBind && bindCalls === 1) {
    await new Promise((resolve) => { resolveBind1 = resolve; });
   }
   if (req.binding) {
    const nextScopes = [req.binding.scope].concat(req.binding.additionalScopes || []).filter(Boolean);
    currentBindings[req.projectId] = nextScopes;
   } else {
    currentBindings[req.projectId] = [];
   }
  }
 };
 const entryA = { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false };
 const panel = makeIssueTrackerSettingsPanel(Panel, {
  environments: [entryA],
  projects: [
   { localId: 'loc-a', environmentId: 'env-a', id: 'proj-1', label: 'Proj 1', workspaceRoot: '/p1' },
   { localId: 'loc-a', environmentId: 'env-a', id: 'proj-2', label: 'Proj 2', workspaceRoot: '/p2' }
  ],
  connectionFor: (id) => (id === 'loc-a' ? connA : undefined)
 });

 // 1. Initial load, enter detail mode
 await panel.refreshAll();
 const tracker = panel.snapshotFor('loc-a').list.trackers[0];
 panel.openTrackerDetail('loc-a', tracker, false);
 assert.deepEqual(panel.boundScopesFor(tracker, 'proj-1'), ['OLD']);

 // 2. Slow loadEnvironment (seq N) races with newer updateProjectScopes (seq N+1 / N+2)
 holdNextList = true;
 const slowLoad = panel.loadEnvironment(entryA);
 await new Promise(setImmediate);
 assert.equal(typeof resolveSlowSeq1, 'function');

 // Newer project binding save completes while slowLoad is still pending
 await panel.updateProjectScopes('proj-1', ['NEW']);
 assert.deepEqual(panel.boundScopesFor(tracker, 'proj-1'), ['NEW']);

 // Now resolve the stale slowLoad with OLD state -> MUST NOT overwrite NEW binding state
 resolveSlowSeq1(makeList(['OLD']));
 await slowLoad;
 assert.deepEqual(panel.boundScopesFor(tracker, 'proj-1'), ['NEW'], 'stale seq-1 loadEnvironment must NEVER overwrite newer seq-2/3 binding state');

 // 3. Per-env write serialization: enqueueEnvWrite runs same-env writes strictly sequentially
 const order = [];
 let releaseW1;
 const w1 = panel.enqueueEnvWrite('loc-a', async () => {
  order.push('w1:start');
  await new Promise((resolve) => { releaseW1 = resolve; });
  order.push('w1:end');
 });
 const w2 = panel.enqueueEnvWrite('loc-a', async () => {
  order.push('w2:start');
  order.push('w2:end');
 });
 await new Promise(setImmediate);
 assert.deepEqual(order, ['w1:start'], 'second write on same localId must wait until first completes');
 releaseW1();
 await Promise.all([w1, w2]);
 assert.deepEqual(order, ['w1:start', 'w1:end', 'w2:start', 'w2:end']);

 // 4. In-flight updateProjectScopes marks env busy so concurrent second project save on same localId cannot race out of order
 bindCalls = 0;
 holdFirstBind = true;
 const saveP1 = panel.updateProjectScopes('proj-1', ['OLD', 'NEW']);
 await new Promise(setImmediate);
 assert.equal(panel.isEnvWriteBusy('loc-a'), true);
 assert.equal(bindCalls, 1);

 // Concurrent call for proj-2 on same localId is blocked while loc-a write is busy
 await panel.updateProjectScopes('proj-2', ['P2']);
 assert.equal(bindCalls, 1, 'concurrent write on same localId must not race past in-flight save');

 resolveBind1();
 await saveP1;
 assert.equal(panel.isEnvWriteBusy('loc-a'), false);
 assert.deepEqual(panel.boundScopesFor(tracker, 'proj-1'), ['NEW', 'OLD']);

 // After proj-1 finishes, proj-2 save succeeds cleanly and preserves both bindings
 holdFirstBind = false;
 await panel.updateProjectScopes('proj-2', ['P2']);
 assert.equal(bindCalls, 2);
 assert.deepEqual(panel.boundScopesFor(tracker, 'proj-1'), ['NEW', 'OLD']);
 assert.deepEqual(panel.boundScopesFor(tracker, 'proj-2'), ['P2']);
});

test('Batch 7B Round 2 P1 #1: IssuesPanel prunes unauthorized filter candidates and drops late in-flight issueCandidates responses', async () => {
 const { Panel } = await buildIssuesPanelClass();
 let canReadA = true;
 let resolveCandA;
 let holdCandA = true;
 let resolveSearchA;
 let holdSearchA = false;
 const clientA = {
  ready: true,
  sessionAccess: { authenticated: true, sessionId: 'sess-r2-1a', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: (scope) => (scope === 'orchestration:read' ? canReadA : true),
  listIssues: async () => ({
   entries: [],
   nextCursors: {},
   trackers: [{ tracker: 'github', host: 'github.com', configured: true, capabilities: { create: true, templates: true } }],
   scopes: [{ projectId: 'proj-a', tracker: 'github', host: 'github.com', scope: 'org/secret-a' }],
   errors: []
  }),
  issueCandidates: (_scopeRef, query) => {
   if (query !== undefined && holdSearchA) {
    holdSearchA = false;
    return new Promise((resolve) => { resolveSearchA = resolve; });
   }
   if (holdCandA) {
    holdCandA = false;
    return new Promise((resolve) => { resolveCandA = resolve; });
   }
   return Promise.resolve({
    labels: [{ name: 'secret-env-a', color: 'ff0000', description: 'Restricted A' }],
    assignees: [{ id: 'a1', login: 'secret-alice', name: 'Secret Alice', avatarUrl: null }],
    assigneeSearch: true,
    truncated: false
   });
  }
 };
 const clientB = {
  ready: true,
  sessionAccess: { authenticated: true, sessionId: 'sess-r2-1b', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-b',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   entries: [],
   nextCursors: {},
   trackers: [{ tracker: 'github', host: 'github.com', configured: true, capabilities: { create: true, templates: true } }],
   scopes: [{ projectId: 'proj-b', tracker: 'github', host: 'github.com', scope: 'org/public-b' }],
   errors: []
  }),
  issueCandidates: async () => ({
   labels: [{ name: 'public-env-b', color: '00aa00', description: 'Public B' }],
   assignees: [{ id: 'b1', login: 'bob', name: 'Bob', avatarUrl: null }],
   assigneeSearch: false,
   truncated: false
  })
 };
 const clients = new Map([['loc-a', clientA], ['loc-b', clientB]]);
 const panel = makeIssuesPanel(Panel, {
  connection: clientA,
  activeLocalId: 'loc-a',
  environments: [
   { localId: 'loc-a', environmentId: 'env-a', label: 'Env A', enabled: true, deleting: false },
   { localId: 'loc-b', environmentId: 'env-b', label: 'Env B', enabled: true, deleting: false }
  ],
  connectionFor: (id) => clients.get(id)
 });

 await panel.loadList(false);
 const scopeKeyA = panel.filterCandidateScopeKey('loc-a', 'proj-a', 'github', 'github.com', 'org/secret-a');
 panel.openFilterSheet();
 await new Promise(setImmediate);
 assert.equal(typeof resolveCandA, 'function', 'Env A issueCandidates must be in-flight');
 const seqBeforeRevoke = panel.filterCandidatesSeq;

 // Revoke orchestration:read on Env A while issueCandidates() is in-flight
 canReadA = false;
 panel.onRefreshTick();
 assert.ok(panel.filterCandidatesSeq > seqBeforeRevoke, 'pruneUnauthorizedCaches must bump filterCandidatesSeq');
 assert.equal(panel.envFilterCandidates.has(scopeKeyA), false);

 // Late Env A response resolves -> MUST NOT repopulate restricted labels or assignees
 resolveCandA({
  labels: [{ name: 'secret-env-a', color: 'ff0000', description: 'Restricted A' }],
  assignees: [{ id: 'a1', login: 'secret-alice', name: 'Secret Alice', avatarUrl: null }],
  assigneeSearch: true,
  truncated: false
 });
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.equal(panel.envFilterCandidates.has(scopeKeyA), false);
 assert.equal(panel.filterCandidateLabels.some((l) => l.name === 'secret-env-a'), false);
 assert.equal(panel.filterCandidateAssignees.some((a) => a.login === 'secret-alice'), false);

 // Also verify already-cached Env A candidates + in-flight searchFilterAssignees are purged immediately on revocation
 canReadA = true;
 panel.cancelFilterSheet();
 await panel.loadList(false);
 panel.openFilterSheet();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.equal(panel.envFilterCandidates.has(scopeKeyA), true);
 assert.equal(panel.filterCandidateLabels.some((l) => l.name === 'secret-env-a'), true);
 assert.equal(panel.filterCandidateLabels.some((l) => l.name === 'public-env-b'), true);

 holdSearchA = true;
 const pendingSearch = panel.searchFilterAssignees('sec');
 await new Promise(setImmediate);
 assert.equal(typeof resolveSearchA, 'function');

 canReadA = false;
 assert.equal(panel.pruneUnauthorizedCaches(), true);
 assert.equal(panel.envFilterCandidates.has(scopeKeyA), false);
 assert.deepEqual(panel.filterCandidateLabels.map((l) => l.name), ['public-env-b']);
 assert.deepEqual(panel.filterCandidateAssignees.map((a) => a.login), ['bob']);

 resolveSearchA({
  labels: [],
  assignees: [{ id: 'a2', login: 'secret-charlie', name: 'Secret Charlie', avatarUrl: null }],
  assigneeSearch: true,
  truncated: false
 });
 await pendingSearch;
 assert.equal(panel.envFilterCandidates.has(scopeKeyA), false);
 assert.deepEqual(panel.filterCandidateAssignees.map((a) => a.login), ['bob']);
});

test('Batch 7B Round 2 P1 #2: IssuesPanel detailStack stores locators only and never restores prior session summary on pop', async () => {
 const { Panel: ListPanel } = await buildIssuesPanelClass();
 const { Panel: DetailPanel } = await buildIssueDetailPanelClass();
 let gen = 1;
 let sessionId = 'sess-r2-2-old';
 let issueATitle = 'Session 1 Confidential Title';
 let issueAUrl = 'https://github.com/org/repo/issues/10';
 const clientA = {
  ready: true,
  workflowsEnabled: false,
  get sessionAccess() {
   return { authenticated: true, sessionId, permissions: ['orchestration:read'] };
  },
  generationValue: () => gen,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  supportsIssueLinkedThreads: () => false,
  supportsLinkedThreadRefreshes: () => false,
  canScope: () => true,
  listIssues: async () => ({
   entries: [{
    tracker: 'github', host: 'github.com', scope: 'org/repo', key: '10', displayKey: '#10',
    title: issueATitle, url: issueAUrl, author: { login: 'alice', name: 'Alice', avatarUrl: null },
    state: { category: 'open', name: 'Open' }, createdAt: '2026-11-28T00:00:00Z',
    updatedAt: '2026-11-28T00:01:00Z', closedAt: null, assignees: [], labels: [],
    commentCount: 2, projectId: 'proj-a', projectTitle: 'Proj A'
   }],
   nextCursors: {},
   trackers: [],
   scopes: [],
   errors: []
  })
 };
 const panel = makeIssuesPanel(ListPanel, {
  connection: clientA,
  activeLocalId: 'loc-a',
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Env A', enabled: true, deleting: false }],
  connectionFor: (id) => (id === 'loc-a' ? clientA : undefined)
 });

 await panel.loadList(false);
 const issueA = panel.filteredEntries[0];
 panel.openIssueEntry(issueA);
 assert.equal(panel.selected?.title, 'Session 1 Confidential Title');
 assert.equal(panel.selectedInitialSummary, issueA);

 // Navigate to referenced Issue B -> pushes locator ONLY (no title/url snapshot)
 panel.openReferencedIssue('loc-a', 'env-a', 'proj-a', 'github', 'org/repo', '20', 'github.com', 'https://github.com/org/repo/issues/20');
 assert.equal(panel.selected?.key, '20');
 assert.equal(panel.detailStack.length, 1);
 assert.equal(panel.detailStack[0].key, '10');
 assert.equal('title' in panel.detailStack[0], false, 'detailStack must not store stale title');
 assert.equal('url' in panel.detailStack[0], false, 'detailStack must not store stale url');

 // Reconnect under new session before popping back to Issue A
 gen = 2;
 sessionId = 'sess-r2-2-new';
 panel.handleDetailBack();
 assert.equal(panel.selected?.key, '10');
 assert.equal(panel.selected?.title, '', 'pop after reconnect must not show old session title');
 assert.equal(panel.selected?.url, '', 'pop after reconnect must not show old session url');
 assert.equal(panel.selectedInitialSummary, undefined, 'selectedInitialSummary must be undefined after session change');

 // Child IssueDetailPanel mounted with selectedInitialSummary shows no prior session title/url before fresh RPC
 const detailPanel = makeIssueDetailPanel(DetailPanel, clientA, {
  localId: panel.selected.localId,
  environmentId: panel.selected.environmentId,
  projectId: panel.selected.projectId,
  tracker: panel.selected.tracker,
  host: panel.selected.host,
  scope: panel.selected.scope,
  issueKey: panel.selected.key,
  initialSummary: panel.selectedInitialSummary
 });
 detailPanel.applyInitialSummaryIfMatching();
 detailPanel.syncViewState();
 assert.equal(detailPanel.summary, undefined);
 assert.equal(detailPanel.displayTitleText, '');
 assert.equal(detailPanel.safeWebUrl, '');

 // Same-session verified cache pop DOES restore current-session initialSummary
 panel.closeDetail();
 issueATitle = 'Session 2 Verified Title';
 issueAUrl = 'https://github.com/org/repo/issues/10';
 await panel.loadList(false);
 panel.openIssueEntry(panel.filteredEntries[0]);
 panel.openReferencedIssue('loc-a', 'env-a', 'proj-a', 'github', 'org/repo', '20', 'github.com', 'https://github.com/org/repo/issues/20');
 panel.handleDetailBack();
 assert.equal(panel.selectedInitialSummary?.title, 'Session 2 Verified Title');
});

test('Batch 7B Round 2 P1 #3: IssueDetailPanel isolates comment/edit/audience drafts across session identity switches on same env & issue', async () => {
 const { Panel, retainedCommentDrafts, retainedCommentAudienceDrafts, retainedEditDrafts } = await buildIssueDetailPanelClass();
 let currentAccess = {
  authenticated: true,
  sessionId: 'sess-acct-a',
  subject: 'user-a',
  permissions: ['orchestration:read', 'source-control:write']
 };
 const detail = {
  tracker: 'jira',
  host: 'acme.atlassian.net',
  scope: 'JSM',
  key: 'JSM-99',
  displayKey: 'JSM-99',
  title: 'Original Server Title',
  url: 'https://acme.atlassian.net/browse/JSM-99',
  author: { login: 'cust', name: 'Customer', avatarUrl: null },
  state: { category: 'open', name: 'Open' },
  createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:01:00Z',
  closedAt: null,
  assignees: [],
  labels: [],
  commentCount: 0,
  projectId: 'proj-jsm',
  projectTitle: 'Service Desk',
  body: 'Original Server Body',
  comments: [],
  commentsCursor: null,
  events: [],
  linkedPullRequests: [],
  writable: true,
  states: [{ category: 'open', name: 'Open' }],
  capabilities: { comment: true, edit: true, labels: true, assignees: true, reactions: false },
  viewerPermissions: { comment: true, edit: true, labels: true, assignees: true, setState: true },
  commentAudiences: true
 };
 const conn = {
  ready: true,
  workflowsEnabled: false,
  get sessionAccess() { return currentAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  supportsIssueLinkedThreads: () => false,
  supportsLinkedThreadRefreshes: () => false,
  canScope: () => true,
  issueDetail: async () => detail
 };
 const panel = makeIssueDetailPanel(Panel, conn, {
  projectId: 'proj-jsm',
  tracker: 'jira',
  host: 'acme.atlassian.net',
  scope: 'JSM',
  issueKey: 'JSM-99',
  detail
 });
 panel.syncViewState();

 // Account A opens edit card, edits title/body, types public comment draft
 panel.toggleEditCard();
 assert.equal(panel.editingOpen, true);
 panel.editTitle = 'Account A Private Edit Title';
 panel.editBody = 'Account A Private Edit Body';
 panel.persistEditDraft(panel.editTitle, panel.editBody);
 panel.commentAudience = 'public';
 panel.commentBody = 'Account A Public Draft';
 panel.persistCommentDraft(panel.commentBody);
 panel.persistCommentAudience('public');

 const keyA = panel.issueDraftKey();
 assert.ok(keyA.length > 0);
 assert.equal(retainedEditDrafts.get(keyA)?.title, 'Account A Private Edit Title');
 assert.equal(retainedCommentDrafts.get(keyA), 'Account A Public Draft');
 assert.equal(retainedCommentAudienceDrafts.get(keyA), 'public');

 // Switch to Account B on SAME env & SAME issue
 currentAccess = {
  authenticated: true,
  sessionId: 'sess-acct-b',
  subject: 'user-b',
  permissions: ['orchestration:read', 'source-control:write']
 };
 panel.syncViewState();

 // Live in-component drafts and editingOpen clear immediately
 assert.equal(panel.commentBody, '', 'Account B must not inherit Account A commentBody');
 assert.equal(panel.commentAudience, 'internal', 'Account B must reset commentAudience to internal');
 assert.equal(panel.editingOpen, false, 'Account B must close Account A edit card');
 assert.equal(panel.editTitle, '', 'Account B must clear Account A editTitle');
 assert.equal(panel.editBody, '', 'Account B must clear Account A editBody');

 // Reload detail as Account B and open edit / restore drafts -> ZERO leakage from Account A
 await panel.loadDetail(false);
 panel.toggleEditCard();
 assert.equal(panel.editingOpen, true);
 assert.equal(panel.editTitle, 'Original Server Title');
 assert.equal(panel.editBody, 'Original Server Body');
 panel.restoreDraftsForCurrentTarget();
 assert.equal(panel.commentBody, '');
 assert.equal(panel.commentAudience, 'internal');
 assert.equal(panel.editTitle, 'Original Server Title');
 assert.equal(panel.editBody, 'Original Server Body');
 assert.notEqual(panel.issueDraftKey(), keyA);

 // Switching back to Account A restores Account A's isolated drafts cleanly
 currentAccess = {
  authenticated: true,
  sessionId: 'sess-acct-a',
  subject: 'user-a',
  permissions: ['orchestration:read', 'source-control:write']
 };
 panel.syncViewState();
 assert.equal(panel.commentBody, 'Account A Public Draft');
 assert.equal(panel.commentAudience, 'public');
 assert.equal(panel.editTitle, 'Account A Private Edit Title');
 assert.equal(panel.editBody, 'Account A Private Edit Body');
});

test('Batch 7B Round 2 P1 #4: environmentId identity guards in IssuesPanel create sheet, IssueDetailPanel read/write RPCs, and Index.ets mount contracts', async () => {
 const { Panel: ListPanel } = await buildIssuesPanelClass();
 const { Panel: DetailPanel } = await buildIssueDetailPanelClass();

 // 1. IssuesPanel: create scope key includes environmentId; reconnecting localId to Env B marks createTargetInvalid & blocks submitCreateIssue
 let liveEnvId = 'env-a';
 let gen = 1;
 const createCalls = [];
 const client = {
  ready: true,
  sessionAccess: { authenticated: true, sessionId: 'sess-r2-4', permissions: ['orchestration:read', 'source-control:write'] },
  generationValue: () => gen,
  currentEnvironmentId: () => liveEnvId,
  supportsIssues: () => true,
  supportsIssueLinkedThreads: () => false,
  supportsLinkedThreadRefreshes: () => false,
  canScope: () => true,
  listIssues: async () => ({
   entries: [],
   nextCursors: {},
   trackers: [{ tracker: 'github', host: 'github.com', configured: true, capabilities: { create: true, templates: true } }],
   scopes: [{ projectId: 'proj-shared', tracker: 'github', host: 'github.com', scope: 'org/repo' }],
   errors: []
  }),
  issueTemplates: async () => ({ templates: [], externalTemplates: [], blankIssuesEnabled: true }),
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false }),
  createIssue: async (req) => {
   createCalls.push({ envId: liveEnvId, req });
   return { key: '900', displayKey: '#900', url: 'https://github.com/org/repo/issues/900' };
  }
 };
 const panel = makeIssuesPanel(ListPanel, {
  connection: client,
  activeLocalId: 'loc-a',
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Host A', enabled: true, deleting: false }],
  projects: [{ localId: 'loc-a', environmentId: 'env-a', environmentLabel: 'Host A', id: 'proj-shared', label: 'Shared', workspaceRoot: '/repo' }],
  connectionFor: (id) => (id === 'loc-a' ? client : undefined)
 });

 await panel.loadList(false);
 panel.openCreateSheet();
 await new Promise(setImmediate);
 assert.equal(JSON.parse(panel.createSelectedScopeKey)[1], 'env-a', 'create target key must include environmentId');
 assert.equal(panel.createPinnedTarget?.environmentId, 'env-a');
 panel.createTitle = 'Env A Sensitive Draft';
 panel.createBody = 'Must never post to Env B';
 assert.equal(panel.canSubmitCreateIssue(), true);

 // Reconnect SAME localId 'loc-a' to Env B (same projectId & scope, different environmentId)
 liveEnvId = 'env-b';
 gen = 2;
 panel.environments = [{ localId: 'loc-a', environmentId: 'env-b', label: 'Host B', enabled: true, deleting: false }];
 panel.projects = [{ localId: 'loc-a', environmentId: 'env-b', environmentLabel: 'Host B', id: 'proj-shared', label: 'Shared', workspaceRoot: '/repo' }];
 await panel.loadList(false);
 assert.equal(panel.createTargetInvalid, true, 'reconnecting localId to Env B must invalidate Env A create target');
 assert.equal(panel.createPinnedTarget, undefined, 'reconnecting localId to Env B must clear Env A pinned target');
 assert.equal(panel.createPinnedTargetLabel, '', 'reconnecting localId to Env B must clear Env A pinned target label');
 assert.equal(panel.createSelectedScopeKey, '', 'reconnecting localId to Env B must clear Env A selected scope key');
 assert.equal(panel.canSubmitCreateIssue(), false);
 await panel.submitCreateIssue();
 assert.equal(createCalls.length, 0, 'submitCreateIssue must abort with 0 calls to Env B');
 assert.equal(panel.createTitle, '', 'reconnecting localId to Env B must clear Env A sensitive draft title');
 assert.equal(panel.createBody, '', 'reconnecting localId to Env B must clear Env A sensitive draft body');

 // 2. IssueDetailPanel: refuses read (loadDetail) AND write (submitComment, changeIssueState) RPCs on environmentId mismatch
 let detailEnv = 'env-a';
 let readCalls = 0;
 let commentCalls = 0;
 let stateCalls = 0;
 const baseDetail = {
  tracker: 'github', host: 'github.com', scope: 'org/repo', key: '42', displayKey: '#42',
  title: 'Env A Issue', url: 'https://github.com/org/repo/issues/42', author: null,
  state: { category: 'open', name: 'Open' }, createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:01:00Z', closedAt: null, assignees: [], labels: [],
  commentCount: 0, projectId: 'proj-shared', projectTitle: 'Shared', body: 'Body',
  comments: [], commentsCursor: null, events: [], linkedPullRequests: [],
  writable: true, states: [{ category: 'open', name: 'Open' }, { category: 'closed', name: 'Closed' }],
  capabilities: { comment: true, edit: true, labels: true, assignees: true, reactions: true },
  viewerPermissions: { comment: true, edit: true, labels: true, assignees: true, setState: true },
  commentAudiences: false
 };
 const detailConn = {
  ready: true,
  workflowsEnabled: false,
  sessionAccess: { authenticated: true, sessionId: 'sess-r2-4d', permissions: ['orchestration:read', 'source-control:write'] },
  generationValue: () => 1,
  currentEnvironmentId: () => detailEnv,
  supportsIssues: () => true,
  supportsIssueLinkedThreads: () => false,
  supportsLinkedThreadRefreshes: () => false,
  canScope: () => true,
  issueDetail: async () => { readCalls += 1; return baseDetail; },
  commentOnIssue: async () => { commentCalls += 1; },
  setIssueState: async () => { stateCalls += 1; }
 };
 const detailPanel = makeIssueDetailPanel(DetailPanel, detailConn, {
  environmentId: 'env-a',
  projectId: 'proj-shared',
  commentBody: 'Do not send to Env B'
 });
 await detailPanel.loadDetail(false);
 assert.equal(readCalls, 1);
 assert.equal(detailPanel.detail?.title, 'Env A Issue');

 // Flip connected environmentId to 'env-b' -> refuse submitComment
 detailEnv = 'env-b';
 await detailPanel.submitComment();
 assert.equal(commentCalls, 0, 'submitComment must refuse when live environmentId mismatches');
 assert.equal(detailPanel.environmentMismatch, true);
 assert.equal(detailPanel.detail, undefined);

 // Reload on 'env-a', flip to 'env-b' -> refuse changeIssueState and loadDetail
 detailEnv = 'env-a';
 await detailPanel.loadDetail(false);
 assert.equal(readCalls, 2);
 detailEnv = 'env-b';
 await detailPanel.changeIssueState('Closed');
 assert.equal(stateCalls, 0, 'changeIssueState must refuse when live environmentId mismatches');
 assert.equal(detailPanel.environmentMismatch, true);
 await detailPanel.loadDetail(true);
 assert.equal(readCalls, 2, 'loadDetail must refuse read RPC when live environmentId mismatches');
 assert.equal(detailPanel.error, '目标环境身份不匹配，已取消加载');

 // 3. Index.ets static contract: keepProjectIssuesMounted & keepChatIssuesMounted must pass strict connection without || client fallback
 const projBlockStart = source.indexOf('if (this.keepProjectIssuesMounted())');
 const projBlock = source.slice(projBlockStart, source.indexOf("if (this.page !== 'home-pulls'", projBlockStart));
 const chatBlockStart = source.indexOf('if (this.keepChatIssuesMounted())');
 const chatBlock = source.slice(chatBlockStart, chatBlockStart + 900);
 const expectedConnLine = 'connection: this.issuesLocalId ? this.registry().clients.get(this.issuesLocalId) : client,';
 assert.ok(projBlock.includes(expectedConnLine), 'keepProjectIssuesMounted must pass strict issuesLocalId lookup without || client');
 assert.ok(chatBlock.includes(expectedConnLine), 'keepChatIssuesMounted must pass strict issuesLocalId lookup without || client');
 assert.equal(projBlock.includes('|| client'), false, 'keepProjectIssuesMounted must not fall back to || client');
 assert.equal(chatBlock.includes('|| client'), false, 'keepChatIssuesMounted must not fall back to || client');
});

test('Batch 7B Round 2 P1 #5: IssueDetailPanel immediately resets live commentAudience to internal when comment draft is cleared', async () => {
 const { Panel, retainedCommentDrafts, retainedCommentAudienceDrafts } = await buildIssueDetailPanelClass();
 const submitted = [];
 const jiraDetail = {
  tracker: 'jira', host: 'acme.atlassian.net', scope: 'JSM', key: 'JSM-5', displayKey: 'JSM-5',
  title: 'Live Audience Reset', url: 'https://acme.atlassian.net/browse/JSM-5', author: null,
  state: { category: 'open', name: 'Open' }, createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:01:00Z', closedAt: null, assignees: [], labels: [],
  commentCount: 0, projectId: 'proj-jsm', projectTitle: 'Service Desk', body: 'Need help',
  comments: [], commentsCursor: null, events: [], linkedPullRequests: [],
  writable: true, states: [{ category: 'open', name: 'Open' }],
  capabilities: { comment: true, edit: true, labels: true, assignees: true, reactions: false },
  viewerPermissions: { comment: true, edit: true, labels: true, assignees: true, setState: true },
  commentAudiences: true
 };
 const conn = {
  ready: true,
  workflowsEnabled: false,
  sessionAccess: { authenticated: true, sessionId: 'sess-r2-5', permissions: ['orchestration:read', 'source-control:write'] },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  supportsIssueLinkedThreads: () => false,
  supportsLinkedThreadRefreshes: () => false,
  canScope: () => true,
  issueDetail: async () => jiraDetail,
  commentOnIssue: async (_ref, body, audience) => { submitted.push({ body, audience }); }
 };
 const panel = makeIssueDetailPanel(Panel, conn, {
  projectId: 'proj-jsm',
  tracker: 'jira',
  host: 'acme.atlassian.net',
  scope: 'JSM',
  issueKey: 'JSM-5',
  detail: jiraDetail
 });
 panel.syncViewState();
 const key = panel.issueDraftKey();

 // Select public and type draft
 panel.commentAudience = 'public';
 panel.commentBody = 'hello';
 panel.persistCommentDraft('hello');
 panel.persistCommentAudience('public');
 assert.equal(panel.commentAudience, 'public');
 assert.equal(retainedCommentDrafts.get(key), 'hello');
 assert.equal(retainedCommentAudienceDrafts.get(key), 'public');

 // Delete all text without closing/reopening -> live commentAudience IMMEDIATELY resets to internal
 panel.commentBody = '';
 panel.persistCommentDraft('');
 assert.equal(panel.commentAudience, 'internal', 'clearing draft text must immediately reset live commentAudience to internal');
 assert.equal(retainedCommentDrafts.has(key), false);
 assert.equal(retainedCommentAudienceDrafts.has(key), false);

 // Whitespace-only draft also resets immediately
 panel.commentAudience = 'public';
 panel.commentBody = 'temp';
 panel.persistCommentDraft('temp');
 panel.commentBody = '   ';
 panel.persistCommentDraft('   ');
 assert.equal(panel.commentAudience, 'internal');

 // Typing a new internal note submits audience: 'internal'
 panel.commentBody = 'Internal triage note';
 panel.persistCommentDraft(panel.commentBody);
 await panel.submitComment();
 assert.deepEqual(submitted, [{ body: 'Internal triage note', audience: 'internal' }]);
});

test('Batch 7B Round 2 P1 #6: IssueTrackerSettingsPanel never carries over Account A list to Account B on buildInitialSnapshot or loadEnvironment network error', async () => {
 const { Panel } = await buildIssueTrackerSettingsPanelClass();
 const makeList = (workspace, scope) => ({
  trackers: [{
   tracker: 'linear',
   displayName: 'Linear',
   accountId: 'acc-1',
   connected: true,
   workspace,
   account: workspace,
   credential: { label: 'API Key', helpUrl: null, fields: [] },
   fields: {},
   scopes: [{ key: scope, name: scope }]
  }],
  accounts: [],
  bindings: {},
  accountBindings: { 'proj-1': { tracker: 'linear', accountId: 'acc-1', scope } }
 });
 let currentAccess = {
  authenticated: true,
  sessionId: 'sess-settings-acct-a',
  subject: 'user-a',
  permissions: ['orchestration:read', 'settings:write']
 };
 let listHandler = async () => makeList('Account A Workspace', 'ENG');
 const connA = {
  ready: true,
  get sessionAccess() { return currentAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  supportsIssueTrackerAccounts: () => true,
  canScope: () => true,
  refreshSessionAccess: async () => {},
  listIssueTrackers: () => listHandler()
 };
 const entryA = { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false };
 const panel = makeIssueTrackerSettingsPanel(Panel, {
  environments: [entryA],
  projects: [{ localId: 'loc-a', environmentId: 'env-a', id: 'proj-1', label: 'Proj 1', workspaceRoot: '/p1' }],
  connectionFor: (id) => (id === 'loc-a' ? connA : undefined)
 });

 // 1. Account A loads tracker accounts + bindings and enters detail
 await panel.refreshAll();
 assert.equal(panel.snapshotFor('loc-a')?.list?.trackers[0]?.workspace, 'Account A Workspace');
 panel.openTrackerDetail('loc-a', panel.snapshotFor('loc-a').list.trackers[0], false);
 assert.equal(panel.isDetailMode(), true);

 // 2. Switch to Account B (still readable) -> buildInitialSnapshot MUST drop Account A's prior.list and exit detail
 currentAccess = {
  authenticated: true,
  sessionId: 'sess-settings-acct-b',
  subject: 'user-b',
  permissions: ['orchestration:read', 'settings:write']
 };
 const initialForB = panel.buildInitialSnapshot(entryA, panel.snapshotFor('loc-a'));
 assert.equal(initialForB.list, undefined, 'buildInitialSnapshot must never carry over Account A prior.list to Account B');
 assert.equal(panel.isDetailMode(), false);

 // 3. Reload Account A cleanly, switch to Account B, fail loadEnvironment with NON-AUTH network error -> MUST NOT keep Account A list
 currentAccess = {
  authenticated: true,
  sessionId: 'sess-settings-acct-a',
  subject: 'user-a',
  permissions: ['orchestration:read', 'settings:write']
 };
 listHandler = async () => makeList('Account A Workspace', 'ENG');
 await panel.refreshAll();
 panel.openTrackerDetail('loc-a', panel.snapshotFor('loc-a').list.trackers[0], false);
 assert.equal(panel.snapshotFor('loc-a')?.list?.trackers[0]?.workspace, 'Account A Workspace');

 currentAccess = {
  authenticated: true,
  sessionId: 'sess-settings-acct-b',
  subject: 'user-b',
  permissions: ['orchestration:read', 'settings:write']
 };
 listHandler = async () => { throw new Error('ETIMEDOUT transient network failure'); };
 await panel.loadEnvironment(entryA);
 assert.equal(panel.snapshotFor('loc-a')?.list, undefined, 'non-auth network error under Account B must never carry over Account A list');
 assert.ok(panel.snapshotFor('loc-a')?.error.length > 0);
 assert.equal(panel.isDetailMode(), false);

 // 4. Same-account non-auth network error DOES preserve Account B's own loaded list
 listHandler = async () => makeList('Account B Workspace', 'OPS');
 await panel.loadEnvironment(entryA);
 assert.equal(panel.snapshotFor('loc-a')?.list?.trackers[0]?.workspace, 'Account B Workspace');
 listHandler = async () => { throw new Error('ETIMEDOUT transient network failure'); };
 await panel.loadEnvironment(entryA);
 assert.equal(panel.snapshotFor('loc-a')?.list?.trackers[0]?.workspace, 'Account B Workspace');
});

test('Batch 7B Round 2 P2 #7: IssueDetailPanel detects shifted comment pagination anchor, resets loadedOlderComments, and adopts new cursor cleanly', async () => {
 const { Panel } = await buildIssueDetailPanelClass();
 const mkComment = (id, minute) => ({
  id,
  body: 'Comment ' + id,
  createdAt: `2026-11-28T00:0${minute}:00Z`,
  url: null,
  author: { login: 'alice', name: 'Alice', avatarUrl: null }
 });
 const c1 = mkComment('c1', 1);
 const c2 = mkComment('c2', 2);
 const c3 = mkComment('c3', 3);
 const c4 = mkComment('c4', 4);
 const c5 = mkComment('c5', 5);
 let detailComments = [c3, c4];
 let detailCursor = 'cur-before-3';
 const pages = new Map([
  ['cur-before-3', { comments: [c1, c2], nextCursor: null }],
  ['cur-before-4', { comments: [c3], nextCursor: 'cur-before-3' }]
 ]);
 const conn = {
  ready: true,
  workflowsEnabled: false,
  sessionAccess: { authenticated: true, sessionId: 'sess-r2-7', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  supportsIssueLinkedThreads: () => false,
  supportsLinkedThreadRefreshes: () => false,
  canScope: () => true,
  issueDetail: async () => ({
   tracker: 'github', host: 'github.com', scope: 'org/repo', key: '42', displayKey: '#42',
   title: 'Pagination Anchor Test', url: 'https://github.com/org/repo/issues/42', author: null,
   state: { category: 'open', name: 'Open' }, createdAt: '2026-11-28T00:00:00Z',
   updatedAt: '2026-11-28T00:05:00Z', closedAt: null, assignees: [], labels: [],
   commentCount: detailComments.length, projectId: 'proj-1', projectTitle: 'Proj 1', body: 'Body',
   comments: detailComments, commentsCursor: detailCursor, events: [], linkedPullRequests: [],
   writable: false, states: [],
   capabilities: { comment: false, edit: false, labels: false, assignees: false, reactions: false },
   viewerPermissions: { comment: false, edit: false, labels: false, assignees: false, setState: false },
   commentAudiences: false
  }),
  issueComments: async (_ref, cursor) => pages.get(cursor)
 };
 const panel = makeIssueDetailPanel(Panel, conn);

 // First page [c3, c4] with cursor 'cur-before-3'
 await panel.loadDetail(false);
 assert.deepEqual(panel.comments.map((c) => c.id), ['c3', 'c4']);
 assert.equal(panel.commentsCursor, 'cur-before-3');

 // Load older page [c1, c2] with nextCursor: null -> anchor recorded as 'c3'
 await panel.loadOlderComments();
 assert.deepEqual(panel.comments.map((c) => c.id), ['c1', 'c2', 'c3', 'c4']);
 assert.equal(panel.commentsCursor, null);
 assert.equal(panel.olderCommentsAnchorId, 'c3');

 // New comment c5 shifts newest page to [c4, c5] with commentsCursor: 'cur-before-4' (c3 disappeared without overlap)
 detailComments = [c4, c5];
 detailCursor = 'cur-before-4';
 await panel.loadDetail(false);
 assert.deepEqual(panel.loadedOlderComments, [], 'boundary shift must reset loadedOlderComments');
 assert.equal(panel.olderCommentsAnchorId, '');
 assert.deepEqual(panel.comments.map((c) => c.id), ['c4', 'c5']);
 assert.equal(panel.commentsCursor, 'cur-before-4', 'boundary shift must adopt new commentsCursor');

 // Paging older comments now fetches comment c3 cleanly without gap
 await panel.loadOlderComments();
 assert.deepEqual(panel.comments.map((c) => c.id), ['c3', 'c4', 'c5']);
 assert.equal(panel.commentsCursor, 'cur-before-3');
});

test('Batch 7B Round 2 P2 #8: omitted host never borrows enterprise cached title/URL in IssuesPanel or IssueDetailPanel', async () => {
 const { Panel: ListPanel } = await buildIssuesPanelClass();
 const { Panel: DetailPanel } = await buildIssueDetailPanelClass();
 const enterpriseEntry = {
  tracker: 'github', host: 'ent.example.com', scope: 'org/repo', key: '42', displayKey: '#42',
  title: 'Enterprise Secret Issue #42', url: 'https://ent.example.com/org/repo/issues/42', author: null,
  state: { category: 'open', name: 'Open' }, createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:01:00Z', closedAt: null, assignees: [], labels: [],
  commentCount: 4, projectId: 'proj-a', projectTitle: 'Proj A', localId: 'loc-a', environmentId: 'env-a'
 };
 const conn = {
  ready: true,
  workflowsEnabled: false,
  sessionAccess: { authenticated: true, sessionId: 'sess-r2-8', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  supportsIssueLinkedThreads: () => false,
  supportsLinkedThreadRefreshes: () => false,
  canScope: () => true,
  listIssues: async () => ({
   entries: [enterpriseEntry],
   nextCursors: {}, trackers: [], scopes: [], errors: []
  })
 };
 const listPanel = makeIssuesPanel(ListPanel, {
  connection: conn,
  activeLocalId: 'loc-a',
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Env A', enabled: true, deleting: false }],
  connectionFor: (id) => (id === 'loc-a' ? conn : undefined)
 });
 await listPanel.loadList(false);

 // 1. openFromTarget with omitted host: '' must NOT borrow enterprise title/URL into selected or selectedInitialSummary
 listPanel.openTarget = {
  localId: 'loc-a',
  environmentId: 'env-a',
  projectId: 'proj-a',
  tracker: 'github',
  host: '',
  scope: 'org/repo',
  key: '42',
  title: '',
  url: '',
  nonce: 1
 };
 listPanel.openTargetChanged();
 assert.equal(listPanel.selected?.host, '');
 assert.equal(listPanel.selected?.title, '', 'omitted host must not borrow enterprise cached title');
 assert.equal(listPanel.selected?.url, '', 'omitted host must not borrow enterprise cached url');
 assert.equal(listPanel.selectedInitialSummary, undefined, 'omitted host must not pass enterprise entry as initialSummary');

 // 2. IssueDetailPanel.applyInitialSummaryIfMatching rejects non-empty initialSummary.host when this.host === ''
 const detailPanel = makeIssueDetailPanel(DetailPanel, conn, {
  projectId: 'proj-a',
  tracker: 'github',
  host: '',
  scope: 'org/repo',
  issueKey: '42',
  initialSummary: enterpriseEntry
 });
 detailPanel.applyInitialSummaryIfMatching();
 detailPanel.syncViewState();
 assert.equal(detailPanel.summary, undefined, 'applyInitialSummaryIfMatching must reject non-empty host when this.host is empty');
 assert.equal(detailPanel.displayTitleText, '');
 assert.equal(detailPanel.safeWebUrl, '');

 // Matching explicit enterprise host IS accepted
 detailPanel.host = 'ent.example.com';
 detailPanel.applyInitialSummaryIfMatching();
 detailPanel.syncViewState();
 assert.equal(detailPanel.summary, enterpriseEntry);
 assert.equal(detailPanel.displayTitleText, 'Enterprise Secret Issue #42');
});

test('Batch 7B Round 2 P2 #9: Index.openPullRequestFromIssue enforces host + port authority matching with default-port canonicalization', async () => {
 const { Page } = await buildWorkflowIntegrationClass();
 const conn = {
  ready: true,
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  canScope: () => true
 };
 const openedExternal = [];
 const registry = { clients: new Map([['loc-a', conn]]) };
 const page = makeWorkflowPage(Page, registry, {
  page: 'home-issues',
  openExternalUrl: async (url) => { openedExternal.push(url); }
 });

 // 1. Mismatched port (8443 vs 9443) rejects native PR routing and opens external URL
 page.openPullRequestFromIssue('loc-a', 'env-a', 'proj-1', 'org/repo', 7, 'git.example:8443', 'https://git.example:9443/org/repo/pull/7');
 assert.equal(page.prOpenTarget, undefined, 'port mismatch must reject native PR routing');
 assert.equal(page.page, 'home-issues');
 assert.deepEqual(openedExternal, ['https://git.example:9443/org/repo/pull/7']);

 // 2. Matching custom port (8443 vs 8443) allows native PR routing
 page.openPullRequestFromIssue('loc-a', 'env-a', 'proj-1', 'org/repo', 7, 'git.example:8443', 'https://git.example:8443/org/repo/pull/7');
 assert.equal(page.page, 'home-pulls');
 assert.equal(page.prOpenTarget?.host, 'git.example:8443');
 assert.equal(page.prOpenTarget?.number, 7);

 // 3. Default HTTPS port (:443) matches bare host in both directions
 page.page = 'home-issues';
 page.prOpenTarget = undefined;
 page.openPullRequestFromIssue('loc-a', 'env-a', 'proj-1', 'org/repo', 8, 'github.com', 'https://github.com:443/org/repo/pull/8');
 assert.equal(page.page, 'home-pulls');
 assert.equal(page.prOpenTarget?.host, 'github.com');
 assert.equal(page.prOpenTarget?.number, 8);

 page.page = 'home-issues';
 page.prOpenTarget = undefined;
 page.openPullRequestFromIssue('loc-a', 'env-a', 'proj-1', 'org/repo', 9, 'github.com:443', 'https://github.com/org/repo/pull/9');
 assert.equal(page.page, 'home-pulls');
 assert.equal(page.prOpenTarget?.host, 'github.com');
 assert.equal(page.prOpenTarget?.number, 9);

 // 4. Default HTTP port (:80) matches http:// bare host, but rejects https:// mismatch
 page.page = 'home-issues';
 page.prOpenTarget = undefined;
 page.openPullRequestFromIssue('loc-a', 'env-a', 'proj-1', 'org/repo', 10, 'git.local:80', 'http://git.local/org/repo/pull/10');
 assert.equal(page.page, 'home-pulls');
 assert.equal(page.prOpenTarget?.host, 'git.local');

 page.page = 'home-issues';
 page.prOpenTarget = undefined;
 page.openPullRequestFromIssue('loc-a', 'env-a', 'proj-1', 'org/repo', 11, 'git.local:80', 'https://git.local/org/repo/pull/11');
 assert.equal(page.prOpenTarget, undefined, ':80 on https URL is non-default and must open externally');
 assert.equal(page.page, 'home-issues');
 assert.equal(openedExternal[openedExternal.length - 1], 'https://git.local/org/repo/pull/11');
});

test('Batch 7B Round 2 P2 #10: Index cancels in-flight startIssueAgentTask on detail leave (onBackPress & onDetailChange) and validates cross-env explicit project before registry.select', async () => {
 const projectsMod = await import(projectsUrl);
 const { IssuesPanelController, issuesMod } = await buildIssuesPanelClass();
 const bindEnvMethod = source.slice(
  source.indexOf('  private bindEnvironment(): void'),
  source.indexOf('  private workspace(): WorkspaceActions')
 );
 const beginDraftMethod = source.slice(
  source.indexOf('  private async beginDraft('),
  source.indexOf('  private refreshAttachments(): void')
 );
 const startIssueMethod = source.slice(
  source.indexOf('  private async startIssueAgentTask('),
  source.indexOf('  private optionalRegistry()')
 );
 const backMethod = source.slice(
  source.indexOf('  onBackPress()'),
  source.indexOf('  private async refreshPeerPermission()')
 );
 const compiled = ts.transpileModule(
  'let client = initialClient;\n' +
  'const bindClient = (next) => { if (next) client = next; };\n' +
  'return class { ' +
  bindEnvMethod + '\n' +
  beginDraftMethod + '\n' +
  startIssueMethod + '\n' +
  backMethod + ' }',
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
 ).outputText;

 const makeClient = (id, envId, label, shellProjects) => ({
  id,
  ready: true,
  environmentLabel: label,
  draftScope: '',
  attachments: [],
  attachment: undefined,
  worktreeSetup: undefined,
  connectionPending: false,
  reconnectPending: false,
  scratchWorkspaceRoot: '',
  shell: { liveSynced: true, hasSnapshot: true, threads: [], projects: shellProjects },
  generationValue: () => 1,
  currentEnvironmentId: () => envId,
  canScope: () => true,
  supports: () => false,
  clearWorktreeSetup() { this.worktreeSetup = undefined; },
  bindDraftAttachments() {}
 });
 const clientA = makeClient('loc-a', 'env-a', 'Mac A', [{ id: 'proj-a', label: 'Proj A', workspaceRoot: '/a' }]);
 const clientB = makeClient('loc-b', 'env-b', 'Mac B', [
  { id: 'proj-b', label: 'Proj B', workspaceRoot: '/b' },
  { id: 'proj-b-archived', label: 'Archived B', workspaceRoot: '/b-old', archivedAt: '2026-11-01T00:00:00Z' }
 ]);

 const Page = new Function(
  'initialClient', 'util', 'draftSettings', 'emptyWorkMap', 'emptyLiveThinkingRow',
  'emptyFloatingCapsule', 'attachPendingSubagentRequests', 'buildProjectGroups',
  'workspacePrefs', 'scopedProjectView', 'scopedThreadView', 'samePath', 'AttachmentPicker',
  'issueSessionIdentityKey', 'issueSessionPrincipalKey',
  compiled
 )(
  clientA,
  { generateRandomUUID: () => 'draft-r2-10' },
  (existing) => existing.settings || { modelSelection: { instanceId: 'i1', model: 'm1' }, runtimeMode: 'auto', interactionMode: 'default' },
  emptyWorkMap,
  emptyLiveThinkingRow,
  () => ({}),
  attachPendingSubagentRequests,
  projectsMod.buildProjectGroups,
  { projectGroupingMode: 'flat' },
  projectsMod.scopedProjectView,
  projectsMod.scopedThreadView,
  projectsMod.samePath,
  class {
   constructor(owner) { this.owner = owner; }
   belongsTo(c) { return this.owner === c; }
   clear() {}
   canRetry() { return false; }
  },
  issuesMod.issueSessionIdentityKey,
  issuesMod.issueSessionPrincipalKey
 );

 let page;
 const selectCalls = [];
 const registry = {
  directory: {
   selectedLocalId: 'loc-a',
   entries: [
    { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', base: 'https://a.test', enabled: true, deleting: false },
    { localId: 'loc-b', environmentId: 'env-b', label: 'Mac B', base: 'https://b.test', enabled: true, deleting: false }
   ]
  },
  clients: new Map([['loc-a', clientA], ['loc-b', clientB]]),
  entryVisible: () => true,
  select: async (id) => {
   selectCalls.push(id);
   registry.directory.selectedLocalId = id;
   page.bindEnvironment();
  }
 };

 let resolveDefaults;
 const homeCtrl = new IssuesPanelController();
 homeCtrl.handleBack = () => true;
 const chatCtrl = new IssuesPanelController();
 chatCtrl.handleBack = () => true;
 const projCtrl = new IssuesPanelController();
 projCtrl.handleBack = () => true;

 page = Object.assign(new Page(), {
  alive: true,
  busy: false,
  unknown: false,
  page: 'home-issues',
  homeTabDetailOpen: true,
  selectedLocalId: 'loc-a',
  projectId: 'proj-a',
  threadId: 'existing-t1',
  draftMode: false,
  activeDraftId: '',
  prompt: 'existing thread prompt',
  draftContext: [],
  draftRecords: [],
  draftWorkspace: { worktreePath: '' },
  attachments: [],
  models: [{ instanceId: 'inst-1', model: 'model-1' }],
  status: '',
  panelOpen: false,
  panel: '',
  issueNavEpoch: 0,
  workflowNavEpoch: 0,
  preservePageDuringEnvSelectDepth: 0,
  homeIssuesController: homeCtrl,
  chatIssuesController: chatCtrl,
  projectIssuesController: projCtrl,
  keyboard: { reset() {} },
  environmentEntries: registry.directory.entries,
  scopedProjects: [
   { localId: 'loc-a', environmentId: 'env-a', id: 'proj-a', label: 'Proj A', workspaceRoot: '/a' },
   { localId: 'loc-b', environmentId: 'env-b', id: 'proj-b', label: 'Proj B', workspaceRoot: '/b' },
   { localId: 'loc-b', environmentId: 'env-b', id: 'proj-b-archived', label: 'Archived B', workspaceRoot: '/b-old', archivedAt: '2026-11-01T00:00:00Z' }
  ],
  scopedThreads: [],
  projects: clientA.shell.projects,
  pickers: new Map(),
  picker: { clear() {}, canRetry: () => false },
  textDrafts: new Map(),
  contextDrafts: new Map(),
  source: { update() {} },
  savingShare: false,
  registry: () => registry,
  draftKey: () => page.selectedLocalId + '\nT:' + page.threadId,
  newDraftDefaults: () => new Promise((resolve) => { resolveDefaults = resolve; }),
  resolveDraftModelChoice: (choice, fallback) => choice || fallback || { instanceId: 'inst-1', model: 'model-1' },
  stopBrowserPreviewWatch: () => {},
  rememberProject: () => {},
  draftRecord: () => ({ draftId: page.activeDraftId, localId: page.selectedLocalId, projectId: page.projectId, text: page.prompt }),
  persistDraft: async () => {},
  loadBranches: async () => {},
  loadDraftRepositories: async () => {},
  openProjectPicker: () => { page.page = 'choose-project'; },
  clearInlineMention: () => {},
  syncProjectFilter: () => {},
  ensureBrowserPreviewWatch: () => {},
  refreshFloatingCapsule: () => {},
  resolveActiveModel: () => {},
  currentWorkspace: () => undefined,
  incomingPairing: () => {}
 });

 // 1. Leaving Issue Detail via homeIssuesController.handleBack() / onBackPress() bumps issueNavEpoch and cancels in-flight startIssueAgentTask
 const pendingBack = page.startIssueAgentTask('loc-a', 'proj-a', 'Should cancel on back', 'env-a');
 await new Promise(setImmediate);
 assert.equal(typeof resolveDefaults, 'function');
 const epochBeforeBack = page.issueNavEpoch;
 assert.equal(page.onBackPress(), true);
 assert.equal(page.issueNavEpoch, epochBeforeBack + 1, 'onBackPress handling homeIssuesController.handleBack() must bump issueNavEpoch');
 resolveDefaults({ modelSelection: { instanceId: 'inst-1', model: 'model-1' }, runtimeMode: 'auto', workspace: { worktreePath: '' } });
 await pendingBack;
 assert.equal(page.page, 'home-issues');
 assert.equal(page.draftMode, false);
 assert.equal(page.prompt, 'existing thread prompt');

 // Verify chatIssuesController & projectIssuesController branches in onBackPress() also bump issueNavEpoch
 page.page = 'issues';
 const epochBeforeChatBack = page.issueNavEpoch;
 assert.equal(page.onBackPress(), true);
 assert.equal(page.issueNavEpoch, epochBeforeChatBack + 1);
 page.page = 'project-issues';
 const epochBeforeProjBack = page.issueNavEpoch;
 assert.equal(page.onBackPress(), true);
 assert.equal(page.issueNavEpoch, epochBeforeProjBack + 1);

 // 2. Leaving Issue Detail via real extracted Index.ets onDetailChange(false) bumps issueNavEpoch and cancels in-flight startIssueAgentTask
 const homeIssuesSite = source.slice(source.indexOf('if (this.keepHomeIssuesMounted())'), source.indexOf('if (this.keepProjectIssuesMounted())'));
 const projIssuesSite = source.slice(source.indexOf('if (this.keepProjectIssuesMounted())'), source.indexOf("if (this.page !== 'home-pulls'"));
 const chatIssuesSite = source.slice(source.indexOf('if (this.keepChatIssuesMounted())'), source.indexOf('if (this.keepChatIssuesMounted())') + 1200);
 for (const [label, site] of [['home-issues', homeIssuesSite], ['project-issues', projIssuesSite], ['chat-issues', chatIssuesSite]]) {
  const m = site.match(/onDetailChange:\s*\(open:\s*boolean\)\s*=>\s*\{[\s\S]*?\n\s*\},/);
  assert.ok(m, `${label} must define onDetailChange`);
  assert.ok(m[0].includes('if (!open)') && m[0].includes('this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;'), `${label} onDetailChange(false) must bump issueNavEpoch`);
 }
 const homeDetailMatch = homeIssuesSite.match(/onDetailChange:\s*(\(open:\s*boolean\)\s*=>\s*\{[\s\S]*?\n\s*\}),/);
 const homeOnDetailChange = new Function(
  ts.transpileModule('return function(open) { (' + homeDetailMatch[1] + ')(open); };', {
   compilerOptions: { target: ts.ScriptTarget.ES2022 }
  }).outputText
 )();

 page.page = 'home-issues';
 page.homeTabDetailOpen = true;
 resolveDefaults = undefined;
 const pendingDetailClose = page.startIssueAgentTask('loc-a', 'proj-a', 'Should cancel on detail close', 'env-a');
 await new Promise(setImmediate);
 assert.equal(typeof resolveDefaults, 'function');
 const epochBeforeDetailClose = page.issueNavEpoch;
 homeOnDetailChange.call(page, false);
 assert.equal(page.homeTabDetailOpen, false);
 assert.equal(page.issueNavEpoch, epochBeforeDetailClose + 1);
 resolveDefaults({ modelSelection: { instanceId: 'inst-1', model: 'model-1' }, runtimeMode: 'auto', workspace: { worktreePath: '' } });
 await pendingDetailClose;
 assert.equal(page.page, 'home-issues');
 assert.equal(page.draftMode, false);
 assert.equal(page.prompt, 'existing thread prompt');

 // 3. Cross-env startIssueAgentTask targeting archived or missing explicit project aborts BEFORE registry.select(targetLocal)
 page.selectedLocalId = 'loc-a';
 registry.directory.selectedLocalId = 'loc-a';
 selectCalls.length = 0;

 await page.startIssueAgentTask('loc-b', 'proj-b-archived', 'Archived cross-env', 'env-b');
 assert.deepEqual(selectCalls, [], 'archived cross-env project must abort BEFORE calling registry.select');
 assert.equal(page.selectedLocalId, 'loc-a');
 assert.match(page.status, /已归档/);

 await page.startIssueAgentTask('loc-b', 'proj-b-missing', 'Missing cross-env', 'env-b');
 assert.deepEqual(selectCalls, [], 'missing cross-env project must abort BEFORE calling registry.select');
 assert.equal(page.selectedLocalId, 'loc-a');
 assert.match(page.status, /未找到/);

 // Also verify shell.projects fallback when scopedProjects has no loc-b entries yet
 page.scopedProjects = [{ localId: 'loc-a', environmentId: 'env-a', id: 'proj-a', label: 'Proj A', workspaceRoot: '/a' }];
 await page.startIssueAgentTask('loc-b', 'proj-b-archived', 'Archived via shell', 'env-b');
 await page.startIssueAgentTask('loc-b', 'proj-b-unknown', 'Missing via shell', 'env-b');
 assert.deepEqual(selectCalls, [], 'shell.projects fallback must also abort BEFORE calling registry.select');
 assert.equal(page.selectedLocalId, 'loc-a');
});

test('Batch 7B Round 2 P2 #11: IssuesPanel filter sheet cancel/back restores backup with 0 RPCs while applyFilterSheet commits and reloads', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const listReqs = [];
 const clientA = {
  ready: true,
  sessionAccess: { authenticated: true, sessionId: 'sess-r2-11', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async (req) => {
   listReqs.push(req);
   return { entries: [], nextCursors: {}, trackers: [], scopes: [], errors: [] };
  },
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const panel = makeIssuesPanel(Panel, {
  connection: clientA,
  activeLocalId: 'loc-a',
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Env A', enabled: true, deleting: false }],
  connectionFor: (id) => (id === 'loc-a' ? clientA : undefined)
 });

 await panel.loadList(false);
 assert.equal(listReqs.length, 1);
 assert.equal(panel.stateFilter, 'open');

 // 1. Open filter sheet, mutate filters, dismiss via cancelFilterSheet() -> restores snapshot with 0 extra RPCs
 panel.openFilterSheet();
 assert.equal(panel.filterSheetOpen, true);
 panel.stateFilter = 'closed';
 panel.involvementFilter = 'assigned';
 panel.sortOrder = 'created';
 panel.toggleFilterLabel('bug');
 panel.cancelFilterSheet();
 assert.equal(panel.filterSheetOpen, false);
 assert.equal(panel.stateFilter, 'open');
 assert.equal(panel.involvementFilter, 'all');
 assert.equal(panel.sortOrder, 'updated');
 assert.deepEqual(panel.labelFilters, []);
 assert.equal(listReqs.length, 1, 'cancelFilterSheet must not trigger extra listIssues RPCs');

 // 2. Dismiss via handleSystemBack() also restores backup with 0 extra RPCs
 panel.openFilterSheet();
 panel.stateFilter = 'closed';
 assert.equal(panel.handleSystemBack(), true);
 assert.equal(panel.filterSheetOpen, false);
 assert.equal(panel.stateFilter, 'open');
 assert.equal(listReqs.length, 1, 'system Back dismissing filter sheet must not trigger extra listIssues RPCs');

 // 3. Commit via applyFilterSheet() ('应用并刷新') keeps changes and reloads
 panel.openFilterSheet();
 panel.stateFilter = 'closed';
 panel.toggleFilterLabel('p0');
 panel.applyFilterSheet();
 await new Promise(setImmediate);
 assert.equal(panel.filterSheetOpen, false);
 assert.equal(panel.stateFilter, 'closed');
 assert.deepEqual(panel.labelFilters, ['p0']);
 assert.equal(panel.filterBackup, undefined);
 assert.equal(listReqs.length, 2);
 assert.equal(listReqs[1].state, 'closed');
 assert.deepEqual(listReqs[1].labels, ['p0']);
});

test('Batch 7B Round 2 P2 #12: IssueTrackerSettingsPanel disconnect + immediate closeDetail still refreshes envSnapshots while keeping detail closed', async () => {
 const { Panel, issuesMod } = await buildIssueTrackerSettingsPanelClass();
 let connected = true;
 let resolveConnect;
 let listCalls = 0;
 const connectReqs = [];
 const makeList = () => ({
  trackers: [{
   tracker: 'linear',
   displayName: 'Linear',
   accountId: 'acc-1',
   connected,
   workspace: connected ? 'Acme' : undefined,
   account: connected ? 'alice' : null,
   credential: { label: 'API Key', helpUrl: null, fields: [] },
   fields: {},
   scopes: connected ? [{ key: 'ENG', name: 'Engineering' }] : []
  }],
  accounts: [],
  bindings: {},
  accountBindings: {}
 });
 const connA = {
  ready: true,
  sessionAccess: { authenticated: true, sessionId: 'sess-r2-12', permissions: ['orchestration:read', 'settings:write'] },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  supportsIssueTrackerAccounts: () => true,
  canScope: () => true,
  refreshSessionAccess: async () => {},
  listIssueTrackers: async () => {
   listCalls += 1;
   return makeList();
  },
  connectIssueTracker: (req) => {
   connectReqs.push(req);
   return new Promise((resolve) => {
    resolveConnect = () => {
     connected = req.token !== null;
     resolve(makeList().trackers[0]);
    };
   });
  }
 };
 const panel = makeIssueTrackerSettingsPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  projects: [],
  connectionFor: (id) => (id === 'loc-a' ? connA : undefined)
 });

 await panel.refreshAll();
 assert.equal(listCalls, 1);
 assert.equal(panel.snapshotFor('loc-a')?.list?.trackers[0]?.connected, true);

 panel.openTrackerDetail('loc-a', panel.snapshotFor('loc-a').list.trackers[0], false);
 assert.equal(panel.isDetailMode(), true);

 const pendingDisconnect = panel.disconnectTracker(
  'loc-a',
  'linear',
  'acc-1',
  connA,
  connA.generationValue(),
  'env-a',
  connA.sessionAccess,
  issuesMod.issueSessionIdentityKey(connA.sessionAccess),
  panel.detailEpoch
 );
 await new Promise(setImmediate);
 assert.equal(typeof resolveConnect, 'function');
 assert.equal(connectReqs[0].token, null);

 // Immediately close detail BEFORE connectIssueTracker resolves
 panel.closeDetail();
 assert.equal(panel.isDetailMode(), false);
 assert.equal(panel.selectedLocalId, '');

 // Resolve disconnect -> post-write listIssueTrackers() STILL runs and updates envSnapshots while leaving detail closed
 resolveConnect();
 await pendingDisconnect;
 assert.equal(listCalls, 2, 'post-write listIssueTrackers() must still run after closeDetail()');
 assert.equal(panel.snapshotFor('loc-a')?.list?.trackers[0]?.connected, false, 'envSnapshots must update to disconnected');
 assert.equal(panel.isDetailMode(), false, 'detail form must stay closed');
 assert.equal(panel.selectedLocalId, '');
 assert.equal(panel.detailNotice, '');
});

test('Batch 7B Round 2 P2 #13: IssuesPanel reconnect during in-flight gen-1 issueTemplates invalidates stale request and launches gen-2 load', async () => {
 const { Panel } = await buildIssuesPanelClass();
 let gen = 1;
 const sessionId = 'sess-r2-13';
 const tplCalls = [];
 const clientA = {
  ready: true,
  get sessionAccess() {
   return { authenticated: true, sessionId, permissions: ['orchestration:read', 'source-control:write'] };
  },
  generationValue: () => gen,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   entries: [],
   nextCursors: {},
   trackers: [{ tracker: 'github', host: 'github.com', configured: true, capabilities: { create: true, templates: true } }],
   scopes: [{ projectId: 'proj-a', tracker: 'github', host: 'github.com', scope: 'org/repo' }],
   errors: []
  }),
  issueTemplates: () => {
   const callGen = gen;
   return new Promise((resolve) => { tplCalls.push({ gen: callGen, resolve }); });
  },
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const panel = makeIssuesPanel(Panel, {
  connection: clientA,
  activeLocalId: 'loc-a',
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Env A', enabled: true, deleting: false }],
  projects: [{ localId: 'loc-a', environmentId: 'env-a', id: 'proj-a', label: 'Proj A', workspaceRoot: '/a' }],
  connectionFor: (id) => (id === 'loc-a' ? clientA : undefined)
 });

 await panel.loadList(false);
 panel.openCreateSheet();
 await new Promise(setImmediate);
 assert.equal(tplCalls.length, 1);
 assert.equal(tplCalls[0].gen, 1);
 assert.equal(panel.createMetaInFlightGen, 1);
 assert.equal(panel.createTemplatesLoading, true);
 panel.createTitle = 'Issue drafted during reconnect';
 assert.equal(panel.canSubmitCreateIssue(), false);

 // Reconnect to gen-2 (same sessionId) while gen-1 issueTemplates() is still pending
 gen = 2;
 // Refresh target cache metadata to gen-2 (or syncViewState after gen-2 list refresh)
 await panel.loadList(false);
 await new Promise(setImmediate);
 assert.equal(tplCalls.length, 2, 'syncViewState() on gen-2 must immediately launch gen-2 issueTemplates()');
 assert.equal(tplCalls[1].gen, 2);
 assert.equal(panel.createMetaInFlightGen, 2);

 // Gen-2 templates resolve -> form becomes submittable immediately
 tplCalls[1].resolve({ templates: [], externalTemplates: [], blankIssuesEnabled: true });
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.equal(panel.createTemplatesLoaded, true);
 assert.equal(panel.createMetaLoadedGen, 2);
 assert.equal(panel.canSubmitCreateIssue(), true, 'create form must become submittable on gen-2');

 // Late stale gen-1 response (with blankIssuesEnabled: false) MUST be ignored
 tplCalls[0].resolve({ templates: [], externalTemplates: [], blankIssuesEnabled: false });
 await new Promise(setImmediate);
 assert.equal(panel.createBlankIssuesEnabled, true);
 assert.equal(panel.createTemplatesLoaded, true);
 assert.equal(panel.canSubmitCreateIssue(), true);
});

test('Batch 7B Round 2 P2 #14: IssueDetailPanel ignores late IssueUnavailableError from Issue A after navigating to Issue B in same env', async () => {
 const { Panel, wireMod } = await buildIssueDetailPanelClass();
 let rejectIssueA;
 let rejectStaleB;
 let bCalls = 0;
 const makeDetail = (key, title) => ({
  tracker: 'github', host: 'github.com', scope: 'org/repo', key, displayKey: '#' + key,
  title, url: `https://github.com/org/repo/issues/${key}`, author: null,
  state: { category: 'open', name: 'Open' }, createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:01:00Z', closedAt: null, assignees: [], labels: [],
  commentCount: 0, projectId: 'proj-1', projectTitle: 'Proj 1', body: 'Body ' + key,
  comments: [], commentsCursor: null, events: [], linkedPullRequests: [],
  writable: true, states: [{ category: 'open', name: 'Open' }],
  capabilities: { comment: true, edit: true, labels: true, assignees: true, reactions: false },
  viewerPermissions: { comment: true, edit: true, labels: true, assignees: true, setState: true },
  commentAudiences: false
 });
 const conn = {
  ready: true,
  workflowsEnabled: false,
  sessionAccess: { authenticated: true, sessionId: 'sess-r2-14', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  supportsIssueLinkedThreads: () => false,
  supportsLinkedThreadRefreshes: () => false,
  canScope: () => true,
  issueDetail: (ref) => {
   if (ref.key === '10') {
    return new Promise((_res, rej) => { rejectIssueA = rej; });
   }
   bCalls += 1;
   if (bCalls === 2) {
    return new Promise((_res, rej) => { rejectStaleB = rej; });
   }
   return Promise.resolve(makeDetail('20', 'Issue B Intact'));
  }
 };
 const panel = makeIssueDetailPanel(Panel, conn, { issueKey: '10' });
 panel.lastTargetKey = panel.issueTargetKey();

 // Start Issue A load (pending), then navigate to Issue B in the SAME env
 const pendingA = panel.loadDetail(true);
 await new Promise(setImmediate);
 assert.equal(typeof rejectIssueA, 'function');

 panel.issueKey = '20';
 panel.targetChanged();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.equal(panel.detail?.key, '20');
 assert.equal(panel.detail?.title, 'Issue B Intact');
 assert.equal(panel.accessRevoked, false);

 // Late IssueUnavailableError from Issue A MUST NOT lock/clear Issue B
 rejectIssueA(new wireMod.RpcFailure('Issue A unavailable', true, 'IssueUnavailableError', 'disabled'));
 await pendingA;
 assert.equal(panel.accessRevoked, false, 'late Issue A IssueUnavailableError must not revoke Issue B');
 assert.equal(panel.detail?.key, '20', 'Issue B detail must stay intact');
 assert.equal(panel.detail?.title, 'Issue B Intact');
 assert.equal(panel.error, '');

 // Stale loadSeq IssueUnavailableError on Issue B itself after newer loadSeq succeeded also does NOT lock/clear Issue B
 const staleLoadB = panel.loadDetail(true);
 await new Promise(setImmediate);
 assert.equal(typeof rejectStaleB, 'function');
 await panel.loadDetail(false);
 assert.equal(panel.detail?.key, '20');
 rejectStaleB(new wireMod.RpcFailure('Stale seq unavailable', true, 'IssueUnavailableError', 'disabled'));
 await staleLoadB;
 assert.equal(panel.accessRevoked, false);
 assert.equal(panel.detail?.key, '20');
 assert.equal(panel.error, '');
});

test('Batch 7B Round 2 P2 #15: IssuesPanel excludes capabilities.create === false trackers from buildCreateScopeOptions and blocks submitCreateIssue', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const createCalls = [];
 const clientA = {
  ready: true,
  sessionAccess: { authenticated: true, sessionId: 'sess-r2-15', permissions: ['orchestration:read', 'source-control:write'] },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true, // Session HAS source-control:write
  listIssues: async () => ({
   entries: [{
    tracker: 'github', host: 'ro.example.com', scope: 'org/ro-repo', key: '1', displayKey: '#1',
    title: 'Read-only tracker issue', url: 'https://ro.example.com/org/ro-repo/issues/1', author: null,
    state: { category: 'open', name: 'Open' }, createdAt: '2026-11-28T00:00:00Z',
    updatedAt: '2026-11-28T00:01:00Z', closedAt: null, assignees: [], labels: [],
    commentCount: 0, projectId: 'proj-ro', projectTitle: 'RO Project'
   }],
   nextCursors: {},
   trackers: [
    { tracker: 'github', host: 'ro.example.com', configured: true, capabilities: { create: false, templates: false } },
    { tracker: 'github', host: 'rw.example.com', configured: true, capabilities: { create: true, templates: true } }
   ],
   scopes: [
    { projectId: 'proj-ro', tracker: 'github', host: 'ro.example.com', scope: 'org/ro-repo' },
    { projectId: 'proj-rw', tracker: 'github', host: 'rw.example.com', scope: 'org/rw-repo' }
   ],
   errors: []
  }),
  createIssue: async (req) => {
   createCalls.push(req);
   return { key: '99', displayKey: '#99', url: 'https://ro.example.com/org/ro-repo/issues/99' };
  }
 };
 const panel = makeIssuesPanel(Panel, {
  connection: clientA,
  activeLocalId: 'loc-a',
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Env A', enabled: true, deleting: false }],
  projects: [
   { localId: 'loc-a', environmentId: 'env-a', id: 'proj-ro', label: 'RO Project', workspaceRoot: '/ro' },
   { localId: 'loc-a', environmentId: 'env-a', id: 'proj-rw', label: 'RW Project', workspaceRoot: '/rw' }
  ],
  connectionFor: (id) => (id === 'loc-a' ? clientA : undefined)
 });

 await panel.loadList(false);
 const opts = panel.buildCreateScopeOptions();
 assert.deepEqual(opts.map((o) => o.scope), ['org/rw-repo'], 'capabilities.create === false must be excluded from buildCreateScopeOptions');

 // Even if a create option for the read-only tracker is directly selected, canSubmitCreateIssue & submitCreateIssue block it
 const roOpt = {
  key: JSON.stringify(['loc-a', 'env-a', 'proj-ro', 'github', 'ro.example.com', 'org/ro-repo']),
  localId: 'loc-a',
  environmentId: 'env-a',
  environmentLabel: 'Env A',
  projectId: 'proj-ro',
  projectTitle: 'RO Project',
  tracker: 'github',
  host: 'ro.example.com',
  scope: 'org/ro-repo',
  displayLabel: 'RO Project (org/ro-repo)'
 };
 panel.createScopeOptions = [roOpt];
 panel.createSelectedScopeKey = roOpt.key;
 panel.createPinnedTarget = roOpt;
 panel.createTargetInvalid = false;
 panel.createTemplatesLoaded = true;
 panel.createTemplatesLoading = false;
 panel.createTemplatesError = '';
 panel.createBlankIssuesEnabled = true;
 panel.createTitle = 'Blocked issue';

 assert.equal(panel.canSubmitCreateIssue(), false);
 await panel.submitCreateIssue();
 assert.equal(createCalls.length, 0, 'submitCreateIssue must block capabilities.create === false even with source-control:write');
 assert.equal(panel.createTargetInvalid, true);
 assert.equal(panel.createError, '该追踪器不支持创建议题');
});

test('Batch 7B Round 2 P2 #16: IssuesPanel saveCurrentAsView preserves activeSavedViewId and surfaces error in filterNotice & onStatus when saveIssueSavedView rejects (33rd view cap)', async () => {
 const capError = '最多只能保存 32 个议题视图，请先删除旧视图';
 const existing32 = Array.from({ length: 32 }, (_, idx) => ({
  id: 'view-' + String(idx + 1),
  name: 'View ' + String(idx + 1),
  query: '',
  state: 'open',
  involvement: 'all',
  sort: 'updated',
  labels: [],
  assignee: null
 }));
 const { Panel } = await buildIssuesPanelClass({
  localIssueSavedViews: () => existing32.slice(),
  saveIssueSavedView: async () => { throw new Error(capError); }
 });
 const statuses = [];
 const panel = makeIssuesPanel(Panel, {
  savedViews: existing32.slice(),
  activeSavedViewId: 'view-1',
  saveViewName: '',
  onStatus: (msg) => { statuses.push(msg); }
 });

 await panel.saveCurrentAsView();
 assert.equal(panel.activeSavedViewId, 'view-1', 'rejected saveIssueSavedView must preserve previous activeSavedViewId');
 assert.equal(panel.savedViews.length, 32);
 assert.equal(panel.filterNotice, capError, 'error must be surfaced in filterNotice');
 assert.deepEqual(statuses, [capError], 'onStatus must display error and never report success');
 assert.equal(statuses.some((m) => m.includes('已保存视图') || m.includes('已更新视图')), false);
});

test('Batch 7B Round 3 P1 #1: IssueDetailPanel never shares drafts or public audience across unverified sessions with identical permissions', async () => {
 const { Panel, retainedCommentDrafts, retainedCommentAudienceDrafts, retainedEditDrafts, issuesMod } = await buildIssueDetailPanelClass();
 const sessionA = { authenticated: true, permissions: ['orchestration:read', 'source-control:write'] };
 const sessionB = { authenticated: true, permissions: ['orchestration:read', 'source-control:write'] };
 assert.equal(issuesMod.issueSessionPrincipalKey(sessionA), '', 'session without principal fields must have empty principal key');
 assert.equal(issuesMod.issueSessionIdentityKey(sessionA), issuesMod.issueSessionIdentityKey(sessionB), 'both unverified sessions share identical identity signature');

 let currentAccess = sessionA;
 const detail = {
  tracker: 'jira',
  host: 'acme.atlassian.net',
  scope: 'JSM',
  key: 'JSM-301',
  displayKey: 'JSM-301',
  title: 'Server Ticket Title',
  url: 'https://acme.atlassian.net/browse/JSM-301',
  author: { login: 'cust', name: 'Customer', avatarUrl: null },
  state: { category: 'open', name: 'Open' },
  createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:01:00Z',
  closedAt: null,
  assignees: [],
  labels: [],
  commentCount: 0,
  projectId: 'proj-jsm',
  projectTitle: 'Service Desk',
  body: 'Server Ticket Body',
  comments: [],
  commentsCursor: null,
  events: [],
  linkedPullRequests: [],
  writable: true,
  states: [{ category: 'open', name: 'Open' }],
  capabilities: { comment: true, edit: true, labels: true, assignees: true, reactions: false },
  viewerPermissions: { comment: true, edit: true, labels: true, assignees: true, setState: true },
  commentAudiences: true
 };
 const conn = {
  ready: true,
  workflowsEnabled: false,
  get sessionAccess() { return currentAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  supportsIssueLinkedThreads: () => false,
  supportsLinkedThreadRefreshes: () => false,
  canScope: () => true,
  issueDetail: async () => detail
 };
 const panel = makeIssueDetailPanel(Panel, conn, {
  projectId: 'proj-jsm',
  tracker: 'jira',
  host: 'acme.atlassian.net',
  scope: 'JSM',
  issueKey: 'JSM-301',
  detail
 });
 panel.syncViewState();

 // Session A writes comment draft, sets 'public' audience, and edits title/body
 assert.equal(panel.issueDraftKey(), '', 'unverified session must never produce a shared retained-draft map key');
 panel.commentAudience = 'public';
 panel.commentBody = 'Session A Private Public Reply';
 panel.persistCommentDraft(panel.commentBody);
 panel.persistCommentAudience('public');
 panel.toggleEditCard();
 assert.equal(panel.editingOpen, true);
 panel.editTitle = 'Session A Private Edit Title';
 panel.editBody = 'Session A Private Edit Body';
 panel.persistEditDraft(panel.editTitle, panel.editBody);

 assert.equal(retainedCommentDrafts.size, 0, 'unverified session must never write to retainedCommentDrafts');
 assert.equal(retainedCommentAudienceDrafts.size, 0, 'unverified session must never write to retainedCommentAudienceDrafts');
 assert.equal(retainedEditDrafts.size, 0, 'unverified session must never write to retainedEditDrafts');

 // Switch to new sessionAccess object instance with identical permissions (same conn, same gen)
 currentAccess = sessionB;
 panel.syncViewState();

 assert.equal(panel.commentBody, '', 'new unverified session object must clear commentBody');
 assert.equal(panel.commentAudience, 'internal', 'new unverified session object must reset commentAudience to internal');
 assert.equal(panel.editingOpen, false, 'new unverified session object must close edit card');
 assert.equal(panel.editTitle, '', 'new unverified session object must clear editTitle');
 assert.equal(panel.editBody, '', 'new unverified session object must clear editBody');
 assert.equal(panel.detail, undefined, 'new unverified session object must invalidate prior session detail');

 // Reload detail under Session B and verify fresh mount also restores zero drafts from Session A
 await panel.loadDetail(false);
 panel.toggleEditCard();
 assert.equal(panel.editTitle, 'Server Ticket Title');
 assert.equal(panel.editBody, 'Server Ticket Body');
 panel.restoreDraftsForCurrentTarget();
 assert.equal(panel.commentBody, '');
 assert.equal(panel.commentAudience, 'internal');

 const freshPanelB = makeIssueDetailPanel(Panel, conn, {
  projectId: 'proj-jsm',
  tracker: 'jira',
  host: 'acme.atlassian.net',
  scope: 'JSM',
  issueKey: 'JSM-301'
 });
 freshPanelB.restoreDraftsForCurrentTarget();
 assert.equal(freshPanelB.commentBody, '');
 assert.equal(freshPanelB.commentAudience, 'internal');
 assert.equal(freshPanelB.editTitle, '');
 assert.equal(freshPanelB.editBody, '');
 assert.equal(retainedCommentDrafts.size, 0);
 assert.equal(retainedCommentAudienceDrafts.size, 0);
 assert.equal(retainedEditDrafts.size, 0);
});

test('Batch 7B Round 3 P1 #2: IssueTrackerSettingsPanel confirmDisconnect dialog callback aborts with 0 RPCs after session switch or detail close', async () => {
 const { Panel, alertCalls } = await buildIssueTrackerSettingsPanelClass();
 const makeList = (workspace) => ({
  trackers: [{
   tracker: 'linear',
   displayName: 'Linear',
   accountId: 'acc-1',
   connected: true,
   workspace,
   account: workspace,
   credential: { label: 'API Key', helpUrl: null, fields: [] },
   fields: {},
   scopes: [{ key: 'ENG', name: 'Engineering' }]
  }],
  accounts: [],
  bindings: {},
  accountBindings: {}
 });
 const accessA = { authenticated: true, sessionId: 'sess-r3-2-a', subject: 'user-a', permissions: ['orchestration:read', 'settings:write'] };
 const accessB = { authenticated: true, sessionId: 'sess-r3-2-b', subject: 'user-b', permissions: ['orchestration:read', 'settings:write'] };
 let currentAccess = accessA;
 const connectCalls = [];
 const conn = {
  ready: true,
  get sessionAccess() { return currentAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  supportsIssueTrackerAccounts: () => true,
  canScope: () => true,
  refreshSessionAccess: async () => {},
  listIssueTrackers: async () => makeList(currentAccess === accessA ? 'Workspace A' : 'Workspace B'),
  connectIssueTracker: async (req) => {
   connectCalls.push({ sessionId: currentAccess.sessionId, req });
   return { ...makeList('Disconnected').trackers[0], connected: false, account: null };
  }
 };
 const entryA = { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false };
 const panel = makeIssueTrackerSettingsPanel(Panel, {
  environments: [entryA],
  projects: [],
  connectionFor: (id) => (id === 'loc-a' ? conn : undefined)
 });

 await panel.refreshAll();
 panel.openTrackerDetail('loc-a', panel.snapshotFor('loc-a').list.trackers[0], false);
 assert.equal(panel.isDetailMode(), true);

 // 1. Open disconnect dialog as Account A, switch session to Account B (even before onEnvironmentsChanged closes detail) -> 0 RPCs
 panel.confirmDisconnect();
 assert.equal(alertCalls.length, 1);
 const staleConfirmBeforeSync = alertCalls[0].secondaryButton.action;
 currentAccess = accessB;
 staleConfirmBeforeSync();
 await new Promise(setImmediate);
 assert.equal(connectCalls.length, 0, 'captured Account A disconnect callback must dispatch 0 RPCs after sessionAccess switches to Account B');

 // 2. Re-open as Account A, capture dialog, switch to Account B + onEnvironmentsChanged() (closing detail) -> 0 RPCs
 currentAccess = accessA;
 await panel.refreshAll();
 panel.openTrackerDetail('loc-a', panel.snapshotFor('loc-a').list.trackers[0], false);
 panel.confirmDisconnect();
 assert.equal(alertCalls.length, 2);
 const staleConfirmAfterEnvChange = alertCalls[1].secondaryButton.action;
 currentAccess = accessB;
 panel.onEnvironmentsChanged();
 await new Promise(setImmediate);
 assert.equal(panel.isDetailMode(), false, 'onEnvironmentsChanged must close Account A detail on session switch');
 staleConfirmAfterEnvChange();
 await new Promise(setImmediate);
 assert.equal(connectCalls.length, 0, 'captured Account A disconnect callback must dispatch 0 RPCs after onEnvironmentsChanged closes detail');

 // 3. Closing and reopening detail on same Account B invalidates earlier dialog via detailEpoch
 await panel.refreshAll();
 panel.openTrackerDetail('loc-a', panel.snapshotFor('loc-a').list.trackers[0], false);
 panel.confirmDisconnect();
 assert.equal(alertCalls.length, 3);
 const staleDetailEpochConfirm = alertCalls[2].secondaryButton.action;
 panel.closeDetail();
 panel.openTrackerDetail('loc-a', panel.snapshotFor('loc-a').list.trackers[0], false);
 staleDetailEpochConfirm();
 await new Promise(setImmediate);
 assert.equal(connectCalls.length, 0, 'stale detailEpoch dialog callback must dispatch 0 RPCs');

 // 4. Confirming current Account B dialog while session & detailEpoch still match DOES dispatch disconnect
 panel.confirmDisconnect();
 assert.equal(alertCalls.length, 4);
 alertCalls[3].secondaryButton.action();
 await new Promise(setImmediate);
 assert.equal(connectCalls.length, 1);
 assert.equal(connectCalls[0].sessionId, 'sess-r3-2-b');
 assert.equal(connectCalls[0].req.token, null);
});

test('Batch 7B Round 3 P1 #3: IssueTrackerSettingsPanel clears Account A snapshot & detail immediately during busy write and runs deferred Account B reload after write settles', async () => {
 const { Panel, issuesMod } = await buildIssueTrackerSettingsPanelClass();
 const makeList = (workspace) => ({
  trackers: [{
   tracker: 'linear',
   displayName: 'Linear',
   accountId: 'acc-1',
   connected: true,
   workspace,
   account: workspace,
   credential: { label: 'API Key', helpUrl: null, fields: [] },
   fields: {},
   scopes: [{ key: 'ENG', name: 'Engineering' }]
  }],
  accounts: [],
  bindings: {},
  accountBindings: {}
 });
 const accessA = { authenticated: true, sessionId: 'sess-r3-3-a', subject: 'user-a', permissions: ['orchestration:read', 'settings:write'] };
 const accessB = { authenticated: true, sessionId: 'sess-r3-3-b', subject: 'user-b', permissions: ['orchestration:read', 'settings:write'] };
 let currentAccess = accessA;
 let resolveConnectA;
 let resolveBListObserved;
 const bListObserved = new Promise((resolve) => { resolveBListObserved = resolve; });
 const listCallsBySession = [];
 const conn = {
  ready: true,
  get sessionAccess() { return currentAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  supportsIssueTrackerAccounts: () => true,
  canScope: () => true,
  refreshSessionAccess: async () => {},
  listIssueTrackers: async () => {
   const sid = currentAccess.sessionId;
   listCallsBySession.push(sid);
   const list = makeList(sid === 'sess-r3-3-a' ? 'Account A Workspace' : 'Account B Workspace');
   if (sid === 'sess-r3-3-b') {
    resolveBListObserved();
   }
   return list;
  },
  connectIssueTracker: () => new Promise((resolve) => {
   resolveConnectA = () => resolve({ ...makeList('Account A Workspace').trackers[0], connected: false, account: null });
  })
 };
 const entryA = { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false };
 const panel = makeIssueTrackerSettingsPanel(Panel, {
  environments: [entryA],
  projects: [],
  connectionFor: (id) => (id === 'loc-a' ? conn : undefined)
 });

 await panel.refreshAll();
 assert.deepEqual(listCallsBySession, ['sess-r3-3-a']);
 assert.equal(panel.snapshotFor('loc-a')?.list?.trackers[0]?.workspace, 'Account A Workspace');
 panel.openTrackerDetail('loc-a', panel.snapshotFor('loc-a').list.trackers[0], false);
 assert.equal(panel.isDetailMode(), true);

 // Start disconnect under Account A (write in-flight / busy)
 const pendingDisconnectA = panel.disconnectTracker(
  'loc-a',
  'linear',
  'acc-1',
  conn,
  conn.generationValue(),
  'env-a',
  accessA,
  issuesMod.issueSessionIdentityKey(accessA),
  panel.detailEpoch
 );
 await new Promise(setImmediate);
 assert.equal(typeof resolveConnectA, 'function');
 assert.equal(panel.isEnvWriteBusy('loc-a'), true);

 // Switch to Account B and trigger onEnvironmentsChanged() WHILE Account A's write is pending
 currentAccess = accessB;
 panel.onEnvironmentsChanged();

 // Immediately cleared — NOT suppressed by busy write
 assert.equal(panel.snapshotFor('loc-a')?.list, undefined, 'Account A snapshot list must clear immediately even while write is busy');
 assert.equal(panel.isDetailMode(), false, 'Account A detail form must close immediately even while write is busy');
 assert.equal(panel.selectedLocalId, '');
 assert.equal(panel.pendingReloadLocalIds.has('loc-a'), true, 'deferred reload must be queued while write is busy');
 assert.deepEqual(listCallsBySession, ['sess-r3-3-a'], 'deferred reload must wait until busy write settles');

 // Settle Account A's write -> deferred reload automatically fetches Account B's tracker list
 resolveConnectA();
 await pendingDisconnectA;
 await bListObserved;
 await new Promise(setImmediate);
 await new Promise(setImmediate);

 assert.deepEqual(listCallsBySession, ['sess-r3-3-a', 'sess-r3-3-b'], 'Account A post-write reload must be skipped and Account B deferred reload must run');
 assert.equal(panel.snapshotFor('loc-a')?.list?.trackers[0]?.workspace, 'Account B Workspace');
 assert.equal(panel.pendingReloadLocalIds.has('loc-a'), false);
 assert.equal(panel.isEnvWriteBusy('loc-a'), false);
});

test('Batch 7B Round 3 P1 #4: IssuesPanel wipes create draft, labels, and assignees on account switch to same env/project/tracker and refuses submit', async () => {
 const { Panel } = await buildIssuesPanelClass();
 let gen = 1;
 let currentAccess = {
  authenticated: true,
  sessionId: 'sess-r3-4-a',
  subject: 'alice',
  permissions: ['orchestration:read', 'source-control:write']
 };
 const createCalls = [];
 const client = {
  ready: true,
  get sessionAccess() { return currentAccess; },
  generationValue: () => gen,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   entries: [],
   nextCursors: {},
   trackers: [{ tracker: 'github', host: 'github.com', configured: true, capabilities: { create: true, templates: true } }],
   scopes: [{ projectId: 'proj-a', tracker: 'github', host: 'github.com', scope: 'org/repo' }],
   errors: []
  }),
  issueTemplates: async () => ({ templates: [], externalTemplates: [], blankIssuesEnabled: true }),
  issueCandidates: async () => ({
   labels: [{ name: 'security', color: 'ff0000', description: 'Security' }],
   assignees: [{ id: 'u1', login: 'alice', name: 'Alice', avatarUrl: null }],
   assigneeSearch: false,
   truncated: false
  }),
  createIssue: async (req) => {
   createCalls.push({ sessionId: currentAccess.sessionId, req });
   return { key: '401', displayKey: '#401', url: 'https://github.com/org/repo/issues/401' };
  }
 };
 const panel = makeIssuesPanel(Panel, {
  connection: client,
  activeLocalId: 'loc-a',
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Env A', enabled: true, deleting: false }],
  projects: [{ localId: 'loc-a', environmentId: 'env-a', id: 'proj-a', label: 'Proj A', workspaceRoot: '/a' }],
  connectionFor: (id) => (id === 'loc-a' ? client : undefined)
 });

 await panel.loadList(false);
 panel.openCreateSheet();
 await new Promise(setImmediate);
 await new Promise(setImmediate);

 // Account A fills title, body, labels, and assignees
 panel.createTitle = 'Account A confidential draft';
 panel.createBody = 'Internal stack trace for Alice';
 panel.toggleCreateLabel('security');
 panel.toggleCreateAssignee('alice');
 assert.equal(panel.canSubmitCreateIssue(), true);
 assert.deepEqual(panel.createSelectedLabels, ['security']);
 assert.deepEqual(panel.createSelectedAssignees, ['alice']);

 // 1. Reconnect as Account B to SAME env, project, and tracker -> syncViewState() immediately wipes Account A draft
 gen = 2;
 currentAccess = {
  authenticated: true,
  sessionId: 'sess-r3-4-b',
  subject: 'bob',
  permissions: ['orchestration:read', 'source-control:write']
 };
 panel.syncViewState();

 assert.equal(panel.createTitle, '', 'syncViewState must wipe Account A title on account switch');
 assert.equal(panel.createBody, '', 'syncViewState must wipe Account A body on account switch');
 assert.deepEqual(panel.createSelectedLabels, [], 'syncViewState must wipe Account A labels on account switch');
 assert.deepEqual(panel.createSelectedAssignees, [], 'syncViewState must wipe Account A assignees on account switch');
 assert.equal(panel.canSubmitCreateIssue(), false);
 await panel.submitCreateIssue();
 assert.equal(createCalls.length, 0, 'submitCreateIssue must refuse after account switch');

 // 2. After Account B reloads & explicitly re-selects its scope (since A's target was cleared on switch), switching to Account C on same env/project/tracker AND calling submitCreateIssue() directly (without prior syncViewState) also refuses and wipes
 await panel.loadList(false);
 assert.equal(panel.createScopeOptions.length, 1);
 panel.selectCreateScope(panel.createScopeOptions[0].key);
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 panel.createTitle = 'Account B draft';
 panel.createBody = 'Account B body';
 panel.toggleCreateLabel('security');
 panel.toggleCreateAssignee('alice');
 assert.equal(panel.canSubmitCreateIssue(), true);

 currentAccess = {
  authenticated: true,
  sessionId: 'sess-r3-4-c',
  subject: 'carol',
  permissions: ['orchestration:read', 'source-control:write']
 };
 assert.equal(panel.canSubmitCreateIssue(), false, 'canSubmitCreateIssue must fail immediately when live session mismatches createAuthor');
 await panel.submitCreateIssue();
 assert.equal(createCalls.length, 0, 'submitCreateIssue must refuse to submit Account B draft under Account C');
 assert.equal(panel.createTitle, '');
 assert.equal(panel.createBody, '');
 assert.deepEqual(panel.createSelectedLabels, []);
 assert.deepEqual(panel.createSelectedAssignees, []);
 assert.match(panel.createError, /身份已变更/);
});

test('Batch 7B Round 3 P1 #5: IssuesPanel createIssue completion drops cross-session navigation on same gen and avoids reopening detail or clobbering new sheet on same-session dismiss', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = { authenticated: true, sessionId: 'sess-r3-5-a', subject: 'alice', permissions: ['orchestration:read', 'source-control:write'] };
 const accessB = { authenticated: true, sessionId: 'sess-r3-5-b', subject: 'bob', permissions: ['orchestration:read', 'source-control:write'] };
 let currentAccess = accessA;
 let resolveCreate;
 const listReqs = [];
 const statuses = [];
 let detailNavCount = 0;

 const client = {
  ready: true,
  get sessionAccess() { return currentAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async (req) => {
   listReqs.push({ sessionId: currentAccess.sessionId, req });
   return {
    entries: [],
    nextCursors: {},
    trackers: [{ tracker: 'github', host: 'github.com', configured: true, capabilities: { create: true, templates: true } }],
    scopes: [{ projectId: 'proj-a', tracker: 'github', host: 'github.com', scope: 'org/repo' }],
    errors: []
   };
  },
  issueTemplates: async () => ({ templates: [], externalTemplates: [], blankIssuesEnabled: true }),
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false }),
  createIssue: () => new Promise((resolve) => { resolveCreate = resolve; })
 };
 const panel = makeIssuesPanel(Panel, {
  connection: client,
  activeLocalId: 'loc-a',
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Env A', enabled: true, deleting: false }],
  projects: [{ localId: 'loc-a', environmentId: 'env-a', id: 'proj-a', label: 'Proj A', workspaceRoot: '/a' }],
  connectionFor: (id) => (id === 'loc-a' ? client : undefined),
  onStatus: (msg) => { statuses.push(msg); },
  onDetailNavigate: () => { detailNavCount += 1; }
 });

 // 1. Submit as Account A, dismiss sheet AND switch session to Account B on SAME gen-1 -> resolve RPC must NOT populate selected/summary or navigate
 await panel.loadList(false);
 panel.openCreateSheet();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 panel.createTitle = 'Account A Secret Created Title';
 panel.createBody = 'Secret body';
 const pendingA = panel.submitCreateIssue();
 await new Promise(setImmediate);
 assert.equal(typeof resolveCreate, 'function');

 panel.closeCreateSheet();
 assert.equal(panel.creating, false);
 currentAccess = accessB;
 const navBeforeA = detailNavCount;
 const listCountBeforeA = listReqs.length;
 const statusCountBeforeA = statuses.length;

 resolveCreate({ key: '501', displayKey: '#501', url: 'https://github.com/org/repo/issues/501' });
 await pendingA;

 assert.equal(panel.selected, undefined, 'cross-session createIssue resolution must NOT populate selected');
 assert.equal(panel.selectedInitialSummary, undefined, 'cross-session createIssue resolution must NOT populate selectedInitialSummary');
 assert.equal(detailNavCount, navBeforeA, 'cross-session createIssue resolution must NOT navigate');
 assert.equal(listReqs.length, listCountBeforeA, 'cross-session createIssue resolution must NOT refresh under Account B');
 assert.equal(statuses.length, statusCountBeforeA, 'cross-session createIssue resolution must NOT emit Account A status to Account B');

 // 2. Same session dismiss (stays closed): refreshes authorized list WITHOUT reopening detail
 await panel.loadList(false);
 panel.openCreateSheet();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 panel.createTitle = 'Account B Dismissed Issue';
 resolveCreate = undefined;
 const pendingB1 = panel.submitCreateIssue();
 await new Promise(setImmediate);
 assert.equal(typeof resolveCreate, 'function');

 panel.closeCreateSheet();
 const navBeforeB1 = detailNavCount;
 const listCountBeforeB1 = listReqs.length;
 resolveCreate({ key: '502', displayKey: '#502', url: 'https://github.com/org/repo/issues/502' });
 await pendingB1;
 await new Promise(setImmediate);

 assert.equal(panel.selected, undefined, 'same-session dismissed createIssue must NOT reopen detail');
 assert.equal(panel.selectedInitialSummary, undefined);
 assert.equal(panel.creating, false);
 assert.equal(detailNavCount, navBeforeB1);
 assert.equal(listReqs.length, listCountBeforeB1 + 1, 'same-session dismissed createIssue must refresh authorized list');
 assert.equal(listReqs[listReqs.length - 1].req.refresh, true);
 assert.ok(statuses.some((m) => m.includes('#502')));

 // 3. Same session dismiss AND immediately reopen a fresh create sheet with new draft -> MUST NOT reopen detail or clobber new sheet
 panel.openCreateSheet();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 panel.createTitle = 'Account B First Sheet';
 resolveCreate = undefined;
 const pendingB2 = panel.submitCreateIssue();
 await new Promise(setImmediate);
 assert.equal(typeof resolveCreate, 'function');

 panel.closeCreateSheet();
 panel.openCreateSheet();
 await new Promise(setImmediate);
 panel.createTitle = 'Brand New Sheet Draft';
 panel.createBody = 'Keep this new sheet intact';
 const navBeforeB2 = detailNavCount;
 const listCountBeforeB2 = listReqs.length;

 resolveCreate({ key: '503', displayKey: '#503', url: 'https://github.com/org/repo/issues/503' });
 await pendingB2;
 await new Promise(setImmediate);

 assert.equal(panel.selected, undefined, 'prior sheet resolution must NOT open detail over newly opened sheet');
 assert.equal(panel.selectedInitialSummary, undefined);
 assert.equal(detailNavCount, navBeforeB2);
 assert.equal(panel.creating, true, 'newly opened sheet must stay open');
 assert.equal(panel.createTitle, 'Brand New Sheet Draft', 'newly opened sheet title must not be clobbered');
 assert.equal(panel.createBody, 'Keep this new sheet intact', 'newly opened sheet body must not be clobbered');
 assert.equal(listReqs.length, listCountBeforeB2 + 1, 'authorized list must still refresh');
});

test('Batch 7B Round 3 P1 #6: IssueDetailPanel purges Account A picker candidates on session switch and drops late in-flight Account A issueCandidates', async () => {
 const { Panel } = await buildIssueDetailPanelClass();
 const accessA = { authenticated: true, sessionId: 'sess-r3-6-a', subject: 'alice', permissions: ['orchestration:read', 'source-control:write'] };
 const accessB = { authenticated: true, sessionId: 'sess-r3-6-b', subject: 'bob', permissions: ['orchestration:read', 'source-control:write'] };
 let currentAccess = accessA;
 let resolveLateCandA;
 let holdNextCandA = false;
 let failCandB = false;

 const makeDetail = () => ({
  tracker: 'github', host: 'github.com', scope: 'org/repo', key: '42', displayKey: '#42',
  title: 'Shared Issue #42', url: 'https://github.com/org/repo/issues/42', author: null,
  state: { category: 'open', name: 'Open' }, createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:01:00Z', closedAt: null, assignees: [], labels: [],
  commentCount: 0, projectId: 'proj-1', projectTitle: 'Proj 1', body: 'Body',
  comments: [], commentsCursor: null, events: [], linkedPullRequests: [],
  writable: true, states: [{ category: 'open', name: 'Open' }],
  capabilities: { comment: true, edit: true, labels: true, assignees: true, reactions: false },
  viewerPermissions: { comment: true, edit: true, labels: true, assignees: true, setState: true },
  commentAudiences: false
 });
 const conn = {
  ready: true,
  workflowsEnabled: false,
  get sessionAccess() { return currentAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  supportsIssueLinkedThreads: () => false,
  supportsLinkedThreadRefreshes: () => false,
  canScope: () => true,
  issueDetail: async () => makeDetail(),
  issueCandidates: (_scopeRef, _query) => {
   if (currentAccess === accessB && failCandB) {
    return Promise.reject(new Error('Candidates endpoint unavailable for Account B'));
   }
   if (currentAccess === accessA && holdNextCandA) {
    holdNextCandA = false;
    return new Promise((resolve) => { resolveLateCandA = resolve; });
   }
   return Promise.resolve({
    labels: [{ name: 'acct-a-private-label', color: 'ff0000', description: 'Private A' }],
    assignees: [{ id: 'u-priv-a', login: 'priv-alice', name: 'Private Alice', avatarUrl: null }],
    assigneeSearch: true,
    truncated: false
   });
  }
 };
 const panel = makeIssueDetailPanel(Panel, conn);

 // 1. Account A loads detail & assignees/labels, then closes picker (leaving loaded* & knownAssigneeCandidates populated)
 await panel.loadDetail(false);
 panel.openAssigneePicker();
 await new Promise(setImmediate);
 assert.deepEqual(panel.assigneeCandidateRows.map((r) => r.login), ['priv-alice']);
 assert.equal(panel.loadedAssigneeCandidates.length, 1);
 assert.equal(panel.loadedLabelCandidates.length, 1);
 assert.equal(panel.knownAssigneeCandidates.has('priv-alice'), true);
 panel.closePicker();

 // Also start an in-flight Account A issueCandidates() before switching to Account B
 holdNextCandA = true;
 const lateCandPromiseA = panel.loadCandidates('priv');
 await new Promise(setImmediate);
 assert.equal(typeof resolveLateCandA, 'function');

 // 2. Switch to Account B on SAME issue, reload detail, reopen picker, and let Account B's issueCandidates() FAIL
 currentAccess = accessB;
 failCandB = true;
 panel.syncViewState();
 assert.deepEqual(panel.loadedAssigneeCandidates, [], 'syncViewState must clear loadedAssigneeCandidates on session switch');
 assert.deepEqual(panel.loadedLabelCandidates, [], 'syncViewState must clear loadedLabelCandidates on session switch');
 assert.equal(panel.knownAssigneeCandidates.size, 0, 'syncViewState must clear knownAssigneeCandidates on session switch');

 await panel.loadDetail(false);
 panel.openAssigneePicker();
 await new Promise(setImmediate);
 await new Promise(setImmediate);

 assert.ok(panel.pickerError.length > 0, 'Account B candidate failure should surface pickerError');
 assert.deepEqual(panel.assigneeCandidateRows, [], 'Account A private assignees must NEVER appear in Account B assigneeCandidateRows');
 assert.deepEqual(panel.loadedAssigneeCandidates, [], 'Account A private assignees must NEVER remain in loadedAssigneeCandidates');
 assert.equal(panel.knownAssigneeCandidates.size, 0, 'Account A private assignees must NEVER remain in knownAssigneeCandidates');

 panel.openLabelPicker();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.deepEqual(panel.labelCandidateRows, [], 'Account A private labels must NEVER appear in Account B labelCandidateRows');

 // 3. Late in-flight Account A issueCandidates() resolves now -> MUST be dropped
 resolveLateCandA({
  labels: [{ name: 'late-priv-label', color: 'ff0000', description: 'Late A' }],
  assignees: [{ id: 'u-late-a', login: 'late-priv-alice', name: 'Late Private Alice', avatarUrl: null }],
  assigneeSearch: false,
  truncated: false
 });
 await lateCandPromiseA;
 await new Promise(setImmediate);

 assert.deepEqual(panel.loadedAssigneeCandidates, [], 'late Account A issueCandidates must be dropped');
 assert.deepEqual(panel.loadedLabelCandidates, [], 'late Account A issueCandidates must be dropped');
 assert.equal(panel.knownAssigneeCandidates.size, 0);
 assert.deepEqual(panel.assigneeCandidateRows, []);
 assert.deepEqual(panel.labelCandidateRows, []);
});

test('Batch 7B Round 3 P2 #1: IssueDetailPanel fresh loadDetail(false) with commentsCursor null drops deleted older comments and invalidates in-flight loadOlderComments', async () => {
 const { Panel } = await buildIssueDetailPanelClass();
 const mkComment = (id, minute) => ({
  id,
  body: 'Comment ' + id,
  createdAt: `2026-11-28T00:0${minute}:00Z`,
  url: null,
  author: { login: 'alice', name: 'Alice', avatarUrl: null }
 });
 const c1 = mkComment('c1', 1);
 const c2 = mkComment('c2', 2);
 const c3 = mkComment('c3', 3);
 const c4 = mkComment('c4', 4);

 let detailComments = [c3, c4];
 let detailCursor = 'cur-before-3';
 let resolvePendingOlder;
 let holdCursor = '';
 const pages = new Map([
  ['cur-before-3', { comments: [c1, c2], nextCursor: null }],
  ['cur-before-3-step', { comments: [c2], nextCursor: 'cur-before-2' }]
 ]);

 const conn = {
  ready: true,
  workflowsEnabled: false,
  sessionAccess: { authenticated: true, sessionId: 'sess-r3-p2-1', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  supportsIssueLinkedThreads: () => false,
  supportsLinkedThreadRefreshes: () => false,
  canScope: () => true,
  issueDetail: async () => ({
   tracker: 'github', host: 'github.com', scope: 'org/repo', key: '42', displayKey: '#42',
   title: 'Deleted Older Comments Test', url: 'https://github.com/org/repo/issues/42', author: null,
   state: { category: 'open', name: 'Open' }, createdAt: '2026-11-28T00:00:00Z',
   updatedAt: '2026-11-28T00:05:00Z', closedAt: null, assignees: [], labels: [],
   commentCount: detailComments.length, projectId: 'proj-1', projectTitle: 'Proj 1', body: 'Body',
   comments: detailComments, commentsCursor: detailCursor, events: [], linkedPullRequests: [],
   writable: false, states: [],
   capabilities: { comment: false, edit: false, labels: false, assignees: false, reactions: false },
   viewerPermissions: { comment: false, edit: false, labels: false, assignees: false, setState: false },
   commentAudiences: false
  }),
  issueComments: (_ref, cursor) => {
   if (cursor === holdCursor) {
    return new Promise((resolve) => { resolvePendingOlder = resolve; });
   }
   return Promise.resolve(pages.get(cursor));
  }
 };
 const panel = makeIssueDetailPanel(Panel, conn);

 // 1. Page older comments c1, c2 -> then server deletes c1, c2, c3 and returns [c4] with commentsCursor: null
 await panel.loadDetail(false);
 await panel.loadOlderComments();
 assert.deepEqual(panel.comments.map((c) => c.id), ['c1', 'c2', 'c3', 'c4']);
 assert.deepEqual(panel.loadedOlderComments.map((c) => c.id), ['c1', 'c2']);

 detailComments = [c4];
 detailCursor = null;
 await panel.loadDetail(false);
 assert.deepEqual(panel.comments.map((c) => c.id), ['c4'], 'commentsCursor: null must never resurrect deleted c1, c2');
 assert.deepEqual(
  panel.timelineItems.filter((i) => i.kind === 'comment').map((i) => i.comment.id),
  ['c4'],
  'timelineItems must contain ONLY c4'
 );
 assert.deepEqual(panel.loadedOlderComments, [], 'loadedOlderComments must be cleared when commentsCursor is null');
 assert.equal(panel.commentsCursor, null);

 // 2. Pending loadOlderComments() request in flight when loadDetail(false) returns [c4] + commentsCursor: null is invalidated
 detailComments = [c3, c4];
 detailCursor = 'cur-before-3-step';
 await panel.loadDetail(true);
 await panel.loadOlderComments();
 assert.deepEqual(panel.comments.map((c) => c.id), ['c2', 'c3', 'c4']);
 assert.equal(panel.commentsCursor, 'cur-before-2');

 holdCursor = 'cur-before-2';
 const pendingOlder = panel.loadOlderComments();
 await new Promise(setImmediate);
 assert.equal(typeof resolvePendingOlder, 'function');
 assert.equal(panel.olderCommentsLoading, true);

 detailComments = [c4];
 detailCursor = null;
 await panel.loadDetail(false);
 assert.deepEqual(panel.comments.map((c) => c.id), ['c4']);
 assert.deepEqual(panel.loadedOlderComments, []);
 assert.equal(panel.commentsCursor, null);
 assert.equal(panel.olderCommentsLoading, false);

 // Late pending loadOlderComments resolves with [c1] -> MUST be dropped
 resolvePendingOlder({ comments: [c1], nextCursor: null });
 await pendingOlder;
 assert.deepEqual(panel.comments.map((c) => c.id), ['c4'], 'invalidated pending loadOlderComments must not resurrect c1');
 assert.deepEqual(panel.loadedOlderComments, []);
 assert.deepEqual(panel.timelineItems.filter((i) => i.kind === 'comment').map((i) => i.comment.id), ['c4']);
});

test('Batch 7B Round 3 P2 #2: IssueDetailPanel ignores older Account A EnvironmentAuthorizationError after Account B loads cleanly, while same-session error still locks', async () => {
 const { Panel, wireMod } = await buildIssueDetailPanelClass();
 const accessA = { authenticated: true, sessionId: 'sess-r3-p2-2-a', subject: 'alice', permissions: ['orchestration:read'] };
 const accessB = { authenticated: true, sessionId: 'sess-r3-p2-2-b', subject: 'bob', permissions: ['orchestration:read'] };
 let currentAccess = accessA;
 let rejectA;
 let rejectB = false;
 let refreshAccessCalls = 0;
 const accessEvents = [];

 const detailB = {
  tracker: 'github', host: 'github.com', scope: 'org/repo', key: '42', displayKey: '#42',
  title: 'Account B Clean Detail', url: 'https://github.com/org/repo/issues/42', author: null,
  state: { category: 'open', name: 'Open' }, createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:01:00Z', closedAt: null, assignees: [], labels: [],
  commentCount: 0, projectId: 'proj-1', projectTitle: 'Proj 1', body: 'Account B body',
  comments: [], commentsCursor: null, events: [], linkedPullRequests: [],
  writable: false, states: [],
  capabilities: { comment: false, edit: false, labels: false, assignees: false, reactions: false },
  viewerPermissions: { comment: false, edit: false, labels: false, assignees: false, setState: false },
  commentAudiences: false
 };
 const conn = {
  ready: true,
  workflowsEnabled: false,
  get sessionAccess() { return currentAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  supportsIssueLinkedThreads: () => false,
  supportsLinkedThreadRefreshes: () => false,
  canScope: () => true,
  refreshSessionAccess: async () => { refreshAccessCalls += 1; },
  issueDetail: () => {
   if (currentAccess === accessA) {
    return new Promise((_res, rej) => { rejectA = rej; });
   }
   if (rejectB) {
    return Promise.reject(new wireMod.RpcFailure('Forbidden', true, 'EnvironmentAuthorizationError', 'forbidden'));
   }
   return Promise.resolve(detailB);
  }
 };
 const panel = makeIssueDetailPanel(Panel, conn, {
  onAccessDeniedOrDisabled: (localId, sourceClient, clientGen, err) => {
   accessEvents.push({ localId, sourceClient, clientGen, err });
  }
 });

 // 1. Start Account A load (in-flight), switch to Account B on SAME conn & gen-1, load Account B cleanly
 const pendingA = panel.loadDetail(false);
 await new Promise(setImmediate);
 assert.equal(typeof rejectA, 'function');

 currentAccess = accessB;
 await panel.loadDetail(false);
 assert.equal(panel.accessRevoked, false);
 assert.equal(panel.detail?.title, 'Account B Clean Detail');

 // 2. Reject older Account A request with EnvironmentAuthorizationError -> Account B detail stays intact
 rejectA(new wireMod.RpcFailure('Forbidden', true, 'EnvironmentAuthorizationError', 'forbidden'));
 await pendingA;
 assert.equal(panel.accessRevoked, false, 'stale Account A EnvironmentAuthorizationError must NOT revoke Account B');
 assert.equal(panel.detail?.title, 'Account B Clean Detail', 'Account B detail must stay intact');
 assert.equal(accessEvents.length, 0, 'stale Account A error must NOT invoke onAccessDeniedOrDisabled');
 assert.equal(refreshAccessCalls, 0, 'stale Account A error must NOT refresh Account B session access');

 // 3. Same-session Account B EnvironmentAuthorizationError STILL locks, clears detail, and notifies parent
 rejectB = true;
 await panel.loadDetail(true);
 assert.equal(panel.accessRevoked, true, 'same-session EnvironmentAuthorizationError must lock panel');
 assert.equal(panel.detail, undefined, 'same-session EnvironmentAuthorizationError must clear detail');
 assert.equal(accessEvents.length, 1);
 assert.equal(refreshAccessCalls, 1);
});

test('Batch 7B Round 3 P2 #3: Index startIssueAgentTask aborts before registry.select when cross-env scopedProjects and targetConn.shell.projects are both empty', async () => {
 const projectsMod = await import(projectsUrl);
 const issuesSource = (await readFile(new URL('../entry/src/main/ets/protocol/Issues.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
 const issuesMod = await import(data(compile(issuesSource)));
 const bindEnvMethod = source.slice(
  source.indexOf('  private bindEnvironment(): void'),
  source.indexOf('  private workspace(): WorkspaceActions')
 );
 const beginDraftMethod = source.slice(
  source.indexOf('  private async beginDraft('),
  source.indexOf('  private refreshAttachments(): void')
 );
 const startIssueMethod = source.slice(
  source.indexOf('  private async startIssueAgentTask('),
  source.indexOf('  private optionalRegistry()')
 );
 const compiled = ts.transpileModule(
  'let client = initialClient;\n' +
  'const bindClient = (next) => { if (next) client = next; };\n' +
  'return class { ' +
  bindEnvMethod + '\n' +
  beginDraftMethod + '\n' +
  startIssueMethod + ' }',
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
 ).outputText;

 const makeClient = (id, envId, label, shellProjects) => ({
  id,
  ready: true,
  environmentLabel: label,
  draftScope: '',
  attachments: [],
  attachment: undefined,
  worktreeSetup: undefined,
  connectionPending: false,
  reconnectPending: false,
  scratchWorkspaceRoot: '',
  shell: { liveSynced: true, hasSnapshot: true, threads: [], projects: shellProjects },
  generationValue: () => 1,
  currentEnvironmentId: () => envId,
  canScope: () => true,
  supports: () => false,
  clearWorktreeSetup() { this.worktreeSetup = undefined; },
  bindDraftAttachments() {}
 });
 const clientA = makeClient('loc-a', 'env-a', 'Mac A', [{ id: 'proj-a', label: 'Proj A', workspaceRoot: '/a' }]);
 const clientB = makeClient('loc-b', 'env-b', 'Mac B', []);

 const Page = new Function(
  'initialClient', 'util', 'draftSettings', 'emptyWorkMap', 'emptyLiveThinkingRow',
  'emptyFloatingCapsule', 'attachPendingSubagentRequests', 'buildProjectGroups',
  'workspacePrefs', 'scopedProjectView', 'scopedThreadView', 'samePath', 'AttachmentPicker',
  'issueSessionIdentityKey', 'issueSessionPrincipalKey',
  compiled
 )(
  clientA,
  { generateRandomUUID: () => 'draft-r3-p2-3' },
  (existing) => existing.settings || { modelSelection: { instanceId: 'i1', model: 'm1' }, runtimeMode: 'auto', interactionMode: 'default' },
  emptyWorkMap,
  emptyLiveThinkingRow,
  () => ({}),
  attachPendingSubagentRequests,
  projectsMod.buildProjectGroups,
  { projectGroupingMode: 'flat' },
  projectsMod.scopedProjectView,
  projectsMod.scopedThreadView,
  projectsMod.samePath,
  class {
   constructor(owner) { this.owner = owner; }
   belongsTo(c) { return this.owner === c; }
   clear() {}
   canRetry() { return false; }
  },
  issuesMod.issueSessionIdentityKey,
  issuesMod.issueSessionPrincipalKey
 );

 let page;
 const selectCalls = [];
 const registry = {
  directory: {
   selectedLocalId: 'loc-a',
   entries: [
    { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', base: 'https://a.test', enabled: true, deleting: false },
    { localId: 'loc-b', environmentId: 'env-b', label: 'Mac B', base: 'https://b.test', enabled: true, deleting: false }
   ]
  },
  clients: new Map([['loc-a', clientA], ['loc-b', clientB]]),
  entryVisible: () => true,
  select: async (id) => {
   selectCalls.push(id);
   registry.directory.selectedLocalId = id;
   page.bindEnvironment();
  }
 };

 page = Object.assign(new Page(), {
  alive: true,
  busy: false,
  unknown: false,
  page: 'home-issues',
  homeTabDetailOpen: true,
  selectedLocalId: 'loc-a',
  projectId: 'proj-a',
  threadId: 'existing-t1',
  draftMode: false,
  activeDraftId: '',
  prompt: 'existing thread prompt',
  draftContext: [],
  draftRecords: [],
  draftWorkspace: { worktreePath: '' },
  attachments: [],
  models: [{ instanceId: 'inst-1', model: 'model-1' }],
  status: '',
  panelOpen: false,
  panel: '',
  issueNavEpoch: 0,
  workflowNavEpoch: 0,
  preservePageDuringEnvSelectDepth: 0,
  environmentEntries: registry.directory.entries,
  scopedProjects: [
   { localId: 'loc-a', environmentId: 'env-a', id: 'proj-a', label: 'Proj A', workspaceRoot: '/a' }
  ],
  scopedThreads: [],
  projects: clientA.shell.projects,
  pickers: new Map(),
  picker: { clear() {}, canRetry: () => false },
  textDrafts: new Map(),
  contextDrafts: new Map(),
  source: { update() {} },
  savingShare: false,
  registry: () => registry,
  draftKey: () => page.selectedLocalId + '\nT:' + page.threadId,
  newDraftDefaults: async () => ({ modelSelection: { instanceId: 'inst-1', model: 'model-1' }, runtimeMode: 'auto', workspace: { worktreePath: '' } }),
  resolveDraftModelChoice: (choice, fallback) => choice || fallback || { instanceId: 'inst-1', model: 'model-1' },
  stopBrowserPreviewWatch: () => {},
  rememberProject: () => {},
  draftRecord: () => ({ draftId: page.activeDraftId, localId: page.selectedLocalId, projectId: page.projectId, text: page.prompt }),
  persistDraft: async () => {},
  loadBranches: async () => {},
  loadDraftRepositories: async () => {},
  openProjectPicker: () => { page.page = 'choose-project'; },
  clearInlineMention: () => {},
  syncProjectFilter: () => {},
  ensureBrowserPreviewWatch: () => {},
  refreshFloatingCapsule: () => {},
  resolveActiveModel: () => {},
  currentWorkspace: () => undefined,
  incomingPairing: () => {}
 });

 await page.startIssueAgentTask('loc-b', 'missing-proj', 'Fix');
 assert.deepEqual(selectCalls, [], 'empty scopedProjects & shell.projects for Env B must abort BEFORE registry.select');
 assert.equal(page.selectedLocalId, 'loc-a', 'Env A must remain selected');
 assert.equal(registry.directory.selectedLocalId, 'loc-a');
 assert.equal(page.page, 'home-issues');
 assert.equal(page.draftMode, false);
 assert.equal(page.prompt, 'existing thread prompt');
 assert.equal(page.status, '目标环境项目列表尚未就绪或未找到该项目，无法发起任务');
});

test('Batch 7B Round 3 P2 #4: IssuesPanel handleDetailBack popping nested Issue B to Issue A fires onDetailNavigate and cancels pending Index.startIssueAgentTask', async () => {
 const projectsMod = await import(projectsUrl);
 const { Panel: ListPanel, issuesMod } = await buildIssuesPanelClass();
 const bindEnvMethod = source.slice(
  source.indexOf('  private bindEnvironment(): void'),
  source.indexOf('  private workspace(): WorkspaceActions')
 );
 const beginDraftMethod = source.slice(
  source.indexOf('  private async beginDraft('),
  source.indexOf('  private refreshAttachments(): void')
 );
 const startIssueMethod = source.slice(
  source.indexOf('  private async startIssueAgentTask('),
  source.indexOf('  private optionalRegistry()')
 );
 const compiledPage = ts.transpileModule(
  'let client = initialClient;\n' +
  'const bindClient = (next) => { if (next) client = next; };\n' +
  'return class { ' +
  bindEnvMethod + '\n' +
  beginDraftMethod + '\n' +
  startIssueMethod + ' }',
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
 ).outputText;

 const homeIssuesSite = source.slice(source.indexOf('if (this.keepHomeIssuesMounted()) {'), source.indexOf('if (this.keepProjectIssuesMounted()) {'));
 const navMatch = homeIssuesSite.match(/onDetailNavigate:\s*(\(\)\s*=>\s*\{[\s\S]*?\n\s*\}),/);
 const detailChangeMatch = homeIssuesSite.match(/onDetailChange:\s*(\(open:\s*boolean\)\s*=>\s*\{[\s\S]*?\n\s*\}),/);
 assert.ok(navMatch && detailChangeMatch);
 const homeOnDetailNavigate = new Function(
  ts.transpileModule('return function() { (' + navMatch[1] + ')(); };', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
 )();
 const homeOnDetailChange = new Function(
  ts.transpileModule('return function(open) { (' + detailChangeMatch[1] + ')(open); };', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
 )();

 const clientA = {
  id: 'loc-a',
  ready: true,
  environmentLabel: 'Mac A',
  sessionAccess: { authenticated: true, sessionId: 'sess-r3-p2-4', permissions: ['orchestration:read', 'orchestration:operate'] },
  draftScope: '',
  attachments: [],
  attachment: undefined,
  worktreeSetup: undefined,
  connectionPending: false,
  reconnectPending: false,
  scratchWorkspaceRoot: '',
  shell: { liveSynced: true, hasSnapshot: true, threads: [], projects: [{ id: 'proj-a', label: 'Proj A', workspaceRoot: '/a' }] },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  supports: () => false,
  clearWorktreeSetup() { this.worktreeSetup = undefined; },
  bindDraftAttachments() {},
  listIssues: async () => ({
   entries: [{
    tracker: 'github', host: 'github.com', scope: 'org/repo', key: '10', displayKey: '#10',
    title: 'Issue A', url: 'https://github.com/org/repo/issues/10', author: null,
    state: { category: 'open', name: 'Open' }, createdAt: '2026-11-28T00:00:00Z',
    updatedAt: '2026-11-28T00:01:00Z', closedAt: null, assignees: [], labels: [],
    commentCount: 0, projectId: 'proj-a', projectTitle: 'Proj A'
   }],
   nextCursors: {}, trackers: [], scopes: [], errors: []
  })
 };

 const Page = new Function(
  'initialClient', 'util', 'draftSettings', 'emptyWorkMap', 'emptyLiveThinkingRow',
  'emptyFloatingCapsule', 'attachPendingSubagentRequests', 'buildProjectGroups',
  'workspacePrefs', 'scopedProjectView', 'scopedThreadView', 'samePath', 'AttachmentPicker',
  'issueSessionIdentityKey', 'issueSessionPrincipalKey',
  compiledPage
 )(
  clientA,
  { generateRandomUUID: () => 'draft-r3-p2-4' },
  (existing) => existing.settings || { modelSelection: { instanceId: 'i1', model: 'm1' }, runtimeMode: 'auto', interactionMode: 'default' },
  emptyWorkMap,
  emptyLiveThinkingRow,
  () => ({}),
  attachPendingSubagentRequests,
  projectsMod.buildProjectGroups,
  { projectGroupingMode: 'flat' },
  projectsMod.scopedProjectView,
  projectsMod.scopedThreadView,
  projectsMod.samePath,
  class {
   constructor(owner) { this.owner = owner; }
   belongsTo(c) { return this.owner === c; }
   clear() {}
   canRetry() { return false; }
  },
  issuesMod.issueSessionIdentityKey,
  issuesMod.issueSessionPrincipalKey
 );

 let resolveDefaults;
 const registry = {
  directory: {
   selectedLocalId: 'loc-a',
   entries: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', base: 'https://a.test', enabled: true, deleting: false }]
  },
  clients: new Map([['loc-a', clientA]]),
  entryVisible: () => true,
  select: async () => {}
 };
 const page = Object.assign(new Page(), {
  alive: true,
  busy: false,
  unknown: false,
  page: 'home-issues',
  homeTabDetailOpen: false,
  selectedLocalId: 'loc-a',
  projectId: 'proj-a',
  threadId: 'existing-t1',
  draftMode: false,
  activeDraftId: '',
  prompt: 'existing thread prompt',
  draftContext: [],
  draftRecords: [],
  draftWorkspace: { worktreePath: '' },
  attachments: [],
  models: [{ instanceId: 'inst-1', model: 'model-1' }],
  status: '',
  panelOpen: false,
  panel: '',
  issueNavEpoch: 0,
  workflowNavEpoch: 0,
  preservePageDuringEnvSelectDepth: 0,
  environmentEntries: registry.directory.entries,
  scopedProjects: [{ localId: 'loc-a', environmentId: 'env-a', id: 'proj-a', label: 'Proj A', workspaceRoot: '/a' }],
  scopedThreads: [],
  projects: clientA.shell.projects,
  pickers: new Map(),
  picker: { clear() {}, canRetry: () => false },
  textDrafts: new Map(),
  contextDrafts: new Map(),
  source: { update() {} },
  savingShare: false,
  registry: () => registry,
  draftKey: () => page.selectedLocalId + '\nT:' + page.threadId,
  newDraftDefaults: () => new Promise((resolve) => { resolveDefaults = resolve; }),
  resolveDraftModelChoice: (choice, fallback) => choice || fallback || { instanceId: 'inst-1', model: 'model-1' },
  stopBrowserPreviewWatch: () => {},
  rememberProject: () => {},
  draftRecord: () => ({ draftId: page.activeDraftId, localId: page.selectedLocalId, projectId: page.projectId, text: page.prompt }),
  persistDraft: async () => {},
  loadBranches: async () => {},
  loadDraftRepositories: async () => {},
  openProjectPicker: () => { page.page = 'choose-project'; },
  clearInlineMention: () => {},
  syncProjectFilter: () => {},
  ensureBrowserPreviewWatch: () => {},
  refreshFloatingCapsule: () => {},
  resolveActiveModel: () => {},
  currentWorkspace: () => undefined,
  incomingPairing: () => {}
 });

 const issuesPanel = makeIssuesPanel(ListPanel, {
  connection: clientA,
  activeLocalId: 'loc-a',
  environments: registry.directory.entries,
  projects: page.scopedProjects,
  connectionFor: (id) => (id === 'loc-a' ? clientA : undefined),
  onDetailChange: (open) => homeOnDetailChange.call(page, open),
  onDetailNavigate: () => homeOnDetailNavigate.call(page)
 });

 await issuesPanel.loadList(false);
 issuesPanel.openIssueEntry(issuesPanel.filteredEntries[0]);
 assert.equal(issuesPanel.selected?.key, '10');
 assert.equal(page.homeTabDetailOpen, true);

 // Open nested Issue B from Issue A
 issuesPanel.openReferencedIssue('loc-a', 'env-a', 'proj-a', 'github', 'org/repo', '20', 'github.com', 'https://github.com/org/repo/issues/20');
 assert.equal(issuesPanel.selected?.key, '20');
 assert.equal(issuesPanel.detailStack.length, 1);
 assert.equal(page.homeTabDetailOpen, true);

 // Start startIssueAgentTask on nested Issue B while newDraftDefaults is pending
 const pendingTask = page.startIssueAgentTask('loc-a', 'proj-a', 'Fix nested Issue B', 'env-a');
 await new Promise(setImmediate);
 assert.equal(typeof resolveDefaults, 'function');
 const epochBeforeBack = page.issueNavEpoch;

 // Tap Back on nested Issue B -> handleDetailBack pops to Issue A and fires onDetailNavigate -> bumps issueNavEpoch
 issuesPanel.handleDetailBack();
 assert.equal(issuesPanel.selected?.key, '10', 'handleDetailBack must pop nested Issue B back to Issue A');
 assert.equal(page.homeTabDetailOpen, true, 'detail view stays open on Issue A');
 assert.equal(page.issueNavEpoch, epochBeforeBack + 1, 'onDetailNavigate must bump issueNavEpoch on nested detail pop');

 // Resolve pending newDraftDefaults -> task is cancelled and does NOT commit draft or navigate to chat
 resolveDefaults({ modelSelection: { instanceId: 'inst-1', model: 'model-1' }, runtimeMode: 'auto', workspace: { worktreePath: '' } });
 await pendingTask;
 assert.equal(page.page, 'home-issues', 'cancelled startIssueAgentTask must NOT navigate to chat');
 assert.equal(page.draftMode, false, 'cancelled startIssueAgentTask must NOT commit draft');
 assert.equal(page.prompt, 'existing thread prompt', 'cancelled startIssueAgentTask must preserve existing prompt');
 assert.equal(page.draftRecords.length, 0);
});

test('Batch 7B Round 3 P2 #5: IssuesPanel opening filter sheet during in-flight initial loadList and cancelling preserves initial entries', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const listReqs = [];
 let resolveInitialList;
 const initialEntries = [
  {
   tracker: 'github', host: 'github.com', scope: 'org/repo', key: '10', displayKey: '#10',
   title: 'Initial Open Issue 10', url: 'https://github.com/org/repo/issues/10', author: null,
   state: { category: 'open', name: 'Open' }, createdAt: '2026-11-28T00:00:00Z',
   updatedAt: '2026-11-28T00:02:00Z', closedAt: null, assignees: [], labels: [],
   commentCount: 0, projectId: 'proj-a', projectTitle: 'Proj A'
  },
  {
   tracker: 'github', host: 'github.com', scope: 'org/repo', key: '11', displayKey: '#11',
   title: 'Initial Open Issue 11', url: 'https://github.com/org/repo/issues/11', author: null,
   state: { category: 'open', name: 'Open' }, createdAt: '2026-11-28T00:00:00Z',
   updatedAt: '2026-11-28T00:01:00Z', closedAt: null, assignees: [], labels: [],
   commentCount: 0, projectId: 'proj-a', projectTitle: 'Proj A'
  }
 ];
 const clientA = {
  ready: true,
  sessionAccess: { authenticated: true, sessionId: 'sess-r3-p2-5', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: (req) => {
   listReqs.push(req);
   if (listReqs.length === 1) {
    return new Promise((resolve) => { resolveInitialList = resolve; });
   }
   return Promise.resolve({ entries: initialEntries, nextCursors: {}, trackers: [], scopes: [], errors: [] });
  },
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const panel = makeIssuesPanel(Panel, {
  connection: clientA,
  activeLocalId: 'loc-a',
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Env A', enabled: true, deleting: false }],
  connectionFor: (id) => (id === 'loc-a' ? clientA : undefined)
 });

 // Start initial loadList() while listIssues is in-flight
 const pendingInitial = panel.loadList(false);
 await new Promise(setImmediate);
 assert.equal(typeof resolveInitialList, 'function');
 assert.equal(listReqs.length, 1);
 assert.equal(listReqs[0].state, 'open');
 assert.equal(panel.loading, true);

 // Open filter sheet and mutate draft stateFilter = 'closed' while initial load is in-flight
 panel.openFilterSheet();
 assert.equal(panel.filterSheetOpen, true);
 panel.stateFilter = 'closed';
 panel.toggleFilterLabel('bug');

 // Let initial loadList resolve while filter sheet is open with draft edits
 resolveInitialList({ entries: initialEntries, nextCursors: {}, trackers: [], scopes: [], errors: [] });
 await pendingInitial;

 assert.equal(panel.discardedListDuringFilterSheet, false, 'initial response matching applied backup filters must NOT be discarded');
 assert.deepEqual(panel.filteredEntries.map((e) => e.key), ['10', '11'], 'initial entries must be committed immediately');

 // Cancel filter sheet -> stateFilter restores to 'open' and list stays populated (not stuck empty)
 panel.cancelFilterSheet();
 assert.equal(panel.filterSheetOpen, false);
 assert.equal(panel.stateFilter, 'open');
 assert.deepEqual(panel.labelFilters, []);
 assert.deepEqual(panel.filteredEntries.map((e) => e.key), ['10', '11'], 'list must remain populated after cancelFilterSheet');
 assert.equal(listReqs.length, 1, 'no redundant listIssues RPC needed when initial response was preserved');
});

test('Batch 7B Round 3 P2 #6: IssuesPanel scopes activeFilterScopes and loadFilterCandidates strictly to selected project', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const candidateCalls = [];
 const clientA = {
  ready: true,
  sessionAccess: { authenticated: true, sessionId: 'sess-r3-p2-6', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   entries: [],
   nextCursors: {},
   trackers: [{ tracker: 'github', host: 'github.com', configured: true, capabilities: { create: true, templates: true } }],
   scopes: [
    { projectId: 'proj-rw', tracker: 'github', host: 'github.com', scope: 'org/rw-repo' },
    { projectId: 'proj-ro', tracker: 'github', host: 'github.com', scope: 'org/ro-repo' }
   ],
   errors: []
  }),
  issueCandidates: async (scopeRef) => {
   candidateCalls.push(scopeRef);
   if (scopeRef.projectId === 'proj-rw') {
    return {
     labels: [{ name: 'rw-label', color: '00aa00', description: 'RW only' }],
     assignees: [{ id: 'u-rw', login: 'rw-alice', name: 'RW Alice', avatarUrl: null }],
     assigneeSearch: false,
     truncated: false
    };
   }
   return {
    labels: [{ name: 'ro-secret-label', color: 'ff0000', description: 'RO only' }],
    assignees: [{ id: 'u-ro', login: 'ro-bob', name: 'RO Bob', avatarUrl: null }],
    assigneeSearch: false,
    truncated: false
   };
  }
 };
 const panel = makeIssuesPanel(Panel, {
  connection: clientA,
  activeLocalId: 'loc-a',
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Env A', enabled: true, deleting: false }],
  projects: [
   { localId: 'loc-a', environmentId: 'env-a', environmentLabel: 'Env A', id: 'proj-rw', label: 'RW Project', workspaceRoot: '/rw' },
   { localId: 'loc-a', environmentId: 'env-a', environmentLabel: 'Env A', id: 'proj-ro', label: 'RO Project', workspaceRoot: '/ro' }
  ],
  connectionFor: (id) => (id === 'loc-a' ? clientA : undefined)
 });

 await panel.loadList(false);
 const rwChoice = panel.projectChoiceRows.find((c) => c.projectId === 'proj-rw');
 assert.ok(rwChoice, 'proj-rw choice row must exist');

 // 1. Select proj-rw -> activeFilterScopes & loadFilterCandidates target ONLY proj-rw (0 calls for proj-ro)
 panel.selectedProjectKey = rwChoice.key;
 panel.syncViewState();

 const scopesForRw = panel.activeFilterScopes();
 assert.deepEqual(scopesForRw.map((s) => s.scopeRef.projectId), ['proj-rw'], 'activeFilterScopes must contain ONLY proj-rw');
 assert.deepEqual(scopesForRw.map((s) => s.scopeRef.scope), ['org/rw-repo']);

 await panel.loadFilterCandidates();
 assert.deepEqual(candidateCalls.map((c) => c.projectId), ['proj-rw'], 'loadFilterCandidates must send issueCandidates ONLY to proj-rw (0 calls for proj-ro)');
 assert.deepEqual(panel.filterCandidateLabels.map((l) => l.name), ['rw-label'], 'filterCandidateLabels must exclude proj-ro');
 assert.deepEqual(panel.filterCandidateAssignees.map((a) => a.login), ['rw-alice'], 'filterCandidateAssignees must exclude proj-ro');

 // 2. Even after caching both projects under All Projects, selecting proj-rw again excludes proj-ro from merged candidates & RPCs
 panel.selectedProjectKey = '';
 panel.syncViewState();
 await panel.loadFilterCandidates();
 assert.deepEqual(panel.filterCandidateLabels.map((l) => l.name).sort(), ['ro-secret-label', 'rw-label']);
 assert.deepEqual(panel.filterCandidateAssignees.map((a) => a.login).sort(), ['ro-bob', 'rw-alice']);

 candidateCalls.length = 0;
 panel.selectedProjectKey = rwChoice.key;
 panel.syncViewState();
 panel.rebuildMergedFilterCandidates();
 assert.deepEqual(panel.filterCandidateLabels.map((l) => l.name), ['rw-label'], 'rebuildMergedFilterCandidates must immediately exclude cached proj-ro labels');
 assert.deepEqual(panel.filterCandidateAssignees.map((a) => a.login), ['rw-alice'], 'rebuildMergedFilterCandidates must immediately exclude cached proj-ro assignees');

 await panel.loadFilterCandidates();
 assert.deepEqual(candidateCalls.map((c) => c.projectId), ['proj-rw'], 'reloading filter candidates for proj-rw must still make 0 calls for proj-ro');
 assert.deepEqual(panel.filterCandidateLabels.map((l) => l.name), ['rw-label']);
 assert.deepEqual(panel.filterCandidateAssignees.map((a) => a.login), ['rw-alice']);
});

test('Batch 7B Round 4 P1 #1: Index.syncIssueSessionRevision bumps issueRevision on account/principal-less switch and IssueDetailPanel drops pre-tick cross-account draft writes', async () => {
 // Part A: Index.ets syncIssueSessionRevision() increments issueRevision even with identical permissions, workflows disabled, or principal-less session ref replacement
 const { Page: WorkflowPage } = await buildWorkflowIntegrationClass();
 const accessA = {
  authenticated: true,
  sessionId: 'sess-r4-p1-1a',
  subject: 'user-a',
  permissions: ['orchestration:read', 'orchestration:operate']
 };
 const accessB = {
  authenticated: true,
  sessionId: 'sess-r4-p1-1b',
  subject: 'user-b',
  permissions: ['orchestration:read', 'orchestration:operate']
 };
 let currentIdxAccess = accessA;
 const idxClient = {
  ready: true,
  workflowsEnabled: false,
  get sessionAccess() { return currentIdxAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true
 };
 const entryA = { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false };
 const idxRegistry = {
  clients: new Map([['loc-a', idxClient]])
 };
 const idxPage = makeWorkflowPage(WorkflowPage, idxRegistry, {
  environmentEntries: [entryA]
 });

 idxPage.syncWorkflowsLifecycle();
 const revAfterInit = idxPage.issueRevision;
 const wfRevAfterInit = idxPage.workflowRevision;
 assert.equal(revAfterInit, 1, 'initial syncIssueSessionRevision should establish baseline revision');

 // Steady call with unchanged sessionAccess must NOT needlessly bump issueRevision
 idxPage.syncWorkflowsLifecycle();
 assert.equal(idxPage.issueRevision, 1, 'unchanged sessionAccess must not bump issueRevision');

 // Switch Account A -> Account B with IDENTICAL permissions and NO workflow change
 currentIdxAccess = accessB;
 idxPage.syncWorkflowsLifecycle();
 assert.equal(idxPage.issueRevision, 2, 'switching Account A -> Account B with identical permissions must increment issueRevision');
 assert.equal(idxPage.workflowRevision, wfRevAfterInit, 'workflowRevision stayed unchanged while issueRevision bumped');

 // Steady call on Account B stays idempotent
 idxPage.syncWorkflowsLifecycle();
 assert.equal(idxPage.issueRevision, 2);

 // Principal-less session object replacement (same JSON signature, new object ref) must also increment issueRevision
 currentIdxAccess = { authenticated: true, permissions: ['orchestration:read', 'orchestration:operate'] };
 idxPage.syncIssueSessionRevision();
 assert.equal(idxPage.issueRevision, 3);
 idxPage.syncIssueSessionRevision();
 assert.equal(idxPage.issueRevision, 3, 'same principal-less object ref stays idempotent');
 currentIdxAccess = { authenticated: true, permissions: ['orchestration:read', 'orchestration:operate'] };
 idxPage.syncIssueSessionRevision();
 assert.equal(idxPage.issueRevision, 4, 'principal-less sessionAccess ref replacement must increment issueRevision');

 // Part B: IssueDetailPanel pre-tick draft guard rejects persistCommentDraft, setCommentAudience, and persistEditDraft after sessionAccess switches BEFORE refreshTick
 const {
  Panel,
  retainedCommentDrafts,
  retainedCommentAudienceDrafts,
  retainedEditDrafts,
  panelSource
 } = await buildIssueDetailPanelClass();
 assert.ok(panelSource.includes('if (!this.doesDraftOwnerMatchLive(this.connection))'), 'IssueDetailPanel TextInput/TextArea onChange must check doesDraftOwnerMatchLive');
 assert.ok(panelSource.includes("this.setCommentAudience('public')"), 'IssueDetailPanel audience toggle must route through setCommentAudience');
 assert.ok(panelSource.includes("this.setCommentAudience('internal')"), 'IssueDetailPanel audience toggle must route through setCommentAudience');

 const detail = {
  tracker: 'jira',
  host: 'acme.atlassian.net',
  scope: 'SUP',
  key: 'SUP-401',
  displayKey: 'SUP-401',
  title: 'Original JSM Ticket',
  body: 'Original body',
  url: 'https://acme.atlassian.net/browse/SUP-401',
  author: { login: 'reporter', name: 'Reporter', avatarUrl: null },
  state: { category: 'open', name: 'Open' },
  createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:01:00Z',
  closedAt: null,
  assignees: [],
  labels: [],
  commentCount: 0,
  projectId: 'proj-1',
  projectTitle: 'Support',
  comments: [],
  commentsCursor: null,
  events: [],
  linkedPullRequests: [],
  commentAudiences: true,
  writable: true,
  states: [],
  viewerPermissions: { comment: true, edit: true, labels: false, assignees: false, setState: false },
  capabilities: { comment: true, edit: true, labels: false, assignees: false, reactions: false, states: [] }
 };
 const detailAccessA = {
  authenticated: true,
  sessionId: 'sess-r4-detail-a',
  subject: 'acct-a',
  permissions: ['orchestration:read', 'source-control:write']
 };
 const detailAccessB = {
  authenticated: true,
  sessionId: 'sess-r4-detail-b',
  subject: 'acct-b',
  permissions: ['orchestration:read', 'source-control:write']
 };
 let liveDetailAccess = detailAccessA;
 const conn = {
  ready: true,
  get sessionAccess() { return liveDetailAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  supportsIssueLinkedThreads: () => false,
  supportsLinkedThreadRefreshes: () => false,
  workflowsEnabled: false,
  canScope: () => true,
  issueDetail: async () => detail
 };
 const baseProps = {
  tracker: 'jira',
  host: 'acme.atlassian.net',
  scope: 'SUP',
  issueKey: 'SUP-401'
 };

 // 1) persistCommentDraft before refreshTick
 liveDetailAccess = detailAccessA;
 const panel1 = makeIssueDetailPanel(Panel, conn, baseProps);
 await panel1.loadDetail(false);
 const keyA = panel1.issueDraftKey();
 assert.ok(keyA.length > 0);
 assert.equal(panel1.doesDraftOwnerMatchLive(conn), true);
 panel1.commentBody = 'Account A private!';
 panel1.persistCommentDraft('Account A private!');
 assert.equal(retainedCommentDrafts.get(keyA), 'Account A private!');

 // Switch to Account B BEFORE refreshTick arrives
 liveDetailAccess = detailAccessB;
 const keyB = panel1.issueDraftKey();
 assert.ok(keyB.length > 0 && keyB !== keyA);
 assert.equal(panel1.doesDraftOwnerMatchLive(conn), false, 'doesDraftOwnerMatchLive must return false immediately on session switch');
 panel1.persistCommentDraft('Account A private!x');
 assert.equal(panel1.commentBody, '', 'persistCommentDraft mismatch must clear commentBody');
 assert.equal(panel1.commentAudience, 'internal', 'persistCommentDraft mismatch must reset commentAudience');
 assert.equal(panel1.editingOpen, false);
 assert.equal(panel1.detail, undefined, 'syncViewState must clear stale Account A detail');
 assert.equal(retainedCommentDrafts.has(keyB), false, 'Account A keystroke must NEVER be written under Account B draft key');
 assert.equal(retainedCommentDrafts.get(keyA), 'Account A private!', 'Account A own retained draft remains isolated under keyA');

 // 2) setCommentAudience before refreshTick
 liveDetailAccess = detailAccessA;
 const panel2 = makeIssueDetailPanel(Panel, conn, baseProps);
 await panel2.loadDetail(false);
 panel2.commentBody = 'Account A note';
 panel2.persistCommentDraft('Account A note');
 liveDetailAccess = detailAccessB;
 assert.equal(panel2.doesDraftOwnerMatchLive(conn), false);
 panel2.setCommentAudience('public');
 assert.equal(panel2.commentAudience, 'internal', 'setCommentAudience mismatch must keep audience internal and drop tap');
 assert.equal(panel2.commentBody, '', 'setCommentAudience mismatch must clear stale Account A commentBody');
 assert.equal(retainedCommentAudienceDrafts.has(keyB), false, 'Account A audience must NEVER be written under Account B key');

 // 3) persistEditDraft before refreshTick
 liveDetailAccess = detailAccessA;
 const panel3 = makeIssueDetailPanel(Panel, conn, baseProps);
 await panel3.loadDetail(false);
 panel3.toggleEditCard();
 assert.equal(panel3.editingOpen, true);
 panel3.editTitle = 'A title';
 panel3.editBody = 'A body';
 panel3.persistEditDraft('A title', 'A body');
 assert.deepEqual(retainedEditDrafts.get(keyA), { title: 'A title', body: 'A body' });

 liveDetailAccess = detailAccessB;
 assert.equal(panel3.doesDraftOwnerMatchLive(conn), false);
 panel3.persistEditDraft('A title edited', 'A body edited');
 assert.equal(panel3.editingOpen, false, 'persistEditDraft mismatch must close edit card');
 assert.equal(panel3.editTitle, '', 'persistEditDraft mismatch must clear editTitle');
 assert.equal(panel3.editBody, '', 'persistEditDraft mismatch must clear editBody');
 assert.equal(panel3.localEditDraft, undefined, 'persistEditDraft mismatch must clear localEditDraft');
 assert.equal(retainedEditDrafts.has(keyB), false, 'Account A edit draft must NEVER be written under Account B key');
});

test('Batch 7B Round 4 P1 #2: IssueTrackerSettingsPanel verifyDetailFormOwnerOrReset rejects confirmDisconnect, submitCredential, and updateProjectScopes after pre-sync session switch', async () => {
 const { Panel, alertCalls } = await buildIssueTrackerSettingsPanelClass();
 const makeList = (workspace) => ({
  trackers: [{
   tracker: 'linear',
   displayName: 'Linear',
   accountId: 'acc-1',
   connected: true,
   workspace,
   account: workspace,
   credential: { label: 'API Key', helpUrl: null, fields: [] },
   fields: {},
   scopes: [{ key: 'ENG', name: 'Engineering' }, { key: 'OPS', name: 'Operations' }]
  }],
  accounts: [],
  bindings: {},
  accountBindings: {
   'proj-1': { tracker: 'linear', accountId: 'acc-1', scope: 'ENG' }
  }
 });
 const accessA = {
  authenticated: true,
  sessionId: 'sess-r4-p1-2a',
  subject: 'user-a',
  permissions: ['orchestration:read', 'settings:write']
 };
 const accessB = {
  authenticated: true,
  sessionId: 'sess-r4-p1-2b',
  subject: 'user-b',
  permissions: ['orchestration:read', 'settings:write']
 };
 let currentAccess = accessA;
 const connectCalls = [];
 const bindCalls = [];
 const conn = {
  ready: true,
  get sessionAccess() { return currentAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  supportsIssueTrackerAccounts: () => true,
  canScope: () => true,
  refreshSessionAccess: async () => {},
  listIssueTrackers: async () => makeList(currentAccess === accessA ? 'Workspace A' : 'Workspace B'),
  connectIssueTracker: async (req) => {
   connectCalls.push({ sessionId: currentAccess.sessionId, req });
   return makeList('Connected').trackers[0];
  },
  bindIssueTrackerProject: async (req) => {
   bindCalls.push({ sessionId: currentAccess.sessionId, req });
  }
 };
 const entryA = { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false };
 const panel = makeIssueTrackerSettingsPanel(Panel, {
  environments: [entryA],
  projects: [{ localId: 'loc-a', environmentId: 'env-a', id: 'proj-1', label: 'Proj 1', workspaceRoot: '/p1' }],
  connectionFor: (id) => (id === 'loc-a' ? conn : undefined)
 });

 // 1. confirmDisconnect() after Account A -> Account B BEFORE onEnvironmentsChanged() -> 0 AlertDialogs, 0 RPCs, form reset
 currentAccess = accessA;
 await panel.refreshAll();
 panel.openTrackerDetail('loc-a', panel.snapshotFor('loc-a').list.trackers[0], false);
 assert.equal(panel.isDetailMode(), true);
 assert.equal(panel.detailOwnerSessionRef, accessA);

 currentAccess = accessB;
 panel.confirmDisconnect();
 assert.equal(alertCalls.length, 0, 'confirmDisconnect must open ZERO AlertDialogs after session switch');
 assert.equal(connectCalls.length, 0, 'confirmDisconnect must dispatch ZERO RPCs after session switch');
 assert.equal(panel.isDetailMode(), false, 'verifyDetailFormOwnerOrReset must close stale detail form');
 assert.equal(panel.detailOwnerClient, undefined);
 assert.equal(panel.detailOwnerSessionRef, undefined);
 assert.equal(panel.snapshotFor('loc-a')?.list, undefined, 'stale Account A snapshot must be pruned immediately');

 // 2. submitCredential() after Account A -> Account B BEFORE onEnvironmentsChanged() -> 0 RPCs, form & tokenDraft reset
 currentAccess = accessA;
 await panel.refreshAll();
 panel.openTrackerDetail('loc-a', panel.snapshotFor('loc-a').list.trackers[0], false);
 panel.tokenDraft = 'lin_api_secret_from_account_a';
 assert.equal(panel.isDetailMode(), true);

 currentAccess = accessB;
 await panel.submitCredential();
 assert.equal(connectCalls.length, 0, 'submitCredential must dispatch ZERO RPCs under Account B');
 assert.equal(panel.isDetailMode(), false, 'submitCredential mismatch must reset detail form');
 assert.equal(panel.tokenDraft, '', 'Account A tokenDraft must be cleared immediately');
 assert.equal(panel.detailOwnerClient, undefined);
 assert.equal(panel.snapshotFor('loc-a')?.list, undefined);

 // 3. updateProjectScopes() after Account A -> Account B BEFORE onEnvironmentsChanged() -> 0 RPCs, form reset
 currentAccess = accessA;
 await panel.refreshAll();
 panel.openTrackerDetail('loc-a', panel.snapshotFor('loc-a').list.trackers[0], false);
 assert.equal(panel.isDetailMode(), true);

 currentAccess = accessB;
 await panel.updateProjectScopes('proj-1', ['ENG', 'OPS']);
 assert.equal(bindCalls.length, 0, 'updateProjectScopes must dispatch ZERO RPCs under Account B');
 assert.equal(panel.isDetailMode(), false, 'updateProjectScopes mismatch must reset detail form');
 assert.equal(panel.detailOwnerClient, undefined);
 assert.equal(panel.snapshotFor('loc-a')?.list, undefined);
 assert.equal(alertCalls.length, 0);
});

test('Batch 7B Round 4 P1 #3: Index.startIssueAgentTask requires orchestration:read and aborts beginDraft on cross-account switch; IssueDetailPanel detailOwnerMatchesLive blocks stale agent tap', async () => {
 // Part A: Index.ets startIssueAgentTask
 const projectsMod = await import(projectsUrl);
 const { Panel: DetailPanel, issuesMod, panelSource: detailPanelSource } = await buildIssueDetailPanelClass();
 const bindEnvMethod = source.slice(
  source.indexOf('  private bindEnvironment(): void'),
  source.indexOf('  private workspace(): WorkspaceActions')
 );
 const beginDraftMethod = source.slice(
  source.indexOf('  private async beginDraft('),
  source.indexOf('  private refreshAttachments(): void')
 );
 const startIssueMethod = source.slice(
  source.indexOf('  private async startIssueAgentTask('),
  source.indexOf('  private optionalRegistry()')
 );
 const compiledPage = ts.transpileModule(
  'let client = initialClient;\n' +
  'const bindClient = (next) => { if (next) client = next; };\n' +
  'return class { ' +
  bindEnvMethod + '\n' +
  beginDraftMethod + '\n' +
  startIssueMethod + ' }',
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
 ).outputText;

 const accessA = {
  authenticated: true,
  sessionId: 'sess-r4-p1-3a',
  subject: 'acct-a',
  permissions: ['orchestration:read', 'orchestration:operate']
 };
 const accessB = {
  authenticated: true,
  sessionId: 'sess-r4-p1-3b',
  subject: 'acct-b',
  permissions: ['orchestration:read', 'orchestration:operate']
 };
 let currentAccess = accessA;
 let readPerm = true;
 let operatePerm = true;

 const clientA = {
  id: 'loc-a',
  ready: true,
  environmentLabel: 'Mac A',
  get sessionAccess() { return currentAccess; },
  draftScope: '',
  attachments: [],
  attachment: undefined,
  worktreeSetup: undefined,
  connectionPending: false,
  reconnectPending: false,
  scratchWorkspaceRoot: '',
  shell: { liveSynced: true, hasSnapshot: true, threads: [], projects: [{ id: 'proj-a', label: 'Proj A', workspaceRoot: '/a' }] },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  canScope: (scope) => {
   if (scope === 'orchestration:read') return readPerm;
   if (scope === 'orchestration:operate') return operatePerm;
   return true;
  },
  supports: () => false,
  clearWorktreeSetup() { this.worktreeSetup = undefined; },
  bindDraftAttachments() {}
 };

 let uuidSeq = 0;
 const Page = new Function(
  'initialClient', 'util', 'draftSettings', 'emptyWorkMap', 'emptyLiveThinkingRow',
  'emptyFloatingCapsule', 'attachPendingSubagentRequests', 'buildProjectGroups',
  'workspacePrefs', 'scopedProjectView', 'scopedThreadView', 'samePath', 'AttachmentPicker',
  'issueSessionIdentityKey', 'issueSessionPrincipalKey',
  compiledPage
 )(
  clientA,
  { generateRandomUUID: () => 'draft-r4-3-' + String(++uuidSeq) },
  (existing) => existing.settings || { modelSelection: { instanceId: 'i1', model: 'm1' }, runtimeMode: 'auto', interactionMode: 'default' },
  emptyWorkMap,
  emptyLiveThinkingRow,
  () => ({}),
  attachPendingSubagentRequests,
  projectsMod.buildProjectGroups,
  { projectGroupingMode: 'flat' },
  projectsMod.scopedProjectView,
  projectsMod.scopedThreadView,
  projectsMod.samePath,
  class {
   constructor(owner) { this.owner = owner; }
   belongsTo(c) { return this.owner === c; }
   clear() {}
   canRetry() { return false; }
  },
  issuesMod.issueSessionIdentityKey,
  issuesMod.issueSessionPrincipalKey
 );

 const registry = {
  directory: {
   selectedLocalId: 'loc-a',
   entries: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', base: 'https://a.test', enabled: true, deleting: false }]
  },
  clients: new Map([['loc-a', clientA]]),
  entryVisible: () => true,
  select: async () => {}
 };

 let defaultsCalls = 0;
 let resolveDefaults;
 const persistedPrompts = [];
 const beginDraftResults = [];

 const page = Object.assign(new Page(), {
  alive: true,
  busy: false,
  unknown: false,
  page: 'home-issues',
  homeTabDetailOpen: true,
  selectedLocalId: 'loc-a',
  projectId: 'proj-a',
  threadId: 'existing-t1',
  draftMode: false,
  activeDraftId: '',
  prompt: 'existing thread prompt',
  draftContext: [],
  draftRecords: [],
  draftWorkspace: { worktreePath: '' },
  attachments: [],
  models: [{ instanceId: 'inst-1', model: 'model-1' }],
  status: '',
  panelOpen: false,
  panel: '',
  issueNavEpoch: 0,
  workflowNavEpoch: 0,
  preservePageDuringEnvSelectDepth: 0,
  environmentEntries: registry.directory.entries,
  scopedProjects: [{ localId: 'loc-a', environmentId: 'env-a', id: 'proj-a', label: 'Proj A', workspaceRoot: '/a' }],
  scopedThreads: [],
  projects: clientA.shell.projects,
  pickers: new Map(),
  picker: { clear() {}, canRetry: () => false },
  textDrafts: new Map(),
  contextDrafts: new Map(),
  source: { update() {} },
  savingShare: false,
  registry: () => registry,
  draftKey: () => page.selectedLocalId + '\nT:' + page.threadId,
  newDraftDefaults: () => {
   defaultsCalls += 1;
   return new Promise((resolve) => { resolveDefaults = resolve; });
  },
  resolveDraftModelChoice: (choice, fallback) => choice || fallback || { instanceId: 'inst-1', model: 'model-1' },
  stopBrowserPreviewWatch: () => {},
  rememberProject: () => {},
  draftRecord: () => ({ draftId: page.activeDraftId, localId: page.selectedLocalId, projectId: page.projectId, text: page.prompt }),
  persistDraft: async () => { persistedPrompts.push(page.prompt); },
  loadBranches: async () => {},
  loadDraftRepositories: async () => {},
  openProjectPicker: () => { page.page = 'choose-project'; },
  clearInlineMention: () => {},
  syncProjectFilter: () => {},
  ensureBrowserPreviewWatch: () => {},
  refreshFloatingCapsule: () => {},
  resolveActiveModel: () => {},
  currentWorkspace: () => undefined,
  incomingPairing: () => {}
 });

 const origBeginDraft = page.beginDraft.bind(page);
 page.beginDraft = async (...args) => {
  const res = await origBeginDraft(...args);
  beginDraftResults.push(res);
  return res;
 };

 // 1. orchestration:read !== true (false & undefined) MUST block even when orchestration:operate === true
 for (const missingRead of [false, undefined]) {
  readPerm = missingRead;
  operatePerm = true;
  await page.startIssueAgentTask('loc-a', 'proj-a', 'Account A prompt', 'env-a');
  assert.equal(defaultsCalls, 0, `readPerm=${String(missingRead)} must abort before newDraftDefaults even with operate=true`);
  assert.equal(page.page, 'home-issues');
  assert.equal(page.draftMode, false);
  assert.equal(page.prompt, 'existing thread prompt');
 }
 readPerm = true;

 // 2. Switch Account A -> Account B (same env, same gen, BOTH read+operate still true!) while newDraftDefaults() is pending
 currentAccess = accessA;
 resolveDefaults = undefined;
 const pendingTask = page.startIssueAgentTask('loc-a', 'proj-a', 'Account A confidential issue prompt', 'env-a');
 await new Promise(setImmediate);
 assert.equal(typeof resolveDefaults, 'function');

 currentAccess = accessB;
 resolveDefaults({ modelSelection: { instanceId: 'inst-1', model: 'model-1' }, runtimeMode: 'auto', workspace: { worktreePath: '' } });
 await pendingTask;

 assert.deepEqual(beginDraftResults, [false], 'beginDraft(canCommit) must return false when session switched to Account B');
 assert.equal(page.page, 'home-issues', 'page must stay off chat after Account A -> Account B switch');
 assert.equal(page.draftMode, false, 'draftMode must NOT activate for Account B');
 assert.equal(page.prompt, 'existing thread prompt', 'Account B composer must NOT receive Account A prompt');
 assert.equal(page.draftRecords.length, 0);
 assert.deepEqual(persistedPrompts, []);

 // 3. Principal-less session object ref replacement while newDraftDefaults() is pending ALSO aborts commit
 currentAccess = { authenticated: true, permissions: ['orchestration:read', 'orchestration:operate'] };
 resolveDefaults = undefined;
 const pendingAnon = page.startIssueAgentTask('loc-a', 'proj-a', 'Anon session 1 prompt', 'env-a');
 await new Promise(setImmediate);
 currentAccess = { authenticated: true, permissions: ['orchestration:read', 'orchestration:operate'] };
 resolveDefaults({ modelSelection: { instanceId: 'inst-1', model: 'model-1' }, runtimeMode: 'auto', workspace: { worktreePath: '' } });
 await pendingAnon;
 assert.deepEqual(beginDraftResults, [false, false], 'principal-less session ref change must also abort beginDraft');
 assert.equal(page.page, 'home-issues');
 assert.equal(page.prompt, 'existing thread prompt');

 // Part B: IssueDetailPanel detailOwnerMatchesLive + real agent-task tap handler rejects launch when session changed behind connection before tap
 const detail = {
  tracker: 'github',
  host: 'github.com',
  scope: 'org/repo',
  key: '77',
  displayKey: '#77',
  title: 'Secret Account A Issue',
  body: 'Confidential details',
  url: 'https://github.com/org/repo/issues/77',
  author: { login: 'alice', name: 'Alice', avatarUrl: null },
  state: { category: 'open', name: 'Open' },
  createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:01:00Z',
  closedAt: null,
  assignees: [],
  labels: [],
  commentCount: 0,
  projectId: 'proj-a',
  projectTitle: 'Proj A',
  comments: [],
  commentsCursor: null,
  events: [],
  linkedPullRequests: [],
  commentAudiences: false,
  writable: true,
  states: [],
  viewerPermissions: { comment: true, edit: true, labels: false, assignees: false, setState: false },
  capabilities: { comment: true, edit: true, labels: false, assignees: false, reactions: false, states: [] }
 };
 let detailLiveAccess = accessA;
 const detailConn = {
  ready: true,
  get sessionAccess() { return detailLiveAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  supportsIssueLinkedThreads: () => false,
  supportsLinkedThreadRefreshes: () => false,
  workflowsEnabled: false,
  canScope: () => true,
  issueDetail: async () => detail
 };
 const startedAgentTasks = [];
 const detailPanel = makeIssueDetailPanel(DetailPanel, detailConn, {
  projectId: 'proj-a',
  issueKey: '77',
  onStartAgentTask: (lid, pid, prompt, envId) => {
   startedAgentTasks.push({ lid, pid, prompt, envId });
  }
 });
 await detailPanel.loadDetail(false);
 assert.ok(detailPanel.agentOptions.length > 0, 'loaded detail should expose agent task options');
 assert.equal(detailPanel.detailOwnerMatchesLive(detailConn), true);

 // Extract the real agent-task onClick handler from IssueDetailPanel.ets
 const agentPromptIdx = detailPanelSource.indexOf('issueAgentPrompt(opt.task, this.detail)');
 assert.ok(agentPromptIdx > 0, 'IssueDetailPanel.ets must invoke issueAgentPrompt in agent-task tap');
 const clickStart = detailPanelSource.lastIndexOf('.onClick(() => {', agentPromptIdx);
 const clickEnd = detailPanelSource.indexOf('\n              })', agentPromptIdx);
 assert.ok(clickStart > 0 && clickEnd > clickStart);
 const agentClickSource = detailPanelSource.slice(clickStart + '.onClick('.length, clickEnd + '\n              }'.length);
 assert.ok(agentClickSource.includes('!this.detailOwnerMatchesLive(client)'), 'agent-task tap handler must check detailOwnerMatchesLive');
 const runAgentTap = new Function(
  'issueAgentPrompt',
  ts.transpileModule('return function(opt) { (' + agentClickSource + ')(); };', {
   compilerOptions: { target: ts.ScriptTarget.ES2022 }
  }).outputText
 )(issuesMod.issueAgentPrompt);

 // Matching Account A tap succeeds
 runAgentTap.call(detailPanel, detailPanel.agentOptions[0]);
 assert.equal(startedAgentTasks.length, 1);

 // Switch sessionAccess to Account B BEFORE refreshTick -> detailOwnerMatchesLive is false & tap is rejected
 detailLiveAccess = accessB;
 assert.equal(detailPanel.detailOwnerMatchesLive(detailConn), false, 'detailOwnerMatchesLive must return false immediately after session switch');
 runAgentTap.call(detailPanel, detailPanel.agentOptions[0]);
 assert.equal(startedAgentTasks.length, 1, 'stale Account A agent-task tap must NOT invoke onStartAgentTask after session switch');
 assert.equal(detailPanel.detail, undefined, 'rejected agent-task tap must clear stale Account A detail via syncViewState');
});

test('Batch 7B Round 4 P1 #4: IssuesPanel handleTargetRpcAccessError ignores late Account A EnvironmentAuthorizationError after Account B loads cleanly', async () => {
 const { Panel, wireMod } = await buildIssuesPanelClass();
 const accessA = {
  authenticated: true,
  sessionId: 'sess-r4-p1-4a',
  subject: 'user-a',
  permissions: ['orchestration:read', 'source-control:write']
 };
 const accessB = {
  authenticated: true,
  sessionId: 'sess-r4-p1-4b',
  subject: 'user-b',
  permissions: ['orchestration:read', 'source-control:write']
 };
 let currentAccess = accessA;
 let refreshAccessCalls = 0;
 const accessDeniedEvents = [];

 const mkEntry = (key, title) => ({
  tracker: 'github',
  host: 'github.com',
  scope: 'org/repo',
  key,
  displayKey: '#' + key,
  title,
  url: 'https://github.com/org/repo/issues/' + key,
  author: null,
  state: { category: 'open', name: 'Open' },
  createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:01:00Z',
  closedAt: null,
  assignees: [],
  labels: [],
  commentCount: 0,
  projectId: 'proj-a',
  projectTitle: 'Proj A'
 });

 let holdNextList = false;
 let rejectListA;
 let holdNextCandidates = false;
 let rejectCandA;
 let rejectCreateA;
 let failNextListForB = false;

 const conn = {
  ready: true,
  get sessionAccess() { return currentAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  refreshSessionAccess: async () => { refreshAccessCalls += 1; },
  listIssues: () => {
   if (holdNextList) {
    holdNextList = false;
    return new Promise((_res, rej) => { rejectListA = rej; });
   }
   if (failNextListForB) {
    failNextListForB = false;
    return Promise.reject(new wireMod.RpcFailure('Forbidden B', true, 'EnvironmentAuthorizationError', 'forbidden'));
   }
   const isA = currentAccess === accessA;
   return Promise.resolve({
    entries: [mkEntry(isA ? '100' : '200', isA ? 'Account A Issue' : 'Account B Issue')],
    nextCursors: {},
    trackers: [{ tracker: 'github', host: 'github.com', configured: true, capabilities: { create: true, templates: true } }],
    scopes: [{ projectId: 'proj-a', tracker: 'github', host: 'github.com', scope: 'org/repo' }],
    errors: []
   });
  },
  issueTemplates: async () => ({ blankIssuesEnabled: true, templates: [], externalTemplates: [] }),
  issueCandidates: () => {
   if (holdNextCandidates) {
    holdNextCandidates = false;
    return new Promise((_res, rej) => { rejectCandA = rej; });
   }
   return Promise.resolve({ labels: [], assignees: [], assigneeSearch: false, truncated: false });
  },
  createIssue: () => new Promise((_res, rej) => { rejectCreateA = rej; })
 };

 const panel = makeIssuesPanel(Panel, {
  connection: conn,
  activeLocalId: 'loc-a',
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Env A', enabled: true, deleting: false }],
  projects: [{ localId: 'loc-a', environmentId: 'env-a', id: 'proj-a', label: 'Proj A', workspaceRoot: '/a' }],
  connectionFor: (id) => (id === 'loc-a' ? conn : undefined),
  onAccessDeniedOrDisabled: (lid, c, gen, err) => {
   accessDeniedEvents.push({ lid, c, gen, err });
  }
 });

 // 1. Account A loads list, opens create sheet, submits createIssue (pending), and closes form
 await panel.loadList(false);
 assert.deepEqual(panel.filteredEntries.map((e) => e.key), ['100']);
 panel.openCreateSheet();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 panel.createTitle = 'Account A late issue';
 const pendingCreateA = panel.submitCreateIssue();
 await new Promise(setImmediate);
 assert.equal(typeof rejectCreateA, 'function');
 panel.closeCreateSheet();

 // 2. Also launch in-flight Account A loadFilterCandidates and loadList requests
 holdNextCandidates = true;
 const pendingCandA = panel.loadFilterCandidates();
 await new Promise(setImmediate);
 assert.equal(typeof rejectCandA, 'function');

 holdNextList = true;
 const pendingListA = panel.loadList(false);
 await new Promise(setImmediate);
 assert.equal(typeof rejectListA, 'function');

 // 3. Switch to Account B and load Account B's list cleanly
 currentAccess = accessB;
 await panel.loadList(false);
 assert.deepEqual(panel.filteredEntries.map((e) => e.key), ['200']);
 assert.equal(panel.entriesByTarget.size, 1);

 // 4. Reject ALL THREE late Account A requests with EnvironmentAuthorizationError -> Account B cache, refreshSessionAccess, and onAccessDeniedOrDisabled stay untouched
 const authErrA = new wireMod.RpcFailure('Forbidden A', true, 'EnvironmentAuthorizationError', 'forbidden');
 rejectCreateA(authErrA);
 rejectCandA(authErrA);
 rejectListA(authErrA);
 await Promise.all([pendingCreateA, pendingCandA, pendingListA]);

 assert.deepEqual(panel.filteredEntries.map((e) => e.key), ['200'], 'late Account A auth errors must NOT clear Account B list cache');
 assert.equal(panel.entriesByTarget.size, 1, 'Account B entriesByTarget must remain intact');
 assert.equal(refreshAccessCalls, 0, 'late Account A auth errors must NOT call refreshSessionAccess()');
 assert.equal(accessDeniedEvents.length, 0, 'late Account A auth errors must NOT call onAccessDeniedOrDisabled');

 // 5. Control: a LIVE Account B EnvironmentAuthorizationError DOES clear Account B cache and notifies access denial
 failNextListForB = true;
 await panel.loadList(false);
 assert.deepEqual(panel.filteredEntries, [], 'live Account B auth error must clear Account B cache');
 assert.equal(refreshAccessCalls, 1, 'live Account B auth error must call refreshSessionAccess()');
 assert.equal(accessDeniedEvents.length, 1, 'live Account B auth error must call onAccessDeniedOrDisabled');
});

test('Batch 7B Round 4 P2 #1: IssuesPanel stale submitCreateIssue #1 completion or error in same sheet never closes active #2 form, navigates, or overwrites createError', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = {
  authenticated: true,
  sessionId: 'sess-r4-p2-1a',
  subject: 'user-a',
  permissions: ['orchestration:read', 'source-control:write']
 };
 const accessB = {
  authenticated: true,
  sessionId: 'sess-r4-p2-1b',
  subject: 'user-b',
  permissions: ['orchestration:read', 'source-control:write']
 };
 let currentAccess = accessA;
 let listCalls = 0;
 const createDeferreds = [];

 const conn = {
  ready: true,
  get sessionAccess() { return currentAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  refreshSessionAccess: async () => {},
  listIssues: async () => {
   listCalls += 1;
   return {
    entries: [],
    nextCursors: {},
    trackers: [{ tracker: 'github', host: 'github.com', configured: true, capabilities: { create: true, templates: true } }],
    scopes: [{ projectId: 'proj-a', tracker: 'github', host: 'github.com', scope: 'org/repo' }],
    errors: []
   };
  },
  issueTemplates: async () => ({ blankIssuesEnabled: true, templates: [], externalTemplates: [] }),
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false }),
  createIssue: (req) => new Promise((resolve, reject) => {
   createDeferreds.push({ req, resolve, reject });
  })
 };

 const panel = makeIssuesPanel(Panel, {
  connection: conn,
  activeLocalId: 'loc-a',
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Env A', enabled: true, deleting: false }],
  projects: [{ localId: 'loc-a', environmentId: 'env-a', id: 'proj-a', label: 'Proj A', workspaceRoot: '/a' }],
  connectionFor: (id) => (id === 'loc-a' ? conn : undefined)
 });

 // Part 1: Stale #1 SUCCESS must NOT close active #2 form, clear #2 title, or navigate to #1
 await panel.loadList(false);
 panel.openCreateSheet();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 const sheetId1 = panel.createSheetInstanceId;
 panel.createTitle = 'Issue #1';
 const pending1 = panel.submitCreateIssue();
 await new Promise(setImmediate);
 assert.equal(createDeferreds.length, 1);
 assert.equal(panel.createSubmitting, true);

 // Bounce Account A -> Account B -> Account A inside the SAME open sheet (createSheetInstanceId unchanged!)
 currentAccess = accessB;
 panel.onRefreshTick();
 assert.equal(panel.creating, true);
 assert.equal(panel.createSheetInstanceId, sheetId1);
 assert.equal(panel.createSubmitting, false);

 currentAccess = accessA;
 await panel.loadList(false);
 assert.equal(panel.createScopeOptions.length, 1);
 panel.selectCreateScope(panel.createScopeOptions[0].key);
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.equal(panel.creating, true);
 assert.equal(panel.createSheetInstanceId, sheetId1, 'sheet instance id remains identical across same-sheet re-entry');
 assert.equal(panel.createTemplatesLoaded, true);

 panel.createTitle = 'Issue #2 active';
 const pending2 = panel.submitCreateIssue();
 await new Promise(setImmediate);
 assert.equal(createDeferreds.length, 2);
 assert.equal(panel.createSubmitting, true);

 const listCallsBeforeStale1 = listCalls;
 createDeferreds[0].resolve({ key: '101', displayKey: '#101', url: 'https://github.com/org/repo/issues/101' });
 await pending1;

 assert.equal(panel.creating, true, 'stale #1 success must NOT close active #2 create sheet');
 assert.equal(panel.createTitle, 'Issue #2 active', 'stale #1 success must NOT wipe active #2 draft title');
 assert.equal(panel.selected, undefined, 'stale #1 success must NOT navigate to issue #1');
 assert.equal(panel.createSubmitting, true, 'stale #1 finally must NOT clear createSubmitting while #2 is in-flight');
 assert.ok(listCalls > listCallsBeforeStale1, 'stale #1 success may still refresh the list in background');

 // Now resolve #2 -> closes sheet and navigates cleanly to #102
 createDeferreds[1].resolve({ key: '102', displayKey: '#102', url: 'https://github.com/org/repo/issues/102' });
 await pending2;
 assert.equal(panel.creating, false);
 assert.equal(panel.selected?.key, '102');
 assert.equal(panel.createSubmitting, false);

 // Part 2: Stale #1 ERROR in same sheet must NOT overwrite createError or clear #2 createSubmitting
 panel.closeDetail();
 await panel.loadList(false);
 panel.openCreateSheet();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 const sheetId2 = panel.createSheetInstanceId;
 panel.createTitle = 'Issue #3 stale error';
 const pendingErr1 = panel.submitCreateIssue();
 await new Promise(setImmediate);
 assert.equal(createDeferreds.length, 3);

 // Bounce A -> B -> A inside the same sheet
 currentAccess = accessB;
 panel.onRefreshTick();
 currentAccess = accessA;
 await panel.loadList(false);
 assert.equal(panel.createScopeOptions.length, 1);
 panel.selectCreateScope(panel.createScopeOptions[0].key);
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.equal(panel.createSheetInstanceId, sheetId2);

 panel.createTitle = 'Issue #4 current';
 const pendingErr2 = panel.submitCreateIssue();
 await new Promise(setImmediate);
 assert.equal(createDeferreds.length, 4);

 createDeferreds[2].reject(new Error('Stale error from submit #1'));
 await pendingErr1;
 assert.equal(panel.createError, '', 'stale #1 error must NOT overwrite createError on active #2 submission');
 assert.equal(panel.creating, true);
 assert.equal(panel.createTitle, 'Issue #4 current');
 assert.equal(panel.createSubmitting, true, 'stale #1 rejection finally must NOT clear active #2 createSubmitting');

 createDeferreds[3].resolve({ key: '104', displayKey: '#104', url: 'https://github.com/org/repo/issues/104' });
 await pendingErr2;
 assert.equal(panel.creating, false);
 assert.equal(panel.selected?.key, '104');
});

test('Batch 7B Round 4 P2 #2: IssuesPanel detects principal-less sessionAccess ref replacement during in-flight loadList on onRefreshTick and scopeChanged', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const session1 = { authenticated: true, permissions: ['orchestration:read'] };
 const session2 = { authenticated: true, permissions: ['orchestration:read'] };
 const session3 = { authenticated: true, permissions: ['orchestration:read'] };
 let currentAccess = session1;

 const mkEntry = (key, title) => ({
  tracker: 'github',
  host: 'github.com',
  scope: 'org/repo',
  key,
  displayKey: '#' + key,
  title,
  url: 'https://github.com/org/repo/issues/' + key,
  author: null,
  state: { category: 'open', name: 'Open' },
  createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:01:00Z',
  closedAt: null,
  assignees: [],
  labels: [],
  commentCount: 0,
  projectId: 'proj-a',
  projectTitle: 'Proj A'
 });

 const listDeferreds = [];
 const conn = {
  ready: true,
  get sessionAccess() { return currentAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: () => new Promise((resolve) => {
   listDeferreds.push({ sessionRef: currentAccess, resolve });
  })
 };
 const envA = { localId: 'loc-a', environmentId: 'env-a', label: 'Env A', enabled: true, deleting: false };
 const panel = makeIssuesPanel(Panel, {
  connection: conn,
  activeLocalId: 'loc-a',
  environments: [envA],
  connectionFor: (id) => (id === 'loc-a' ? conn : undefined)
 });

 // 1. Start initial loadList() on principal-less session1 (held in-flight)
 const pending1 = panel.loadList(false);
 await new Promise(setImmediate);
 assert.equal(listDeferreds.length, 1);
 assert.equal(panel.inFlightListTargetSessionRefs.get('loc-a'), session1);

 // Replace sessionAccess with new principal-less object ref session2 WHILE call #1 is still in-flight
 currentAccess = session2;
 assert.equal(panel.hasPrincipalLessSessionRefChanged(panel.listTargets()), true, 'in-flight principal-less ref change must be detected');

 // onRefreshTick() launches 2nd listIssues request for session2
 panel.onRefreshTick();
 await new Promise(setImmediate);
 assert.equal(listDeferreds.length, 2, 'onRefreshTick must launch 2nd listIssues request for new principal-less session2');
 assert.equal(listDeferreds[1].sessionRef, session2);

 // Resolve stale 1st response FIRST, then 2nd response -> stale #1 dropped, list populated from #2 (never stuck at 0 items)
 listDeferreds[0].resolve({ entries: [mkEntry('101', 'Stale Session 1')], nextCursors: {}, trackers: [], scopes: [], errors: [] });
 await pending1;
 assert.deepEqual(panel.filteredEntries, [], 'stale session1 response must be dropped');

 listDeferreds[1].resolve({ entries: [mkEntry('202', 'Fresh Session 2')], nextCursors: {}, trackers: [], scopes: [], errors: [] });
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.deepEqual(panel.filteredEntries.map((e) => e.key), ['202'], 'list must populate from session2 response');
 assert.equal(panel.loading, false);

 // 2. Also verify scopeChanged() triggers reload when principal-less ref changes during an in-flight loadList()
 const pending2 = panel.loadList(false);
 await new Promise(setImmediate);
 assert.equal(listDeferreds.length, 3);
 assert.equal(panel.inFlightListTargetSessionRefs.get('loc-a'), session2);

 currentAccess = session3;
 assert.equal(panel.hasPrincipalLessSessionRefChanged(panel.listTargets()), true);
 panel.scopeChanged();
 await new Promise(setImmediate);
 assert.equal(listDeferreds.length, 4, 'scopeChanged must launch new listIssues request for principal-less session3');
 assert.equal(listDeferreds[3].sessionRef, session3);

 listDeferreds[2].resolve({ entries: [mkEntry('203', 'Stale Session 2')], nextCursors: {}, trackers: [], scopes: [], errors: [] });
 await pending2;
 listDeferreds[3].resolve({ entries: [mkEntry('303', 'Fresh Session 3')], nextCursors: {}, trackers: [], scopes: [], errors: [] });
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.deepEqual(panel.filteredEntries.map((e) => e.key), ['303'], 'list must populate from session3 response after scopeChanged');
 assert.equal(panel.loading, false);
});

test('Batch 7B Round 4 P2 #3: IssuesPanel automatically calls loadFilterCandidates when initial loadList resolves with scopes while filterSheetOpen is true', async () => {
 const { Panel } = await buildIssuesPanelClass();
 let resolveInitialList;
 const candidateCalls = [];
 const conn = {
  ready: true,
  sessionAccess: { authenticated: true, sessionId: 'sess-r4-p2-3', subject: 'user-a', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: () => {
   if (resolveInitialList === undefined) {
    return new Promise((resolve) => { resolveInitialList = resolve; });
   }
   return Promise.resolve({
    entries: [],
    nextCursors: {},
    trackers: [{ tracker: 'github', host: 'github.com', configured: true, capabilities: { create: true, templates: true } }],
    scopes: [{ projectId: 'proj-a', tracker: 'github', host: 'github.com', scope: 'org/repo' }],
    errors: []
   });
  },
  issueCandidates: async (scopeRef) => {
   candidateCalls.push(scopeRef);
   return {
    labels: [
     { name: 'bug', color: 'd73a4a', description: 'Bug report' },
     { name: 'priority', color: 'fbca04', description: 'High priority' }
    ],
    assignees: [
     { id: 'u1', login: 'alice', name: 'Alice', avatarUrl: null },
     { id: 'u2', login: 'bob', name: 'Bob', avatarUrl: null }
    ],
    assigneeSearch: false,
    truncated: false
   };
  }
 };
 const panel = makeIssuesPanel(Panel, {
  connection: conn,
  activeLocalId: 'loc-a',
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Env A', enabled: true, deleting: false }],
  projects: [{ localId: 'loc-a', environmentId: 'env-a', id: 'proj-a', label: 'Proj A', workspaceRoot: '/a' }],
  connectionFor: (id) => (id === 'loc-a' ? conn : undefined)
 });

 // Start initial loadList() (still in-flight, 0 scopes cached)
 const pendingInitial = panel.loadList(false);
 await new Promise(setImmediate);
 assert.equal(typeof resolveInitialList, 'function');

 // Open filter sheet BEFORE initial loadList resolves -> 0 scopes -> 0 candidate RPCs
 panel.openFilterSheet();
 await new Promise(setImmediate);
 assert.equal(panel.filterSheetOpen, true);
 assert.equal(candidateCalls.length, 0, 'opening filter sheet before scopes arrive must issue 0 candidate RPCs');
 assert.deepEqual(panel.filterCandidateLabels, []);
 assert.deepEqual(panel.filterCandidateAssignees, []);
 const emptyScopesSig = panel.lastFilterScopesSig;

 // Now resolve initial loadList with 1 valid scope -> readListPage detects activeFilterScopesSignature !== lastFilterScopesSig and auto-loads candidates
 resolveInitialList({
  entries: [{
   tracker: 'github', host: 'github.com', scope: 'org/repo', key: '55', displayKey: '#55',
   title: 'Loaded Issue', url: 'https://github.com/org/repo/issues/55', author: null,
   state: { category: 'open', name: 'Open' }, createdAt: '2026-11-28T00:00:00Z',
   updatedAt: '2026-11-28T00:01:00Z', closedAt: null, assignees: [], labels: [],
   commentCount: 0, projectId: 'proj-a', projectTitle: 'Proj A'
  }],
  nextCursors: {},
  trackers: [{ tracker: 'github', host: 'github.com', configured: true, capabilities: { create: true, templates: true } }],
  scopes: [{ projectId: 'proj-a', tracker: 'github', host: 'github.com', scope: 'org/repo' }],
  errors: []
 });
 await pendingInitial;
 await new Promise(setImmediate);
 await new Promise(setImmediate);

 assert.equal(candidateCalls.length, 1, 'resolving initial loadList while filterSheetOpen must automatically call loadFilterCandidates()');
 assert.equal(candidateCalls[0].projectId, 'proj-a');
 assert.equal(candidateCalls[0].scope, 'org/repo');
 assert.notEqual(panel.lastFilterScopesSig, emptyScopesSig);
 assert.deepEqual(panel.filterCandidateLabels.map((l) => l.name), ['bug', 'priority']);
 assert.deepEqual(panel.filterCandidateAssignees.map((a) => a.login), ['alice', 'bob']);
 assert.deepEqual(panel.filteredFilterAssignees.map((a) => a.login), ['alice', 'bob']);

 // Subsequent list resolve with identical scopes while filter sheet remains open does NOT re-fetch redundantly
 await panel.loadList(false);
 await new Promise(setImmediate);
 assert.equal(candidateCalls.length, 1, 'unchanged filter scope signature must not re-fetch candidates');
});

test('Batch 7B Round 4 P2 #4: IssueDetailPanel preserves principal-less edit draft across collapse/re-expand via localEditDraft and wipes it on reauth or target change', async () => {
 const { Panel, retainedEditDrafts } = await buildIssueDetailPanelClass();
 const makeDetail = (key, title, body) => ({
  tracker: 'github',
  host: 'github.com',
  scope: 'org/repo',
  key,
  displayKey: '#' + key,
  title,
  body,
  url: 'https://github.com/org/repo/issues/' + key,
  author: { login: 'alice', name: 'Alice', avatarUrl: null },
  state: { category: 'open', name: 'Open' },
  createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:01:00Z',
  closedAt: null,
  assignees: [],
  labels: [],
  commentCount: 0,
  projectId: 'proj-1',
  projectTitle: 'Proj 1',
  comments: [],
  commentsCursor: null,
  events: [],
  linkedPullRequests: [],
  commentAudiences: false,
  writable: true,
  states: [],
  viewerPermissions: { comment: true, edit: true, labels: false, assignees: false, setState: false },
  capabilities: { comment: true, edit: true, labels: false, assignees: false, reactions: false, states: [] }
 });

 // Principal-less session (no sessionId/subject/userId/deviceId)
 const anonSession1 = { authenticated: true, permissions: ['orchestration:read', 'source-control:write'] };
 const anonSession2 = { authenticated: true, permissions: ['orchestration:read', 'source-control:write'] };
 let liveAccess = anonSession1;
 const conn = {
  ready: true,
  get sessionAccess() { return liveAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  supportsIssueLinkedThreads: () => false,
  supportsLinkedThreadRefreshes: () => false,
  workflowsEnabled: false,
  canScope: () => true,
  issueDetail: async (ref) => makeDetail(ref.key, 'Server Title #' + ref.key, 'Server Body #' + ref.key)
 };

 const panel = makeIssueDetailPanel(Panel, conn, { issueKey: '42' });
 await panel.loadDetail(false);
 assert.equal(panel.issueDraftKey(), '', 'principal-less session must not use shared retainedEditDrafts key');

 // 1. Open edit, modify title/body, collapse via toggleEditCard(), and re-expand via toggleEditCard()
 panel.toggleEditCard();
 assert.equal(panel.editingOpen, true);
 assert.equal(panel.editTitle, 'Server Title #42');

 panel.editTitle = 'Unsaved Local Title';
 panel.editBody = 'Unsaved Local Body';
 panel.persistEditDraft(panel.editTitle, panel.editBody);
 assert.deepEqual(panel.localEditDraft, { title: 'Unsaved Local Title', body: 'Unsaved Local Body' });
 assert.equal(retainedEditDrafts.size, 0, 'principal-less edit draft must stay instance-local, never in module retainedEditDrafts');

 // Collapse edit card
 panel.toggleEditCard();
 assert.equal(panel.editingOpen, false);
 assert.deepEqual(panel.localEditDraft, { title: 'Unsaved Local Title', body: 'Unsaved Local Body' });

 // Even a same-session background loadDetail(false) preserves localEditDraft
 await panel.loadDetail(false);
 assert.deepEqual(panel.localEditDraft, { title: 'Unsaved Local Title', body: 'Unsaved Local Body' });

 // Re-expand edit card on same issue & connection -> edited title & body restored via localEditDraft
 panel.toggleEditCard();
 assert.equal(panel.editingOpen, true);
 assert.equal(panel.editTitle, 'Unsaved Local Title', 're-expanding edit must preserve edited title via localEditDraft');
 assert.equal(panel.editBody, 'Unsaved Local Body', 're-expanding edit must preserve edited body via localEditDraft');

 // 2. Reauth (switch sessionAccess to new principal-less object ref) -> localEditDraft is wiped IMMEDIATELY
 liveAccess = anonSession2;
 panel.onRefreshTick();
 assert.equal(panel.localEditDraft, undefined, 'reauth to new principal-less sessionAccess must wipe localEditDraft immediately');
 assert.equal(panel.editingOpen, false);
 assert.equal(panel.editTitle, '');
 assert.equal(panel.editBody, '');
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.equal(panel.detail?.key, '42');
 panel.toggleEditCard();
 assert.equal(panel.editTitle, 'Server Title #42', 'new session must see server title, never prior session localEditDraft');

 // 3. Changing target issue -> localEditDraft is wiped IMMEDIATELY
 panel.editTitle = 'Temp Title Before Target Switch';
 panel.persistEditDraft(panel.editTitle, panel.editBody);
 assert.deepEqual(panel.localEditDraft, { title: 'Temp Title Before Target Switch', body: 'Server Body #42' });

 panel.issueKey = '43';
 panel.targetChanged();
 assert.equal(panel.localEditDraft, undefined, 'targetChanged() must wipe localEditDraft immediately');
 assert.equal(panel.editingOpen, false);
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.equal(panel.detail?.key, '43');
 panel.toggleEditCard();
 assert.equal(panel.editTitle, 'Server Title #43', 'new target issue must never inherit prior issue localEditDraft');
});

test('Batch 7B Round 5 P1 #1: selectCreateScope verifies original draft author and clears draft instead of rebinding Account A draft to Account B', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = {
  authenticated: true,
  sessionId: 'sess-r5-p1-1a',
  subject: 'user-a',
  permissions: ['orchestration:read', 'source-control:write']
 };
 const accessB = {
  authenticated: true,
  sessionId: 'sess-r5-p1-1b',
  subject: 'user-b',
  permissions: ['orchestration:read', 'source-control:write']
 };
 let liveAccess = accessA;
 const createdPayloads = [];
 const conn = {
  ready: true,
  get sessionAccess() { return liveAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   viewers: {},
   trackers: [{
    tracker: 'github',
    host: 'github.com',
    projectCount: 2,
    configured: true,
    detail: null,
    capabilities: { create: true, edit: true, comment: true, labels: true, assignees: true, reactions: true, templates: true, linkedPullRequests: true, events: true, search: true }
   }],
   entries: [],
   errors: [],
   nextCursors: {},
   scopes: [
    { projectId: 'proj-1', tracker: 'github', host: 'github.com', scope: 'org/repo-one' },
    { projectId: 'proj-2', tracker: 'github', host: 'github.com', scope: 'org/repo-two' }
   ]
  }),
  issueTemplates: async () => ({ templates: [], externalTemplates: [], blankIssuesEnabled: true }),
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false }),
  createIssue: async (req) => {
   createdPayloads.push(req);
   return { key: '99', displayKey: '#99', url: 'https://github.com/org/repo-two/issues/99' };
  }
 };

 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  projects: [
   { localId: 'loc-a', id: 'proj-1', label: 'Repo One' },
   { localId: 'loc-a', id: 'proj-2', label: 'Repo Two' }
  ],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });
 await panel.loadList(false);
 panel.openCreateSheet();
 await new Promise(setImmediate);
 assert.equal(panel.createScopeOptions.length, 2);
 const scope1Key = panel.createScopeOptions[0].key;
 const scope2Key = panel.createScopeOptions[1].key;
 assert.equal(panel.createSelectedScopeKey, scope1Key);

 // Account A writes title & body on scope 1
 panel.createTitle = 'Account A confidential draft';
 panel.createBody = 'Account A secret body';

 // Session switches to Account B BEFORE refresh tick runs, and user taps scope 2
 liveAccess = accessB;
 panel.selectCreateScope(scope2Key);
 await new Promise(setImmediate);

 assert.equal(panel.createTitle, '', 'selectCreateScope must clear Account A title when session changed');
 assert.equal(panel.createBody, '', 'selectCreateScope must clear Account A body when session changed');
 assert.equal(panel.canSubmitCreateIssue(), false, 'cleared draft must not be submittable');
 await panel.submitCreateIssue();
 assert.equal(createdPayloads.length, 0, 'Account A draft must never be submitted under Account B');
});

test('Batch 7B Round 5 P1 #2: openIssueEntry re-resolves from authorized cache and IssueDetailPanel verifies summary provenance at mount', async () => {
 const { Panel: ListPanel } = await buildIssuesPanelClass();
 const { Panel: DetailPanel } = await buildIssueDetailPanelClass();
 const accessA = {
  authenticated: true,
  sessionId: 'sess-r5-p1-2a',
  subject: 'user-a',
  permissions: ['orchestration:read']
 };
 const accessB = {
  authenticated: true,
  sessionId: 'sess-r5-p1-2b',
  subject: 'user-b',
  permissions: ['orchestration:read']
 };
 let liveAccess = accessA;
 const rowA = {
  tracker: 'github',
  host: 'github.com',
  scope: 'org/repo',
  key: '55',
  displayKey: '#55',
  title: 'Account A Secret Title',
  url: 'https://github.com/org/repo/issues/55',
  author: { login: 'alice', name: 'Alice', avatarUrl: null },
  state: { category: 'open', name: 'Open' },
  createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:01:00Z',
  closedAt: null,
  assignees: [],
  labels: [],
  commentCount: 0,
  projectId: 'proj-1',
  projectTitle: 'Proj 1',
  localId: 'loc-a',
  environmentId: 'env-a',
  environmentLabel: 'Mac A'
 };
 const conn = {
  ready: true,
  get sessionAccess() { return liveAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  supportsIssueLinkedThreads: () => false,
  supportsLinkedThreadRefreshes: () => false,
  workflowsEnabled: false,
  canScope: () => true,
  listIssues: async () => ({
   viewers: {},
   trackers: [],
   entries: [rowA],
   errors: [],
   nextCursors: {},
   scopes: [{ projectId: 'proj-1', tracker: 'github', host: 'github.com', scope: 'org/repo' }]
  }),
  issueDetail: async () => new Promise(() => {})
 };

 const listPanel = makeIssuesPanel(ListPanel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });
 await listPanel.loadList(false);
 assert.equal(listPanel.filteredEntries.length, 1);
 const capturedRowFromRender = listPanel.filteredEntries[0];

 // Case 1: Same Account A tap resolves verified cache + provenance
 listPanel.openIssueEntry(capturedRowFromRender);
 assert.equal(listPanel.selectedInitialSummary?.title, 'Account A Secret Title');
 assert.ok(listPanel.selectedInitialSummaryOwner !== undefined);
 const capturedOwnerA = listPanel.selectedInitialSummaryOwner;

 // Even if session switches to Account B between openIssueEntry() and IssueDetailPanel mount:
 // IssueDetailPanel double-verifies initialSummaryOwner and discards Account A summary!
 liveAccess = accessB;
 const detailMountedAfterSwitch = makeIssueDetailPanel(DetailPanel, conn, {
  projectId: 'proj-1',
  issueKey: '55',
  initialSummary: listPanel.selectedInitialSummary,
  initialSummaryOwner: capturedOwnerA
 });
 detailMountedAfterSwitch.applyInitialSummaryIfMatching();
 detailMountedAfterSwitch.syncViewState();
 assert.equal(detailMountedAfterSwitch.summary, undefined, 'IssueDetailPanel must discard summary whose provenance belongs to Account A');
 assert.notEqual(detailMountedAfterSwitch.displayTitleText, 'Account A Secret Title');

 // Case 2: Switch to Account B BEFORE clicking the stale row captured by Account A
 liveAccess = accessA;
 await listPanel.loadList(false);
 const staleCapturedRow = listPanel.filteredEntries[0];
 liveAccess = accessB;
 listPanel.openIssueEntry(staleCapturedRow);
 assert.equal(listPanel.selectedInitialSummary, undefined, 'openIssueEntry must discard stale captured row summary after session switch');
 assert.equal(listPanel.selectedInitialSummaryOwner, undefined);
 assert.equal(listPanel.selected?.title, '', 'shell selected entry must not carry Account A title');
});

test('Batch 7B Round 5 P2 #3: loadFilterCandidates re-runs searchFilterAssignees when query was typed before scopes arrived and server search is supported', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const access = {
  authenticated: true,
  sessionId: 'sess-r5-p2-3',
  subject: 'user-1',
  permissions: ['orchestration:read']
 };
 let resolveList;
 const candidateQueries = [];
 const conn = {
  ready: true,
  sessionAccess: access,
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: () => new Promise((r) => { resolveList = r; }),
  issueCandidates: async (_scopeRef, query) => {
   candidateQueries.push(query);
   if (query === 'bob') {
    return {
     labels: [],
     assignees: [{ id: 'u-bob', login: 'bob', name: 'Bob', avatarUrl: null }],
     assigneeSearch: true,
     truncated: false
    };
   }
   return {
    labels: [{ name: 'bug', color: 'ff0000', description: null }],
    assignees: [
     { id: 'u-alice', login: 'alice', name: 'Alice', avatarUrl: null },
     { id: 'u-bob', login: 'bob', name: 'Bob', avatarUrl: null }
    ],
    assigneeSearch: true,
    truncated: true
   };
  }
 };

 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });

 // 1. Start initial list load (still pending), open filter sheet, type 'bob' BEFORE scopes arrive
 const pendingList = panel.loadList(false);
 panel.openFilterSheet();
 panel.onFilterAssigneeSearchChange('bob');
 assert.deepEqual(candidateQueries, [], 'no candidate RPC before scopes exist');

 // 2. Initial list resolves with a valid scope -> query typed with zero captured scopes is NOT replayed to newly discovered scopes
 resolveList({
  viewers: {},
  trackers: [],
  entries: [],
  errors: [],
  nextCursors: {},
  scopes: [{ projectId: 'proj-1', tracker: 'github', host: 'github.com', scope: 'org/repo' }]
 });
 await pendingList;
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 await new Promise(setImmediate);

 assert.deepEqual(candidateQueries, [undefined], 'loadFilterCandidates must not replay a query typed before any project scope was captured');
 assert.equal(panel.filterAssigneeSearchQuery, '');
 assert.deepEqual(
  panel.filterCandidateLabels.map((l) => l.name),
  ['bug'],
  'loaded labels must be preserved after candidate load'
 );

 // 3. Typing after the scope is captured dispatches server search and preserves loaded labels
 panel.onFilterAssigneeSearchChange('bob');
 await new Promise((r) => setTimeout(r, 360));
 await new Promise(setImmediate);
 assert.deepEqual(candidateQueries, [undefined, 'bob']);
 assert.deepEqual(
  panel.filteredFilterAssignees.map((a) => a.login),
  ['bob'],
  'filtered assignees must show only server-matched bob, not alice + bob'
 );
 assert.deepEqual(
  panel.filterCandidateLabels.map((l) => l.name),
  ['bug'],
  'loaded labels must be preserved after follow-up assignee search'
 );
});

test('Batch 7B Round 6 P1: Load more after pre-tick account switch discards Account A cursor/cache, fetches page 1 for Account B, and cannot open Account A summary', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = {
  authenticated: true,
  sessionId: 'sess-r6-p1-a',
  subject: 'user-a',
  permissions: ['orchestration:read']
 };
 const accessB = {
  authenticated: true,
  sessionId: 'sess-r6-p1-b',
  subject: 'user-b',
  permissions: ['orchestration:read']
 };
 let liveAccess = accessA;
 const rowA = {
  tracker: 'github',
  host: 'github.com',
  scope: 'org/repo',
  key: '101',
  displayKey: '#101',
  title: 'Account A Confidential Issue',
  url: 'https://github.com/org/repo/issues/101',
  author: { login: 'alice', name: 'Alice', avatarUrl: null },
  state: { category: 'open', name: 'Open' },
  createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:01:00Z',
  closedAt: null,
  assignees: [],
  labels: [],
  commentCount: 0,
  projectId: 'proj-1',
  projectTitle: 'Proj 1'
 };
 const listCalls = [];
 const conn = {
  ready: true,
  get sessionAccess() { return liveAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async (req) => {
   listCalls.push({ sessionId: liveAccess.sessionId, cursors: req.cursors });
   if (liveAccess === accessA) {
    return {
     viewers: {},
     trackers: [],
     entries: [rowA],
     errors: [],
     nextCursors: { 'github.com org/repo': 'cursor-from-account-a' },
     scopes: [{ projectId: 'proj-1', tracker: 'github', host: 'github.com', scope: 'org/repo' }]
    };
   }
   return {
    viewers: {},
    trackers: [],
    entries: [],
    errors: [],
    nextCursors: {},
    scopes: [{ projectId: 'proj-1', tracker: 'github', host: 'github.com', scope: 'org/repo' }]
   };
  }
 };

 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });
 await panel.loadList(false);
 assert.equal(panel.filteredEntries.length, 1);
 assert.equal(panel.hasMorePages, true);
 const staleCapturedRowA = panel.filteredEntries[0];

 // Switch to Account B BEFORE next refresh tick, then user taps "Load more" (loadMore -> readListPage(true, false))
 liveAccess = accessB;
 await panel.loadMore();

 assert.equal(listCalls.length, 2);
 assert.equal(listCalls[1].sessionId, 'sess-r6-p1-b');
 assert.equal(listCalls[1].cursors, undefined, 'Account B must NEVER send Account A cursor; must fetch page 1');
 assert.equal(panel.filteredEntries.length, 0, 'Account A cached rows must NEVER be merged into Account B cache');

 // Trying to open the stale row captured from Account A must NOT recover Account A summary under Account B
 panel.openIssueEntry(staleCapturedRowA);
 assert.equal(panel.selectedInitialSummary, undefined, 'Account B must not open Account A cached summary');
 assert.equal(panel.selectedInitialSummaryOwner, undefined);
 assert.equal(panel.selected?.title, '');
});

test('Batch 7B Round 6 P2: Failed assignee search clears failed scope assignees, preserves labels, and surfaces filterCandidatesError', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const access = {
  authenticated: true,
  sessionId: 'sess-r6-p2',
  subject: 'user-1',
  permissions: ['orchestration:read']
 };
 let failSearch = false;
 const conn = {
  ready: true,
  sessionAccess: access,
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   viewers: {},
   trackers: [],
   entries: [],
   errors: [],
   nextCursors: {},
   scopes: [{ projectId: 'proj-1', tracker: 'github', host: 'github.com', scope: 'org/repo' }]
  }),
  issueCandidates: async (_scopeRef, query) => {
   if (query !== undefined && failSearch) {
    throw new Error('Request timed out');
   }
   return {
    labels: [{ name: 'urgent', color: 'ff0000', description: null }],
    assignees: [
     { id: 'u-alice', login: 'alice', name: 'Alice', avatarUrl: null },
     { id: 'u-bob', login: 'bob', name: 'Bob', avatarUrl: null }
    ],
    assigneeSearch: true,
    truncated: true
   };
  }
 };

 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });
 await panel.loadList(false);
 panel.openFilterSheet();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.deepEqual(panel.filteredFilterAssignees.map((a) => a.login), ['alice', 'bob']);
 assert.deepEqual(panel.filterCandidateLabels.map((l) => l.name), ['urgent']);

 // Now server search for 'bob' times out -> old candidates must NOT display as matches, labels preserved, error surfaced
 failSearch = true;
 panel.filterAssigneeSearchQuery = 'bob';
 await panel.searchFilterAssignees('bob');

 assert.deepEqual(panel.filteredFilterAssignees, [], 'failed assignee search must clear stale assignees for the failed scope');
 assert.deepEqual(panel.filterCandidateLabels.map((l) => l.name), ['urgent'], 'labels must still be preserved when assignee search fails');
 assert.ok(panel.filterCandidatesError.includes('Request timed out'), 'search error must be surfaced in filterCandidatesError');
});

test('Batch 7B Round 7 P1 #1: Revoking read permission on sole env and tapping Load more immediately clears list, cursors, and hasMorePages', async () => {
 const { Panel } = await buildIssuesPanelClass();
 let allowRead = true;
 const access = {
  authenticated: true,
  sessionId: 'sess-r7-p1-1',
  subject: 'user-a',
  permissions: ['orchestration:read']
 };
 const rowA = {
  tracker: 'github',
  host: 'github.com',
  scope: 'org/repo',
  key: '201',
  displayKey: '#201',
  title: 'Confidential A Issue',
  url: 'https://github.com/org/repo/issues/201',
  author: { login: 'alice', name: 'Alice', avatarUrl: null },
  state: { category: 'open', name: 'Open' },
  createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:01:00Z',
  closedAt: null,
  assignees: [],
  labels: [],
  commentCount: 0,
  projectId: 'proj-1',
  projectTitle: 'Proj 1'
 };
 const conn = {
  ready: true,
  get sessionAccess() { return access; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: (scope) => (scope === 'orchestration:read' ? allowRead : false),
  listIssues: async () => ({
   viewers: {},
   trackers: [],
   entries: [rowA],
   errors: [],
   nextCursors: { 'github.com org/repo': 'cursor-page-2' },
   scopes: [{ projectId: 'proj-1', tracker: 'github', host: 'github.com', scope: 'org/repo' }]
  })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });
 await panel.loadList(false);
 assert.equal(panel.filteredEntries.length, 1);
 assert.equal(panel.cursorsByTarget.size, 1);
 assert.equal(panel.hasMorePages, true);

 // Revoke read permission before next refresh tick, then user taps Load more
 allowRead = false;
 access.permissions = [];
 await panel.loadMore();

 assert.equal(panel.filteredEntries.length, 0, 'list must be cleared immediately when Load more sees zero authorized targets');
 assert.equal(panel.cursorsByTarget.size, 0, 'cursors must be cleared immediately on unauthorized Load more');
 assert.equal(panel.hasMorePages, false, 'hasMorePages must become false immediately on unauthorized Load more');
 assert.equal(panel.loading, false);
 assert.equal(panel.loadingMore, false);
});

test('Batch 7B Round 7 P1 #2: Switching to Account B and starting non-paginated loadList purges Account A titles BEFORE Account B RPC resolves', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = {
  authenticated: true,
  sessionId: 'sess-r7-p1-2-a',
  subject: 'user-a',
  permissions: ['orchestration:read']
 };
 const accessB = {
  authenticated: true,
  sessionId: 'sess-r7-p1-2-b',
  subject: 'user-b',
  permissions: ['orchestration:read']
 };
 let liveAccess = accessA;
 let resolveListB;
 const rowA = {
  tracker: 'github',
  host: 'github.com',
  scope: 'org/repo',
  key: '202',
  displayKey: '#202',
  title: 'Account A Secret Title',
  url: 'https://github.com/org/repo/issues/202',
  author: { login: 'alice', name: 'Alice', avatarUrl: null },
  state: { category: 'open', name: 'Open' },
  createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:01:00Z',
  closedAt: null,
  assignees: [],
  labels: [],
  commentCount: 0,
  projectId: 'proj-1',
  projectTitle: 'Proj 1'
 };
 const rowB = {
  ...rowA,
  key: '203',
  displayKey: '#203',
  title: 'Account B Public Issue',
  url: 'https://github.com/org/repo/issues/203'
 };
 const conn = {
  ready: true,
  get sessionAccess() { return liveAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => {
   if (liveAccess === accessA) {
    return {
     viewers: {},
     trackers: [],
     entries: [rowA],
     errors: [],
     nextCursors: {},
     scopes: [{ projectId: 'proj-1', tracker: 'github', host: 'github.com', scope: 'org/repo' }]
    };
   }
   return await new Promise((resolve) => { resolveListB = resolve; });
  }
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });
 await panel.loadList(false);
 assert.deepEqual(panel.filteredEntries.map((e) => e.title), ['Account A Secret Title']);

 // Switch to Account B before refresh tick, then trigger search / non-paginated loadList
 liveAccess = accessB;
 panel.query = 'issue';
 const pendingB = panel.loadList(false);
 await new Promise(setImmediate);

 assert.equal(typeof resolveListB, 'function', 'Account B listIssues RPC should be in flight');
 assert.equal(panel.loading, true, 'loading indicator should be active while Account B RPC is pending');
 assert.deepEqual(
  panel.filteredEntries,
  [],
  'Account A cached rows must be purged immediately BEFORE Account B RPC resolves'
 );

 resolveListB({
  viewers: {},
  trackers: [],
  entries: [rowB],
  errors: [],
  nextCursors: {},
  scopes: [{ projectId: 'proj-1', tracker: 'github', host: 'github.com', scope: 'org/repo' }]
 });
 await pendingB;
 assert.equal(panel.loading, false);
 assert.deepEqual(panel.filteredEntries.map((e) => e.title), ['Account B Public Issue']);
});

test('Batch 7B Round 7 P2 #1: Changing filter assignee query in server-search mode immediately invalidates in-flight search and clears stale candidates', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const access = {
  authenticated: true,
  sessionId: 'sess-r7-p2-1',
  subject: 'user-1',
  permissions: ['orchestration:read']
 };
 let resolveOldSearch;
 const queries = [];
 const conn = {
  ready: true,
  sessionAccess: access,
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   viewers: {},
   trackers: [],
   entries: [],
   errors: [],
   nextCursors: {},
   scopes: [{ projectId: 'proj-1', tracker: 'github', host: 'github.com', scope: 'org/repo' }]
  }),
  issueCandidates: async (_scopeRef, query) => {
   queries.push(query);
   if (query === undefined) {
    return {
     labels: [{ name: 'bug', color: 'ff0000', description: null }],
     assignees: [
      { id: 'u-alice', login: 'alice', name: 'Alice', avatarUrl: null },
      { id: 'u-bob', login: 'bob', name: 'Bob', avatarUrl: null }
     ],
     assigneeSearch: true,
     truncated: true
    };
   }
   if (query === 'a') {
    return await new Promise((resolve) => { resolveOldSearch = resolve; });
   }
   return {
    labels: [],
    assignees: [{ id: 'u-bob', login: 'bob', name: 'Bob', avatarUrl: null }],
    assigneeSearch: true,
    truncated: false
   };
  }
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });
 try {
  await panel.loadList(false);
  panel.openFilterSheet();
  await new Promise(setImmediate);
  await new Promise(setImmediate);
  assert.deepEqual(panel.filteredFilterAssignees.map((a) => a.login), ['alice', 'bob']);

  // Start an in-flight search for 'a'
  const oldSearch = panel.searchFilterAssignees('a');
  await new Promise(setImmediate);
  assert.equal(typeof resolveOldSearch, 'function');

  // User types 'bob' -> immediately invalidates old search and clears stale clickable assignees
  panel.onFilterAssigneeSearchChange('bob');
  assert.deepEqual(panel.filteredFilterAssignees, [], 'stale assignees must not remain clickable during debounce');
  assert.equal(panel.filterCandidatesLoading, true);

  // Even if old in-flight search resolves during debounce, it must be ignored
  resolveOldSearch({
   labels: [],
   assignees: [{ id: 'u-alice', login: 'alice', name: 'Alice', avatarUrl: null }],
   assigneeSearch: true,
   truncated: false
  });
  await oldSearch;
  assert.deepEqual(panel.filteredFilterAssignees, [], 'invalidated in-flight search must not commit stale candidates during debounce');

  // Calling rebuildFilterAssigneeRows while debounce is pending must also keep stale candidates hidden
  panel.rebuildFilterAssigneeRows();
  assert.deepEqual(panel.filteredFilterAssignees, []);

  // Wait for 300ms debounce to fire and commit 'bob'
  await new Promise((resolve) => setTimeout(resolve, 360));
  await new Promise(setImmediate);
  assert.deepEqual(queries, [undefined, 'a', 'bob']);
  assert.deepEqual(panel.filteredFilterAssignees.map((a) => a.login), ['bob']);
  assert.equal(panel.filterCandidatesLoading, false);
 } finally {
  panel.aboutToDisappear();
 }
});

test('Batch 7B Round 7 P2 #2: Initial loadFilterCandidates timeout preserves succeeded scope candidates and surfaces failed scope error', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const access = {
  authenticated: true,
  sessionId: 'sess-r7-p2-2',
  subject: 'user-1',
  permissions: ['orchestration:read']
 };
 let failAll = true;
 const conn = {
  ready: true,
  sessionAccess: access,
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   viewers: {},
   trackers: [],
   entries: [],
   errors: [],
   nextCursors: {},
   scopes: [
    { projectId: 'proj-ok', tracker: 'github', host: 'github.com', scope: 'org/ok' },
    { projectId: 'proj-slow', tracker: 'github', host: 'github.com', scope: 'org/slow' }
   ]
  }),
  issueCandidates: async (scopeRef) => {
   if (failAll || scopeRef.scope === 'org/slow') {
    throw new Error('Request timed out');
   }
   return {
    labels: [{ name: 'bug', color: 'ff0000', description: null }],
    assignees: [{ id: 'u-alice', login: 'alice', name: 'Alice', avatarUrl: null }],
    assigneeSearch: false,
    truncated: false
   };
  }
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });
 await panel.loadList(false);

 // 1. All scopes time out on initial filter open -> filterCandidatesError must surface instead of silent empty state
 panel.openFilterSheet();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.equal(panel.filterCandidateLabels.length, 0);
 assert.equal(panel.filterCandidatesLoading, false);
 assert.ok(
  panel.filterCandidatesError.includes('Request timed out'),
  'initial candidate timeout must surface error in filterCandidatesError'
 );

 // 2. Partial failure: one scope succeeds and one times out -> preserve succeeded scope candidates AND show error
 failAll = false;
 await panel.loadFilterCandidates();
 assert.deepEqual(
  panel.filterCandidateLabels.map((l) => l.name),
  ['bug'],
  'succeeded scope labels must be preserved when another scope times out'
 );
 assert.deepEqual(
  panel.filteredFilterAssignees.map((a) => a.login),
  ['alice'],
  'succeeded scope assignees must be preserved when another scope times out'
 );
 assert.ok(
  panel.filterCandidatesError.includes('Request timed out'),
  'failed scope timeout error must still be surfaced alongside succeeded scope candidates'
 );
});

test('Batch 7B Round 8 P1 #1: Create sheet (and filter sheet) debounced assignee search never sends Account A query to Account B after pre-tick account switch', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = {
  authenticated: true,
  sessionId: 'sess-r8-1-a',
  subject: 'user-a',
  permissions: ['orchestration:read', 'source-control:write']
 };
 const accessB = {
  authenticated: true,
  sessionId: 'sess-r8-1-b',
  subject: 'user-b',
  permissions: ['orchestration:read', 'source-control:write']
 };
 let liveAccess = accessA;
 const candidateCalls = [];
 const conn = {
  ready: true,
  get sessionAccess() { return liveAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   viewers: {},
   trackers: [{ tracker: 'github', host: 'github.com', configured: true, capabilities: { create: true, templates: true } }],
   entries: [],
   errors: [],
   nextCursors: {},
   scopes: [{ projectId: 'proj-a', tracker: 'github', host: 'github.com', scope: 'org/demo-a' }]
  }),
  issueTemplates: async () => ({ templates: [], externalTemplates: [], blankIssuesEnabled: true }),
  issueCandidates: async (scopeRef, query) => {
   candidateCalls.push({ sessionId: liveAccess.sessionId, scope: scopeRef.scope, query });
   return {
    labels: [],
    assignees: [{ id: 'u-a', login: 'alice', name: 'Alice', avatarUrl: null }],
    assigneeSearch: true,
    truncated: true
   };
  }
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  projects: [{ localId: 'loc-a', environmentId: 'env-a', environmentLabel: 'Mac A', id: 'proj-a', label: 'pa', workspaceRoot: '/pa' }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });
 try {
  await panel.loadList(false);
  panel.openCreateSheet();
  await new Promise(setImmediate);
  await new Promise(setImmediate);
  assert.equal(panel.createAssigneeServerSearch, true);
  const callsBeforeInput = candidateCalls.length;

  // Account A types a secret assignee query; switch to Account B BEFORE 300ms debounce expires and BEFORE refresh tick
  panel.onCreateAssigneeSearchChange('demo-query-a');
  liveAccess = accessB;
  await new Promise((resolve) => setTimeout(resolve, 360));
  await new Promise(setImmediate);

  assert.equal(
   candidateCalls.length,
   callsBeforeInput,
   'debounced create assignee search must abort with 0 RPCs when account switched before timer fired'
  );
  assert.equal(panel.createCandidatesLoading, false);

  // Also verify filter sheet debounced assignee search aborts cleanly across pre-tick account switch
  panel.closeCreateSheet();
  liveAccess = accessA;
  await panel.loadList(false);
  panel.openFilterSheet();
  await new Promise(setImmediate);
  await new Promise(setImmediate);
  assert.equal(panel.filterAssigneeServerSearch, true);
  const filterCallsBefore = candidateCalls.length;
  panel.onFilterAssigneeSearchChange('filter-secret-a');
  liveAccess = accessB;
  await new Promise((resolve) => setTimeout(resolve, 360));
  await new Promise(setImmediate);

  assert.equal(
   candidateCalls.length,
   filterCallsBefore,
   'debounced filter assignee search must abort with 0 RPCs when account switched before timer fired'
  );
  assert.equal(panel.filterCandidatesLoading, false);
 } finally {
  panel.aboutToDisappear();
 }
});

test('Batch 7B Round 8 P1 #2: Same user losing source-control:write preserves unsaved create draft while blocking submit, and restores cleanly when permission returns', async () => {
 const { Panel } = await buildIssuesPanelClass();
 let canWrite = true;
 const makeAccess = () => ({
  authenticated: true,
  sessionId: 'sess-r8-2',
  subject: 'alice',
  permissions: canWrite ? ['orchestration:read', 'source-control:write'] : ['orchestration:read']
 });
 let liveAccess = makeAccess();
 const createCalls = [];
 const conn = {
  ready: true,
  get sessionAccess() { return liveAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: (scope) => (scope === 'orchestration:read' ? true : scope === 'source-control:write' ? canWrite : false),
  listIssues: async () => ({
   viewers: {},
   trackers: [{ tracker: 'github', host: 'github.com', configured: true, capabilities: { create: true, templates: true } }],
   entries: [],
   errors: [],
   nextCursors: {},
   scopes: [{ projectId: 'proj-a', tracker: 'github', host: 'github.com', scope: 'org/demo-a' }]
  }),
  issueTemplates: async () => ({ templates: [], externalTemplates: [], blankIssuesEnabled: true }),
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false }),
  createIssue: async (req) => {
   createCalls.push(req);
   return { key: '501', displayKey: '#501', url: 'https://github.com/org/demo-a/issues/501' };
  }
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  projects: [{ localId: 'loc-a', environmentId: 'env-a', environmentLabel: 'Mac A', id: 'proj-a', label: 'pa', workspaceRoot: '/pa' }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });
 await panel.loadList(false);
 panel.openCreateSheet();
 await new Promise(setImmediate);
 panel.createTitle = 'Important Draft Title';
 panel.createBody = 'Detailed unsaved body';

 // Same user (same sessionId + subject + env) loses ONLY source-control:write
 canWrite = false;
 liveAccess = makeAccess();
 panel.onRefreshTick();
 await new Promise(setImmediate);

 assert.equal(panel.createTargetInvalid, true, 'losing write scope must mark target invalid');
 assert.equal(panel.createTitle, 'Important Draft Title', 'same user losing write scope must preserve unsaved title');
 assert.equal(panel.createBody, 'Detailed unsaved body', 'same user losing write scope must preserve unsaved body');
 assert.ok(panel.createPinnedTargetLabel.includes('org/demo-a'), 'same user keeps pinned target label while waiting for recovery');
 assert.equal(panel.canSubmitCreateIssue(), false);
 await panel.submitCreateIssue();
 assert.equal(createCalls.length, 0, 'submit must remain strictly blocked without source-control:write');

 // Same user regains source-control:write -> draft remains intact and becomes submittable again
 canWrite = true;
 liveAccess = makeAccess();
 panel.onRefreshTick();
 await new Promise(setImmediate);
 assert.equal(panel.createTargetInvalid, false);
 assert.equal(panel.createTitle, 'Important Draft Title');
 assert.equal(panel.createBody, 'Detailed unsaved body');
 assert.equal(panel.canSubmitCreateIssue(), true);
});

test('Batch 7B Round 8 P1 #3: Switching to Account B without access to Account A scope clears createPinnedTarget, createPinnedTargetLabel, and createSelectedScopeKey', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = {
  authenticated: true,
  sessionId: 'sess-r8-3-a',
  subject: 'user-a',
  permissions: ['orchestration:read', 'source-control:write']
 };
 const accessB = {
  authenticated: true,
  sessionId: 'sess-r8-3-b',
  subject: 'user-b',
  permissions: ['orchestration:read']
 };
 let liveAccess = accessA;
 const conn = {
  ready: true,
  get sessionAccess() { return liveAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: (scope) => liveAccess.permissions.includes(scope),
  listIssues: async () => ({
   viewers: {},
   trackers: [{ tracker: 'github', host: 'github.com', configured: true, capabilities: { create: true, templates: true } }],
   entries: [],
   errors: [],
   nextCursors: {},
   scopes: liveAccess === accessA
    ? [{ projectId: 'proj-a', tracker: 'github', host: 'github.com', scope: 'org/demo-a' }]
    : []
  }),
  issueTemplates: async () => ({ templates: [], externalTemplates: [], blankIssuesEnabled: true }),
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  projects: [{ localId: 'loc-a', environmentId: 'env-a', environmentLabel: 'Mac A', id: 'proj-a', label: 'pa', workspaceRoot: '/pa' }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });
 await panel.loadList(false);
 panel.openCreateSheet();
 await new Promise(setImmediate);
 panel.createTitle = 'Account A Private Title';
 panel.createBody = 'Account A Private Body';
 assert.ok(panel.createPinnedTargetLabel.includes('pa') && panel.createPinnedTargetLabel.includes('org/demo-a'));

 // Switch to Account B who has NO permission for Account A's project/repo, then refresh
 liveAccess = accessB;
 panel.onRefreshTick();
 await new Promise(setImmediate);
 await new Promise(setImmediate);

 assert.equal(panel.createTitle, '');
 assert.equal(panel.createBody, '');
 assert.equal(panel.createPinnedTarget, undefined, 'Account A pinned target must be cleared on switch to Account B');
 assert.equal(panel.createPinnedTargetLabel, '', 'Account A project/repo label must NEVER remain visible to Account B');
 assert.equal(panel.createSelectedScopeKey, '', 'Account A selected scope key must be cleared on switch to Account B');
 assert.equal(panel.canSubmitCreateIssue(), false);
});

test('Batch 7B Round 8 P1 #4: Multi-env partial failure errors are owned per target and purged BEFORE new account RPC resolves', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessOk = {
  authenticated: true,
  sessionId: 'sess-r8-4-ok',
  subject: 'user-ok',
  permissions: ['orchestration:read']
 };
 const accessFailA = {
  authenticated: true,
  sessionId: 'sess-r8-4-a',
  subject: 'user-a',
  permissions: ['orchestration:read']
 };
 const accessFailB = {
  authenticated: true,
  sessionId: 'sess-r8-4-b',
  subject: 'user-b',
  permissions: ['orchestration:read']
 };
 let liveAccessB = accessFailA;
 let resolveEnvBB;
 const rowOk = {
  tracker: 'github',
  host: 'github.com',
  scope: 'org/ok',
  key: '1',
  displayKey: '#1',
  title: 'Env A OK Issue',
  url: 'https://github.com/org/ok/issues/1',
  author: null,
  state: { category: 'open', name: 'Open' },
  createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:01:00Z',
  closedAt: null,
  assignees: [],
  labels: [],
  commentCount: 0,
  projectId: 'proj-ok',
  projectTitle: 'Proj OK'
 };
 const connA = {
  ready: true,
  sessionAccess: accessOk,
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   viewers: {},
   trackers: [],
   entries: [rowOk],
   errors: [],
   nextCursors: {},
   scopes: [{ projectId: 'proj-ok', tracker: 'github', host: 'github.com', scope: 'org/ok' }]
  })
 };
 const connB = {
  ready: true,
  get sessionAccess() { return liveAccessB; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-b',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => {
   if (liveAccessB === accessFailA) {
    throw new Error('Secret Project X diagnostic failure');
   }
   return await new Promise((resolve) => { resolveEnvBB = resolve; });
  }
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [
   { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false },
   { localId: 'loc-b', environmentId: 'env-b', label: 'Mac B', enabled: true, deleting: false }
  ],
  connection: connA,
  connectionFor: (lid) => (lid === 'loc-a' ? connA : lid === 'loc-b' ? connB : undefined)
 });

 await panel.loadList(false);
 assert.equal(panel.filteredEntries.length, 1);
 assert.equal(panel.partialErrors.length, 1);
 assert.ok(panel.partialErrors[0].includes('Secret Project X diagnostic failure'));
 assert.equal(panel.errorsByTarget.has('__fetch__'), false, 'errors must be stored per target, never under unowned __fetch__');

 // Switch failed env B from Account A to Account B, then trigger refresh with pending RPC
 liveAccessB = accessFailB;
 const pendingRefresh = panel.loadList(false);
 await new Promise(setImmediate);

 assert.equal(typeof resolveEnvBB, 'function', 'Account B listIssues RPC should be pending');
 assert.deepEqual(
  panel.partialErrors,
  [],
  'Account A partial failure error must be purged immediately BEFORE Account B RPC resolves'
 );

 resolveEnvBB({
  viewers: {},
  trackers: [],
  entries: [],
  errors: [],
  nextCursors: {},
  scopes: []
 });
 await pendingRefresh;
 assert.deepEqual(panel.partialErrors, []);
});

test('Batch 7B Round 8 P2 #5: IssueDetailPanel first assignee candidate load follows up with pre-typed query when server search is enabled and hides unfiltered first page', async () => {
 const { Panel } = await buildIssueDetailPanelClass();
 const access = {
  authenticated: true,
  sessionId: 'sess-r8-5',
  subject: 'user-1',
  permissions: ['orchestration:read', 'source-control:write']
 };
 let resolveFirst;
 let resolveBob;
 const candQueries = [];
 const detail = {
  tracker: 'github',
  host: 'github.com',
  scope: 'org/repo',
  key: '77',
  displayKey: '#77',
  title: 'Server search picker race',
  url: 'https://github.com/org/repo/issues/77',
  body: 'Body',
  author: null,
  state: { category: 'open', name: 'Open' },
  createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:01:00Z',
  closedAt: null,
  assignees: [],
  labels: [],
  commentCount: 0,
  comments: [],
  commentsCursor: null,
  events: [],
  reactions: [],
  linkedPullRequests: [],
  projectId: 'proj-1',
  projectTitle: 'Proj 1'
 };
 const conn = {
  ready: true,
  sessionAccess: access,
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  supportsIssueLinkedThreads: () => false,
  supportsLinkedThreadRefreshes: () => false,
  canScope: () => true,
  issueCandidates: async (_scopeRef, query) => {
   candQueries.push(query);
   if (query === undefined) {
    return await new Promise((resolve) => { resolveFirst = resolve; });
   }
   return await new Promise((resolve) => { resolveBob = resolve; });
  }
 };
 const panel = makeIssueDetailPanel(Panel, conn, {
  localId: 'loc-a',
  environmentId: 'env-a',
  projectId: 'proj-1',
  tracker: 'github',
  host: 'github.com',
  scope: 'org/repo',
  issueKey: '77',
  detail,
  activeAccess: {
   read: true,
   comment: true,
   edit: true,
   setState: true,
   labels: true,
   assignees: true,
   reactions: true,
   commentAudiences: false,
   linkedThreads: false
  }
 });
 try {
  // 1. Open assignee picker -> initial loadCandidates(undefined) is in flight (pickerAssigneeServerSearch still false)
  panel.openAssigneePicker();
  await new Promise(setImmediate);
  assert.equal(typeof resolveFirst, 'function');

  // 2. User types 'bob' BEFORE first candidate response returns
  panel.onPickerQueryChange('bob');
  assert.equal(panel.pickerQuery, 'bob');

  // 3. First candidate response arrives with assigneeSearch: true and unfiltered ['alice']
  resolveFirst({
   labels: [{ name: 'bug', color: 'ff0000', description: null }],
   assignees: [{ id: 'u-alice', login: 'alice', name: 'Alice', avatarUrl: null }],
   assigneeSearch: true,
   truncated: true
  });
  await new Promise(setImmediate);
  await new Promise(setImmediate);

  // Follow-up query 'bob' must be dispatched immediately AND unfiltered 'alice' must be hidden while loading
  assert.deepEqual(candQueries, [undefined, 'bob'], 'must immediately dispatch follow-up search for pre-typed query bob');
  assert.equal(typeof resolveBob, 'function');
  assert.deepEqual(panel.assigneeCandidateRows, [], 'unfiltered first-page alice must be hidden until bob search finishes');
  assert.equal(panel.pickerLoading, true);

  // 4. 'bob' search completes -> displays ONLY bob
  resolveBob({
   labels: [],
   assignees: [{ id: 'u-bob', login: 'bob', name: 'Bob', avatarUrl: null }],
   assigneeSearch: true,
   truncated: false
  });
  await new Promise(setImmediate);
  await new Promise(setImmediate);
  assert.deepEqual(panel.assigneeCandidateRows.map((r) => r.login), ['bob']);
  assert.equal(panel.pickerLoading, false);
 } finally {
  panel.aboutToDisappear();
 }
});

test('Batch 7B Round 9 P1 #1: Account A unsubmitted (and submitted) issue search query is never sent by Account B on refresh', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = {
  authenticated: true,
  sessionId: 'sess-r9-1-a',
  subject: 'user-a',
  permissions: ['orchestration:read']
 };
 const accessB = {
  authenticated: true,
  sessionId: 'sess-r9-1-b',
  subject: 'user-b',
  permissions: ['orchestration:read']
 };
 let liveAccess = accessA;
 const listCalls = [];
 const conn = {
  ready: true,
  get sessionAccess() { return liveAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async (req) => {
   listCalls.push({ sessionId: liveAccess.sessionId, query: req.query });
   return {
    viewers: {},
    trackers: [],
    entries: [],
    errors: [],
    nextCursors: {},
    scopes: [{ projectId: 'proj-1', tracker: 'github', host: 'github.com', scope: 'org/repo' }]
   };
  }
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });

 // 1. Initial load under Account A has no query
 await panel.loadList(false);
 assert.equal(listCalls.length, 1);
 assert.equal(listCalls[0].sessionId, 'sess-r9-1-a');
 assert.equal(listCalls[0].query, undefined);

 // 2. Account A types unsubmitted query without clicking Search -> background refresh under A still omits query
 panel.onSearchQueryChange('unsubmitted-A-only');
 assert.equal(panel.query, 'unsubmitted-A-only');
 assert.equal(panel.requestedQuery, '');
 await panel.loadList(false);
 assert.equal(listCalls.length, 2);
 assert.equal(listCalls[1].query, undefined, 'unsubmitted editing query must not be sent automatically before submit');

 // 3. Switch to Account B and trigger onRefreshTick -> Account B must clear A query and send NO query
 liveAccess = accessB;
 panel.onRefreshTick();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.equal(listCalls.length, 3);
 assert.equal(listCalls[2].sessionId, 'sess-r9-1-b');
 assert.equal(listCalls[2].query, undefined, 'Account B must NEVER send Account A unsubmitted query');
 assert.equal(panel.query, '');
 assert.equal(panel.requestedQuery, '');

 // 4. Account B submits a real search, then switches back to Account A -> Account A must also clear B submitted query
 panel.onSearchQueryChange('submitted-B-secret');
 panel.submitSearchQuery();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.equal(listCalls.length, 4);
 assert.equal(listCalls[3].sessionId, 'sess-r9-1-b');
 assert.equal(listCalls[3].query, 'submitted-B-secret');

 liveAccess = accessA;
 panel.onRefreshTick();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.equal(listCalls.length, 5);
 assert.equal(listCalls[4].sessionId, 'sess-r9-1-a');
 assert.equal(listCalls[4].query, undefined, 'Account A must NEVER send Account B previously submitted query');
 assert.equal(panel.query, '');
 assert.equal(panel.requestedQuery, '');
});

test('Batch 7B Round 9 P1 #2: Applying filter sheet clears assignee search query and reopening under Account B never sends Account A query', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = {
  authenticated: true,
  sessionId: 'sess-r9-2-a',
  subject: 'user-a',
  permissions: ['orchestration:read']
 };
 const accessB = {
  authenticated: true,
  sessionId: 'sess-r9-2-b',
  subject: 'user-b',
  permissions: ['orchestration:read']
 };
 let liveAccess = accessA;
 const candidateCalls = [];
 const conn = {
  ready: true,
  get sessionAccess() { return liveAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   viewers: {},
   trackers: [],
   entries: [],
   errors: [],
   nextCursors: {},
   scopes: [{ projectId: 'proj-1', tracker: 'github', host: 'github.com', scope: 'org/repo' }]
  }),
  issueCandidates: async (_scopeRef, query) => {
   candidateCalls.push({ sessionId: liveAccess.sessionId, query });
   return {
    labels: [],
    assignees: [{ id: 'u-1', login: 'alice', name: 'Alice', avatarUrl: null }],
    assigneeSearch: true,
    truncated: true
   };
  }
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });
 try {
  await panel.loadList(false);
  panel.openFilterSheet();
  await new Promise(setImmediate);
  await new Promise(setImmediate);
  assert.equal(panel.filterAssigneeServerSearch, true);

  // Account A types private contact and clicks Apply BEFORE 300ms debounce fires
  panel.onFilterAssigneeSearchChange('private-contact-A');
  panel.applyFilterSheet();
  assert.equal(panel.filterAssigneeSearchQuery, '', 'applyFilterSheet must clear transient assignee search query');
  await new Promise(setImmediate);
  await new Promise(setImmediate);

  // Switch to Account B, refresh, and reopen filter sheet -> only 1 unfiltered issueCandidates call for B, NEVER private-contact-A
  liveAccess = accessB;
  panel.onRefreshTick();
  await new Promise(setImmediate);
  await new Promise(setImmediate);
  const callsBeforeReopen = candidateCalls.length;
  panel.openFilterSheet();
  await new Promise(setImmediate);
  await new Promise(setImmediate);

  const bCalls = candidateCalls.slice(callsBeforeReopen);
  assert.deepEqual(
   bCalls,
   [{ sessionId: 'sess-r9-2-b', query: undefined }],
   'reopening filter sheet under Account B must issue only unfiltered load and never send Account A query'
  );
 } finally {
  panel.aboutToDisappear();
 }
});

test('Batch 7B Round 9 P1 #3: Keeping filter sheet open across account switch clears Account A filterCandidatesError diagnostic', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = {
  authenticated: true,
  sessionId: 'sess-r9-3-a',
  subject: 'user-a',
  permissions: ['orchestration:read']
 };
 const accessB = {
  authenticated: true,
  sessionId: 'sess-r9-3-b',
  subject: 'user-b',
  permissions: ['orchestration:read']
 };
 let liveAccess = accessA;
 let failSearch = false;
 const conn = {
  ready: true,
  get sessionAccess() { return liveAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   viewers: {},
   trackers: [],
   entries: [],
   errors: [],
   nextCursors: {},
   scopes: [{ projectId: 'proj-1', tracker: 'github', host: 'github.com', scope: 'org/private-a' }]
  }),
  issueCandidates: async (_scopeRef, query) => {
   if (query !== undefined && failSearch) {
    throw new Error('org/private-a lookup failed');
   }
   return {
    labels: [{ name: 'bug', color: 'ff0000', description: null }],
    assignees: [{ id: 'u-a', login: 'alice', name: 'Alice', avatarUrl: null }],
    assigneeSearch: true,
    truncated: true
   };
  }
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });
 await panel.loadList(false);
 panel.openFilterSheet();
 await new Promise(setImmediate);
 await new Promise(setImmediate);

 // Trigger diagnostic error containing private repo name under Account A
 failSearch = true;
 await panel.searchFilterAssignees('alice');
 assert.ok(panel.filterCandidatesError.includes('org/private-a lookup failed'));
 assert.equal(panel.filterSheetOpen, true);

 // Switch to Account B and refresh while filter sheet stays open -> Account A diagnostic must be cleared immediately
 liveAccess = accessB;
 panel.onRefreshTick();
 assert.equal(
  panel.filterCandidatesError,
  '',
  'Account A filterCandidatesError must be cleared immediately when account switches while filter sheet is open'
 );
});

test('Batch 7B Round 9 P1 #4: Revoking write-only preserves create draft and readable metadata, while revoking orchestration:read clears repo templates/candidates/errors and keeps draft', async () => {
 const { Panel } = await buildIssuesPanelClass();
 let canRead = true;
 let canWrite = true;
 const makeAccess = () => ({
  authenticated: true,
  sessionId: 'sess-r9-4',
  subject: 'alice',
  permissions: [
   ...(canRead ? ['orchestration:read'] : []),
   ...(canWrite ? ['source-control:write'] : [])
  ]
 });
 let liveAccess = makeAccess();
 const conn = {
  ready: true,
  get sessionAccess() { return liveAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: (scope) => (scope === 'orchestration:read' ? canRead : scope === 'source-control:write' ? canWrite : false),
  listIssues: async () => ({
   viewers: {},
   trackers: [{ tracker: 'github', host: 'github.com', configured: true, capabilities: { create: true, templates: true } }],
   entries: [],
   errors: [],
   nextCursors: {},
   scopes: [{ projectId: 'proj-a', tracker: 'github', host: 'github.com', scope: 'org/demo-a' }]
  }),
  issueTemplates: async () => ({
   templates: [{ key: 'tpl-a', name: 'A template', description: 'Secret tpl', title: '', body: 'Template body', labels: [], assignees: [] }],
   externalTemplates: [],
   blankIssuesEnabled: true
  }),
  issueCandidates: async () => ({
   labels: [{ name: 'internal-label', color: '112233', description: null }],
   assignees: [{ id: 'u-alice', login: 'alice', name: 'Alice', avatarUrl: null }],
   assigneeSearch: false,
   truncated: false
  })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  projects: [{ localId: 'loc-a', environmentId: 'env-a', environmentLabel: 'Mac A', id: 'proj-a', label: 'pa', workspaceRoot: '/pa' }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });
 await panel.loadList(false);
 panel.openCreateSheet();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 panel.createTitle = 'My Draft Title';
 panel.createBody = 'My Draft Body';
 assert.equal(panel.createTemplates.length, 1);
 assert.equal(panel.filteredCreateAssignees.length, 1);
 assert.equal(panel.createCandidateLabels.length, 1);

 // Step 1: Revoke ONLY source-control:write (orchestration:read still held, same sessionId)
 canWrite = false;
 liveAccess = makeAccess();
 panel.onRefreshTick();
 await new Promise(setImmediate);
 assert.equal(panel.createTargetInvalid, true);
 assert.equal(panel.createTitle, 'My Draft Title', 'write-only revocation must preserve user draft title');
 assert.equal(panel.createBody, 'My Draft Body', 'write-only revocation must preserve user draft body');
 assert.equal(panel.createTemplates.length, 1, 'write-only revocation may keep readable templates while orchestration:read is held');
 assert.equal(panel.filteredCreateAssignees.length, 1);

 // Step 2: Now ALSO revoke orchestration:read (same sessionId) -> must clear repo templates, candidates, diagnostics while preserving user draft
 canRead = false;
 liveAccess = makeAccess();
 panel.createTemplatesError = 'stale repo template error';
 panel.onRefreshTick();
 await new Promise(setImmediate);
 assert.equal(panel.createTargetInvalid, true);
 assert.equal(panel.createTitle, 'My Draft Title', 'revoking read must still preserve same-user typed title');
 assert.equal(panel.createBody, 'My Draft Body', 'revoking read must still preserve same-user typed body');
 assert.deepEqual(panel.createTemplates, [], 'revoking orchestration:read must clear loaded repo templates');
 assert.deepEqual(panel.createExternalTemplates, []);
 assert.deepEqual(panel.createCandidateLabels, [], 'revoking orchestration:read must clear loaded repo labels');
 assert.deepEqual(panel.createCandidateAssignees, [], 'revoking orchestration:read must clear loaded repo assignees');
 assert.deepEqual(panel.filteredCreateAssignees, [], 'revoking orchestration:read must clear visible repo assignees');
 assert.equal(panel.createTemplatesError, '', 'revoking orchestration:read must clear template diagnostics');
});

test('Batch 7B Round 9 P2 #5: Retrying Load more after a page-2 failure clears panel.error once the final page succeeds', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const access = {
  authenticated: true,
  sessionId: 'sess-r9-5',
  subject: 'user-1',
  permissions: ['orchestration:read']
 };
 const mkRow = (key, title) => ({
  tracker: 'github',
  host: 'github.com',
  scope: 'org/repo',
  key,
  displayKey: '#' + key,
  title,
  url: 'https://github.com/org/repo/issues/' + key,
  author: null,
  state: { category: 'open', name: 'Open' },
  createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:01:00Z',
  closedAt: null,
  assignees: [],
  labels: [],
  commentCount: 0,
  projectId: 'proj-1',
  projectTitle: 'Proj 1'
 });
 let page2Attempt = 0;
 const conn = {
  ready: true,
  sessionAccess: access,
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async (req) => {
   if (!req.cursors) {
    return {
     viewers: {},
     trackers: [],
     entries: [mkRow('1', 'Page 1 Issue')],
     errors: [],
     nextCursors: { 'github.com org/repo': 'cursor-p2' },
     scopes: [{ projectId: 'proj-1', tracker: 'github', host: 'github.com', scope: 'org/repo' }]
    };
   }
   page2Attempt += 1;
   if (page2Attempt === 1) {
    throw new Error('second page offline');
   }
   return {
    viewers: {},
    trackers: [],
    entries: [mkRow('2', 'Page 2 Issue')],
    errors: [],
    nextCursors: {},
    scopes: [{ projectId: 'proj-1', tracker: 'github', host: 'github.com', scope: 'org/repo' }]
   };
  }
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });

 await panel.loadList(false);
 assert.equal(panel.filteredEntries.length, 1);
 assert.equal(panel.hasMorePages, true);
 assert.equal(panel.error, '');

 // First Load more fails -> error surfaces, cursor stays retryable
 await panel.loadMore();
 assert.ok(panel.error.includes('second page offline'));
 assert.equal(panel.hasMorePages, true);

 // Second Load more succeeds with final page -> error MUST be cleared and all entries visible
 await panel.loadMore();
 assert.equal(panel.hasMorePages, false);
 assert.equal(panel.error, '', 'successful Load more retry must clear previous page-2 error');
 assert.deepEqual(panel.filteredEntries.map((e) => e.key), ['1', '2']);
});

test('Batch 7B Round 10 P1 #1: Submitted query is sent only to targets captured at submission (never to newly reconnecting Env B or after offline submit)', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = {
  authenticated: true,
  sessionId: 'sess-r10-1-a',
  subject: 'user-a',
  permissions: ['orchestration:read']
 };
 const accessB = {
  authenticated: true,
  sessionId: 'sess-r10-1-b',
  subject: 'user-b',
  permissions: ['orchestration:read']
 };
 let readyA = true;
 let readyB = false;
 const callsA = [];
 const callsB = [];
 const connA = {
  get ready() { return readyA; },
  sessionAccess: accessA,
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async (req) => {
   callsA.push(req.query);
   return { viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] };
  }
 };
 const connB = {
  get ready() { return readyB; },
  sessionAccess: accessB,
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-b',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async (req) => {
   callsB.push(req.query);
   return { viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] };
  }
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [
   { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false },
   { localId: 'loc-b', environmentId: 'env-b', label: 'Mac B', enabled: true, deleting: false }
  ],
  connection: connA,
  connectionFor: (lid) => (lid === 'loc-a' ? connA : lid === 'loc-b' ? connB : undefined)
 });

 // 1. Only Env A is online when user submits search query in "All environments"
 await panel.loadList(false);
 panel.onSearchQueryChange('secret-query-A');
 panel.submitSearchQuery();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.deepEqual(callsA, [undefined, 'secret-query-A']);
 assert.deepEqual(callsB, []);

 // 2. Env B reconnects under Account B -> refresh must NEVER send A's submitted query to Env B
 readyB = true;
 panel.onRefreshTick();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.equal(callsA[callsA.length - 1], 'secret-query-A');
 assert.deepEqual(callsB, [undefined], 'newly reconnected Env B must NEVER receive a query submitted while Env B was offline');

 // 3. Offline submission (empty owner list) must NEVER be sent when an environment later comes online
 readyA = false;
 readyB = false;
 panel.onRefreshTick();
 panel.onSearchQueryChange('offline-only-query');
 panel.submitSearchQuery();
 await new Promise(setImmediate);
 const callsBBeforeOnline = callsB.length;
 readyB = true;
 panel.onRefreshTick();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.equal(callsB.length, callsBBeforeOnline + 1);
 assert.equal(callsB[callsB.length - 1], undefined, 'query submitted while offline (empty owners) must NEVER be sent on reconnect');
 assert.equal(panel.query, '');
 assert.equal(panel.requestedQuery, '');
});

test('Batch 7B Round 10 P1 #2: Applied labelFilters and assigneeFilter (including filterBackup) are cleared on account switch and never sent by Account B or restored by Cancel', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = {
  authenticated: true,
  sessionId: 'sess-r10-2-a',
  subject: 'user-a',
  permissions: ['orchestration:read']
 };
 const accessB = {
  authenticated: true,
  sessionId: 'sess-r10-2-b',
  subject: 'user-b',
  permissions: ['orchestration:read']
 };
 let liveAccess = accessA;
 const listCalls = [];
 const conn = {
  ready: true,
  get sessionAccess() { return liveAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async (req) => {
   listCalls.push({ sessionId: liveAccess.sessionId, labels: req.labels, assignee: req.assignee });
   return {
    viewers: {},
    trackers: [],
    entries: [],
    errors: [],
    nextCursors: {},
    scopes: [{ projectId: 'proj-1', tracker: 'github', host: 'github.com', scope: 'org/repo' }]
   };
  },
  issueCandidates: async () => ({
   labels: [{ name: 'secret-label-a', color: 'ff0000', description: null }],
   assignees: [{ id: 'u-a', login: 'alice-secret', name: 'Alice', avatarUrl: null }],
   assigneeSearch: false,
   truncated: false
  })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });

 await panel.loadList(false);
 panel.openFilterSheet();
 await new Promise(setImmediate);
 panel.toggleFilterLabel('secret-label-a');
 panel.pickFilterAssignee({ id: 'u-a', login: 'alice-secret', name: 'Alice', avatarUrl: null });
 panel.applyFilterSheet();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.deepEqual(listCalls[listCalls.length - 1], {
  sessionId: 'sess-r10-2-a',
  labels: ['secret-label-a'],
  assignee: 'alice-secret'
 });

 // Open filter sheet so filterBackup ALSO captures A's applied labels/assignee, then switch to Account B
 panel.openFilterSheet();
 await new Promise(setImmediate);
 liveAccess = accessB;
 panel.onRefreshTick();
 await new Promise(setImmediate);
 await new Promise(setImmediate);

 const lastB = listCalls[listCalls.length - 1];
 assert.equal(lastB.sessionId, 'sess-r10-2-b');
 assert.equal(lastB.labels, undefined, 'Account B must NEVER send Account A labelFilters');
 assert.equal(lastB.assignee, undefined, 'Account B must NEVER send Account A assigneeFilter');
 assert.deepEqual(panel.labelFilters, []);
 assert.equal(panel.assigneeFilter, null);

 // Clicking Cancel must NEVER restore Account A's labels/assignee from filterBackup
 panel.cancelFilterSheet();
 assert.deepEqual(panel.labelFilters, [], 'Cancel must not restore Account A labelFilters from filterBackup');
 assert.equal(panel.assigneeFilter, null, 'Cancel must not restore Account A assigneeFilter from filterBackup');
});

test('Batch 7B Round 10 P1 #3: Open filter sheet clears Account A assignee search and saveViewName on account switch even when no list/candidate cache exists yet', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = {
  authenticated: true,
  sessionId: 'sess-r10-3-a',
  subject: 'user-a',
  permissions: ['orchestration:read']
 };
 const accessB = {
  authenticated: true,
  sessionId: 'sess-r10-3-b',
  subject: 'user-b',
  permissions: ['orchestration:read']
 };
 let liveAccess = accessA;
 let resolveFirstA;
 const conn = {
  ready: true,
  get sessionAccess() { return liveAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => {
   if (liveAccess === accessA) {
    return await new Promise((resolve) => { resolveFirstA = resolve; });
   }
   return {
    viewers: {},
    trackers: [],
    entries: [],
    errors: [],
    nextCursors: {},
    scopes: []
   };
  },
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: true, truncated: true })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });

 // Start initial loadList under A (pending -> ZERO cache exists yet!)
 const pendingA = panel.loadList(false);
 await new Promise(setImmediate);
 assert.equal(typeof resolveFirstA, 'function');

 // Open filter sheet and type both assignee search and saveViewName under A
 panel.openFilterSheet();
 panel.onFilterAssigneeSearchChange('private-assignee-A');
 panel.onSaveViewNameChange('Confidential A View');
 assert.equal(panel.filterAssigneeSearchQuery, 'private-assignee-A');
 assert.equal(panel.saveViewName, 'Confidential A View');

 // Switch to Account B before A's initial load finishes and trigger refresh -> both unsaved texts MUST clear immediately
 liveAccess = accessB;
 panel.onRefreshTick();
 await new Promise(setImmediate);
 assert.equal(panel.filterAssigneeSearchQuery, '', 'Account A unsaved assignee search must clear on account switch even with zero cache');
 assert.equal(panel.saveViewName, '', 'Account A unsaved saveViewName must clear on account switch');

 resolveFirstA({ viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] });
 await pendingA;
});

test('Batch 7B Round 10 P1 #4: Revoking orchestration:read hides repo pinned target label and clears previous createError while preserving user draft', async () => {
 const { Panel } = await buildIssuesPanelClass();
 let canRead = true;
 let canWrite = true;
 const makeAccess = () => ({
  authenticated: true,
  sessionId: 'sess-r10-4',
  subject: 'alice',
  permissions: [
   ...(canRead ? ['orchestration:read'] : []),
   ...(canWrite ? ['source-control:write'] : [])
  ]
 });
 let liveAccess = makeAccess();
 const conn = {
  ready: true,
  get sessionAccess() { return liveAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: (scope) => (scope === 'orchestration:read' ? canRead : scope === 'source-control:write' ? canWrite : false),
  listIssues: async () => ({
   viewers: {},
   trackers: [{ tracker: 'github', host: 'github.com', configured: true, capabilities: { create: true, templates: true } }],
   entries: [],
   errors: [],
   nextCursors: {},
   scopes: [{ projectId: 'proj-a', tracker: 'github', host: 'github.com', scope: 'org/secret-repo' }]
  }),
  issueTemplates: async () => ({ templates: [], externalTemplates: [], blankIssuesEnabled: true }),
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false }),
  createIssue: async () => {
   throw new Error('org/secret-repo requires signed commits');
  }
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  projects: [{ localId: 'loc-a', environmentId: 'env-a', environmentLabel: 'Mac A', id: 'proj-a', label: 'SecretProj', workspaceRoot: '/sec' }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });
 await panel.loadList(false);
 panel.openCreateSheet();
 await new Promise(setImmediate);
 panel.createTitle = 'Draft Title';
 panel.createBody = 'Draft Body';
 await panel.submitCreateIssue();
 assert.ok(panel.createError.includes('org/secret-repo requires signed commits'));
 assert.ok(panel.createPinnedTargetLabel.includes('org/secret-repo'));
 assert.equal(panel.createTargetReadable, true);

 // Revoke BOTH read and write for the same user -> generic banner (no repo label), createError cleared, draft preserved
 canRead = false;
 canWrite = false;
 liveAccess = makeAccess();
 panel.onRefreshTick();
 await new Promise(setImmediate);
 assert.equal(panel.createTargetInvalid, true);
 assert.equal(panel.createTargetReadable, false);
 assert.equal(panel.createPinnedTargetLabel, '', 'pinned repo target label must be hidden when orchestration:read is absent');
 assert.equal(panel.createError, '', 'previous repo-specific createError must be cleared when orchestration:read is revoked');
 assert.equal(panel.createTitle, 'Draft Title', 'same user typed title must remain intact');
 assert.equal(panel.createBody, 'Draft Body', 'same user typed body must remain intact');

 // Restore read+write for same user -> recovers target label and draft seamlessly
 canRead = true;
 canWrite = true;
 liveAccess = makeAccess();
 await panel.loadList(false);
 await new Promise(setImmediate);
 assert.equal(panel.createTargetInvalid, false);
 assert.equal(panel.createTargetReadable, true);
 assert.ok(panel.createPinnedTargetLabel.includes('org/secret-repo'));
 assert.equal(panel.createTitle, 'Draft Title');
 assert.equal(panel.createBody, 'Draft Body');
});

test('Batch 7B Round 10 P2 #5: Switching accounts while filter sheet stays open refreshes applied list scope and automatically loads Account B filter candidates', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = {
  authenticated: true,
  sessionId: 'sess-r10-5-a',
  subject: 'user-a',
  permissions: ['orchestration:read']
 };
 const accessB = {
  authenticated: true,
  sessionId: 'sess-r10-5-b',
  subject: 'user-b',
  permissions: ['orchestration:read']
 };
 let liveAccess = accessA;
 const conn = {
  ready: true,
  get sessionAccess() { return liveAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   viewers: {},
   trackers: [],
   entries: [],
   errors: [],
   nextCursors: {},
   scopes: liveAccess === accessA
    ? [{ projectId: 'proj-a', tracker: 'github', host: 'github.com', scope: 'org/repo-a' }]
    : [{ projectId: 'proj-b', tracker: 'github', host: 'github.com', scope: 'org/repo-b' }]
  }),
  issueCandidates: async (scopeRef) => {
   if (scopeRef.scope === 'org/repo-a') {
    return {
     labels: [{ name: 'label-a', color: 'ff0000', description: null }],
     assignees: [{ id: 'u-a', login: 'alice-a', name: 'Alice A', avatarUrl: null }],
     assigneeSearch: false,
     truncated: false
    };
   }
   return {
    labels: [{ name: 'label-b', color: '00ff00', description: null }],
    assignees: [{ id: 'u-b', login: 'bob-b', name: 'Bob B', avatarUrl: null }],
    assigneeSearch: false,
    truncated: false
   };
  }
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });

 await panel.loadList(false);
 panel.openFilterSheet();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.deepEqual(panel.filterCandidateLabels.map((l) => l.name), ['label-a']);
 assert.deepEqual(panel.filteredFilterAssignees.map((a) => a.login), ['alice-a']);

 // Switch to Account B while filter sheet stays open -> onRefreshTick refreshes scopes and auto-loads Account B candidates
 liveAccess = accessB;
 panel.onRefreshTick();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 await new Promise(setImmediate);

 assert.equal(panel.filterSheetOpen, true);
 assert.deepEqual(panel.filterCandidateLabels.map((l) => l.name), ['label-b'], 'Account B labels must load automatically inside the still-open filter sheet');
 assert.deepEqual(panel.filteredFilterAssignees.map((a) => a.login), ['bob-b'], 'Account B assignees must load automatically inside the still-open filter sheet');
});

test('Batch 7B Round 11 P1 #1: Editing search input without submitting preserves submittedQueryOwnerTargets so new Env B never receives old query-A on refresh', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = { authenticated: true, sessionId: 'sess-r11-1-a', subject: 'user-a', permissions: ['orchestration:read'] };
 const accessB = { authenticated: true, sessionId: 'sess-r11-1-b', subject: 'user-b', permissions: ['orchestration:read'] };
 let readyB = false;
 const callsA = [];
 const callsB = [];
 const connA = {
  ready: true,
  sessionAccess: accessA,
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async (req) => {
   callsA.push(req.query);
   return { viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] };
  }
 };
 const connB = {
  get ready() { return readyB; },
  sessionAccess: accessB,
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-b',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async (req) => {
   callsB.push(req.query);
   return { viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] };
  }
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [
   { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false },
   { localId: 'loc-b', environmentId: 'env-b', label: 'Mac B', enabled: true, deleting: false }
  ],
  connection: connA,
  connectionFor: (lid) => (lid === 'loc-a' ? connA : lid === 'loc-b' ? connB : undefined)
 });

 // 1. Submit query-A while only Env A is online
 await panel.loadList(false);
 panel.onSearchQueryChange('query-A');
 panel.submitSearchQuery();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.equal(callsA[callsA.length - 1], 'query-A');

 // 2. Env B comes online -> first refresh omits query for B
 readyB = true;
 panel.onRefreshTick();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.deepEqual(callsB, [undefined]);

 // 3. Edit search box WITHOUT submitting, then click Refresh -> B must STILL omit query-A!
 panel.onSearchQueryChange('new draft');
 await panel.loadList(true);
 assert.equal(callsA[callsA.length - 1], 'query-A');
 assert.deepEqual(callsB, [undefined, undefined], 'editing search draft must NEVER widen submitted query-A to Env B');
});

test('Batch 7B Round 11 P1 #2: Opening filter sheet and tapping Apply without modifying label-A does not widen label-A to newly reconnected Env B', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = { authenticated: true, sessionId: 'sess-r11-2-a', subject: 'user-a', permissions: ['orchestration:read'] };
 const accessB = { authenticated: true, sessionId: 'sess-r11-2-b', subject: 'user-b', permissions: ['orchestration:read'] };
 let readyB = false;
 const callsA = [];
 const callsB = [];
 const connA = {
  ready: true,
  sessionAccess: accessA,
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async (req) => {
   callsA.push({ labels: req.labels, assignee: req.assignee });
   return { viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] };
  },
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const connB = {
  get ready() { return readyB; },
  sessionAccess: accessB,
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-b',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async (req) => {
   callsB.push({ labels: req.labels, assignee: req.assignee });
   return { viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] };
  },
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [
   { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false },
   { localId: 'loc-b', environmentId: 'env-b', label: 'Mac B', enabled: true, deleting: false }
  ],
  connection: connA,
  connectionFor: (lid) => (lid === 'loc-a' ? connA : lid === 'loc-b' ? connB : undefined)
 });

 // 1. Apply label-A while only Env A is online
 await panel.loadList(false);
 panel.openFilterSheet();
 panel.toggleFilterLabel('label-A');
 panel.applyFilterSheet();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.deepEqual(callsA[callsA.length - 1].labels, ['label-A']);

 // 2. Env B reconnects, user opens filter sheet and clicks Apply with NO changes -> B must NOT receive label-A
 readyB = true;
 panel.onRefreshTick();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 panel.openFilterSheet();
 panel.applyFilterSheet();
 await new Promise(setImmediate);
 await new Promise(setImmediate);

 assert.deepEqual(callsA[callsA.length - 1].labels, ['label-A']);
 assert.equal(callsB[callsB.length - 1].labels, undefined, 'unmodified Apply must NEVER widen Env A label-A to newly connected Env B');
});

test('Batch 7B Round 11 P2 #3: Unfiltered entries from a newly reconnected server-search Env B are excluded from filteredEntries when query or label filters are active', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = { authenticated: true, sessionId: 'sess-r11-3-a', subject: 'user-a', permissions: ['orchestration:read'] };
 const accessB = { authenticated: true, sessionId: 'sess-r11-3-b', subject: 'user-b', permissions: ['orchestration:read'] };
 let readyB = false;
 const mkRow = (key, title, labels) => ({
  tracker: 'github',
  host: 'github.com',
  scope: 'org/repo',
  key,
  displayKey: '#' + key,
  title,
  url: 'https://github.com/org/repo/issues/' + key,
  author: null,
  state: { category: 'open', name: 'Open' },
  createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:01:00Z',
  closedAt: null,
  assignees: [],
  labels,
  commentCount: 0,
  projectId: 'proj-1',
  projectTitle: 'Proj 1'
 });
 const connA = {
  ready: true,
  sessionAccess: accessA,
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   viewers: {},
   trackers: [{ tracker: 'github', host: 'github.com', configured: true, capabilities: { search: true } }],
   entries: [mkRow('1', 'matching auth bug', [{ name: 'bug', color: 'ff0000' }])],
   errors: [],
   nextCursors: {},
   scopes: []
  })
 };
 const connB = {
  get ready() { return readyB; },
  sessionAccess: accessB,
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-b',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   viewers: {},
   trackers: [{ tracker: 'github', host: 'github.com', configured: true, capabilities: { search: true } }],
   entries: [mkRow('2', 'unrelated', [])],
   errors: [],
   nextCursors: { 'github.com org/repo': 'unfiltered-cursor-b' },
   scopes: []
  })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [
   { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false },
   { localId: 'loc-b', environmentId: 'env-b', label: 'Mac B', enabled: true, deleting: false }
  ],
  connection: connA,
  connectionFor: (lid) => (lid === 'loc-a' ? connA : lid === 'loc-b' ? connB : undefined)
 });

 // Apply query + label on Env A while B is offline
 await panel.loadList(false);
 panel.onSearchQueryChange('auth');
 panel.submitSearchQuery();
 await new Promise(setImmediate);
 panel.openFilterSheet();
 panel.toggleFilterLabel('bug');
 panel.applyFilterSheet();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.deepEqual(panel.filteredEntries.map((e) => e.title), ['matching auth bug']);

 // Bring Env B online (supports server search, omits query/labels on wire) -> B's unrelated row MUST NOT appear in filteredEntries
 readyB = true;
 panel.onRefreshTick();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.deepEqual(
  panel.filteredEntries.map((e) => e.title),
  ['matching auth bug'],
  'unfiltered entries from Env B must be excluded from filteredEntries while query/label filters are active'
 );
 assert.equal(panel.hasMorePages, false, 'unfiltered Env B cursor must not enable Load more while filtered');
});

test('Batch 7B Round 11 P2 #4: Resetting filters and then cancelling restores both labelFilters and their owners across subsequent onRefreshTick', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = { authenticated: true, sessionId: 'sess-r11-4-a', subject: 'user-a', permissions: ['orchestration:read'] };
 const conn = {
  ready: true,
  sessionAccess: accessA,
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   viewers: {},
   trackers: [],
   entries: [],
   errors: [],
   nextCursors: {},
   scopes: [{ projectId: 'proj-1', tracker: 'github', host: 'github.com', scope: 'org/repo' }]
  }),
  issueCandidates: async () => ({
   labels: [{ name: 'p1', color: 'ff0000', description: null }],
   assignees: [],
   assigneeSearch: false,
   truncated: false
  })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });

 await panel.loadList(false);
 panel.openFilterSheet();
 panel.toggleFilterLabel('p1');
 panel.applyFilterSheet();
 await new Promise(setImmediate);
 assert.deepEqual(panel.labelFilters, ['p1']);

 // Open filter sheet, tap Reset, then tap Cancel -> next onRefreshTick must KEEP ['p1']!
 panel.openFilterSheet();
 panel.resetAllFilters();
 assert.deepEqual(panel.labelFilters, []);
 panel.cancelFilterSheet();
 assert.deepEqual(panel.labelFilters, ['p1']);

 panel.onRefreshTick();
 await new Promise(setImmediate);
 assert.deepEqual(panel.labelFilters, ['p1'], 'same-account Reset + Cancel must preserve restored label owners across onRefreshTick');
});

test('Batch 7B Round 11 P2 #5: Same account switching project preserves newly selected labelFilters and previously submitted search query', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = { authenticated: true, sessionId: 'sess-r11-5-a', subject: 'user-a', permissions: ['orchestration:read'] };
 const listReqs = [];
 const conn = {
  ready: true,
  sessionAccess: accessA,
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async (req) => {
   listReqs.push({ projectId: req.projectId, labels: req.labels, query: req.query });
   return {
    viewers: {},
    trackers: [],
    entries: [],
    errors: [],
    nextCursors: {},
    scopes: [{ projectId: 'p', tracker: 'github', host: 'github.com', scope: 'org/p' }]
   };
  },
  issueCandidates: async () => ({
   labels: [{ name: 'proj-label', color: '00ff00', description: null }],
   assignees: [],
   assigneeSearch: false,
   truncated: false
  })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  projects: [{ localId: 'loc-a', environmentId: 'env-a', environmentLabel: 'Mac A', id: 'p', label: 'Project P', workspaceRoot: '/p' }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });

 // 1. Load all projects and submit a search query under same account
 await panel.loadList(false);
 panel.onSearchQueryChange('crash');
 panel.submitSearchQuery();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.equal(listReqs[listReqs.length - 1].query, 'crash');

 // 2. Open filter sheet, select project 'p' + label 'proj-label', and click Apply
 panel.openFilterSheet();
 assert.ok(panel.projectChoiceRows.length >= 1);
 panel.selectedProjectKey = panel.projectChoiceRows[0].key;
 panel.toggleFilterLabel('proj-label');
 panel.applyFilterSheet();
 await new Promise(setImmediate);
 await new Promise(setImmediate);

 const lastReq = listReqs[listReqs.length - 1];
 assert.equal(lastReq.projectId, 'p');
 assert.deepEqual(lastReq.labels, ['proj-label'], 'switching project under same account must keep newly selected label');
 assert.equal(lastReq.query, 'crash', 'switching project under same account must keep submitted search query');
 assert.deepEqual(panel.labelFilters, ['proj-label']);
 assert.equal(panel.requestedQuery, 'crash');
});

test('Batch 7B Round 12 P1 #1: Clicking Search after pre-tick account switch with pending initial load clears Account A draft query and aborts with 0 RPCs to Account B', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = { authenticated: true, sessionId: 'sess-r12-1-a', subject: 'user-a', permissions: ['orchestration:read'] };
 const accessB = { authenticated: true, sessionId: 'sess-r12-1-b', subject: 'user-b', permissions: ['orchestration:read'] };
 let liveAccess = accessA;
 let resolveFirstA;
 const bCalls = [];
 const conn = {
  ready: true,
  get sessionAccess() { return liveAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async (req) => {
   if (liveAccess === accessA) {
    return await new Promise((resolve) => { resolveFirstA = resolve; });
   }
   bCalls.push(req.query);
   return { viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] };
  }
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });

 // 1. Initial load under A is still pending (zero cache exists yet)
 const pendingA = panel.loadList(false);
 await new Promise(setImmediate);
 assert.equal(typeof resolveFirstA, 'function');

 // 2. A types draft-A, then switches to B BEFORE onRefreshTick, and taps Search
 panel.onSearchQueryChange('draft-A');
 liveAccess = accessB;
 panel.submitSearchQuery();
 await new Promise(setImmediate);
 await new Promise(setImmediate);

 assert.deepEqual(bCalls, [], 'submitSearchQuery must abort with 0 RPCs to Account B when draft owner switched');
 assert.equal(panel.query, '');
 assert.equal(panel.requestedQuery, '');

 resolveFirstA({ viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] });
 await pendingA;
});

test('Batch 7B Round 12 P2 #2: Excluded server-search Env B on same github.com host does not bypass local fallback filtering for Env A', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = { authenticated: true, sessionId: 'sess-r12-2-a', subject: 'user-a', permissions: ['orchestration:read'] };
 const accessB = { authenticated: true, sessionId: 'sess-r12-2-b', subject: 'user-b', permissions: ['orchestration:read'] };
 let readyB = false;
 const mkRow = (key, title) => ({
  tracker: 'github',
  host: 'github.com',
  scope: 'org/repo',
  key,
  displayKey: '#' + key,
  title,
  url: 'https://github.com/org/repo/issues/' + key,
  author: null,
  state: { category: 'open', name: 'Open' },
  createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:01:00Z',
  closedAt: null,
  assignees: [],
  labels: [],
  commentCount: 0,
  projectId: 'proj-1',
  projectTitle: 'Proj 1'
 });
 const connA = {
  ready: true,
  sessionAccess: accessA,
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   viewers: {},
   trackers: [{ tracker: 'github', host: 'github.com', configured: true, capabilities: { search: false } }],
   entries: [mkRow('1', 'needle hit A'), mkRow('2', 'unrelated A')],
   errors: [],
   nextCursors: {},
   scopes: []
  })
 };
 const connB = {
  get ready() { return readyB; },
  sessionAccess: accessB,
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-b',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   viewers: {},
   trackers: [{ tracker: 'github', host: 'github.com', configured: true, capabilities: { search: true } }],
   entries: [mkRow('3', 'unrelated B')],
   errors: [],
   nextCursors: {},
   scopes: []
  })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [
   { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false },
   { localId: 'loc-b', environmentId: 'env-b', label: 'Mac B', enabled: true, deleting: false }
  ],
  connection: connA,
  connectionFor: (lid) => (lid === 'loc-a' ? connA : lid === 'loc-b' ? connB : undefined)
 });

 await panel.loadList(false);
 panel.onSearchQueryChange('needle');
 panel.submitSearchQuery();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.deepEqual(panel.filteredEntries.map((e) => e.title), ['needle hit A']);

 // Env B comes online on same github.com with server search=true -> Env A must STILL apply its own local fallback filter!
 readyB = true;
 panel.onRefreshTick();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.deepEqual(
  panel.filteredEntries.map((e) => e.title),
  ['needle hit A'],
  'Env B github.com search capability must NEVER disable Env A local fallback filtering'
 );
});

test('Batch 7B Round 12 P2 #3: Unrelated Env B going offline preserves active query and labelFilters owned exclusively by online Env A', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = { authenticated: true, sessionId: 'sess-r12-3-a', subject: 'user-a', permissions: ['orchestration:read'] };
 const accessB = { authenticated: true, sessionId: 'sess-r12-3-b', subject: 'user-b', permissions: ['orchestration:read'] };
 let readyB = false;
 const callsA = [];
 const connA = {
  ready: true,
  sessionAccess: accessA,
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async (req) => {
   callsA.push({ query: req.query, labels: req.labels });
   return { viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] };
  },
  issueCandidates: async () => ({ labels: [{ name: 'bug', color: 'ff0000', description: null }], assignees: [], assigneeSearch: false, truncated: false })
 };
 const connB = {
  get ready() { return readyB; },
  sessionAccess: accessB,
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-b',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({ viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] }),
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [
   { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false },
   { localId: 'loc-b', environmentId: 'env-b', label: 'Mac B', enabled: true, deleting: false }
  ],
  connection: connA,
  connectionFor: (lid) => (lid === 'loc-a' ? connA : lid === 'loc-b' ? connB : undefined)
 });

 // 1. Only Env A is online -> submit query 'needle' and apply label 'bug' (owned ONLY by A)
 await panel.loadList(false);
 panel.onSearchQueryChange('needle');
 panel.submitSearchQuery();
 await new Promise(setImmediate);
 panel.openFilterSheet();
 panel.toggleFilterLabel('bug');
 panel.applyFilterSheet();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.equal(panel.requestedQuery, 'needle');
 assert.deepEqual(panel.labelFilters, ['bug']);

 // 2. Env B comes online and finishes list refresh
 readyB = true;
 panel.onRefreshTick();
 await new Promise(setImmediate);
 await new Promise(setImmediate);

 // 3. Unrelated Env B goes offline -> Env A's query & labelFilters MUST stay intact!
 readyB = false;
 panel.onRefreshTick();
 await new Promise(setImmediate);
 await new Promise(setImmediate);

 assert.equal(panel.requestedQuery, 'needle', 'unrelated Env B going offline must not clear Env A requestedQuery');
 assert.equal(panel.query, 'needle', 'unrelated Env B going offline must not clear Env A query');
 assert.deepEqual(panel.labelFilters, ['bug'], 'unrelated Env B going offline must not clear Env A labelFilters');
 assert.deepEqual(callsA[callsA.length - 1], { query: 'needle', labels: ['bug'] });
});

test('Batch 7B Round 13 P1 #1: Rejecting stale search edit or submit purges Account A cache before rebuild so hidden Account A titles never appear under Account B', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = { authenticated: true, sessionId: 'sess-r13-1-a', subject: 'user-a', permissions: ['orchestration:read'] };
 const accessB = { authenticated: true, sessionId: 'sess-r13-1-b', subject: 'user-b', permissions: ['orchestration:read'] };
 let liveAccess = accessA;
 const mkRow = (key, title) => ({
  tracker: 'github',
  host: 'github.com',
  scope: 'org/repo',
  key,
  displayKey: '#' + key,
  title,
  url: 'https://github.com/org/repo/issues/' + key,
  author: null,
  state: { category: 'open', name: 'Open' },
  createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:01:00Z',
  closedAt: null,
  assignees: [],
  labels: [],
  commentCount: 0,
  projectId: 'proj-1',
  projectTitle: 'Proj 1'
 });
 const conn = {
  ready: true,
  get sessionAccess() { return liveAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   viewers: {},
   trackers: [{ tracker: 'github', host: 'github.com', configured: true, capabilities: { search: false } }],
   entries: [mkRow('1', 'Account A Secret Payroll'), mkRow('2', 'Public Note')],
   errors: [],
   nextCursors: {},
   scopes: []
  })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });

 // 1. Account A loads local-search list and types a draft that hides 'Account A Secret Payroll'
 await panel.loadList(false);
 panel.onSearchQueryChange('Public');
 assert.deepEqual(panel.filteredEntries.map((e) => e.title), ['Public Note']);

 // 2. Switch to Account B BEFORE next refresh, then press Search -> MUST purge A's cache so hidden title NEVER appears!
 liveAccess = accessB;
 panel.submitSearchQuery();
 assert.equal(panel.query, '');
 assert.deepEqual(panel.filteredEntries, [], 'rejecting stale submit must purge Account A cache so hidden rows never become visible');

 // 3. Repeat for stale edit rejection path (onSearchQueryChange)
 liveAccess = accessA;
 await panel.loadList(false);
 panel.onSearchQueryChange('Public');
 assert.deepEqual(panel.filteredEntries.map((e) => e.title), ['Public Note']);
 liveAccess = accessB;
 panel.onSearchQueryChange('Public!');
 assert.equal(panel.query, '');
 assert.deepEqual(panel.filteredEntries, [], 'rejecting stale edit must purge Account A cache so hidden rows never become visible');
});

test('Batch 7B Round 13 P1 #2: Submitting an unchanged draft typed while only Env A was online preserves [A] owners and never sends it to newly online Env B', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = { authenticated: true, sessionId: 'sess-r13-2-a', subject: 'user-a', permissions: ['orchestration:read'] };
 const accessB = { authenticated: true, sessionId: 'sess-r13-2-b', subject: 'user-b', permissions: ['orchestration:read'] };
 let readyB = false;
 const callsA = [];
 const callsB = [];
 const connA = {
  ready: true,
  sessionAccess: accessA,
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async (req) => {
   callsA.push(req.query);
   return { viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] };
  }
 };
 const connB = {
  get ready() { return readyB; },
  sessionAccess: accessB,
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-b',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async (req) => {
   callsB.push(req.query);
   return { viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] };
  }
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [
   { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false },
   { localId: 'loc-b', environmentId: 'env-b', label: 'Mac B', enabled: true, deleting: false }
  ],
  connection: connA,
  connectionFor: (lid) => (lid === 'loc-a' ? connA : lid === 'loc-b' ? connB : undefined)
 });

 // Type draft while ONLY Env A is online
 await panel.loadList(false);
 panel.onSearchQueryChange('only-for-a');

 // Env B comes online BEFORE user presses Search -> submitting unchanged draft must keep [A] owners only
 readyB = true;
 panel.submitSearchQuery();
 await new Promise(setImmediate);
 await new Promise(setImmediate);

 assert.equal(callsA[callsA.length - 1], 'only-for-a');
 assert.deepEqual(callsB, [undefined], 'submitting unchanged draft authored under Env A must NOT widen recipients to Env B');
});

test('Batch 7B Round 13 P1 #3: Tapping a stale Account A label or assignee chip after pre-tick account switch is rejected and never sent by Account B', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = { authenticated: true, sessionId: 'sess-r13-3-a', subject: 'user-a', permissions: ['orchestration:read'] };
 const accessB = { authenticated: true, sessionId: 'sess-r13-3-b', subject: 'user-b', permissions: ['orchestration:read'] };
 let liveAccess = accessA;
 const bReqs = [];
 const conn = {
  ready: true,
  get sessionAccess() { return liveAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async (req) => {
   if (liveAccess === accessB) {
    bReqs.push({ labels: req.labels, assignee: req.assignee });
   }
   return {
    viewers: {},
    trackers: [],
    entries: [],
    errors: [],
    nextCursors: {},
    scopes: [{ projectId: 'proj-1', tracker: 'github', host: 'github.com', scope: 'org/repo' }]
   };
  },
  issueCandidates: async () => ({
   labels: [{ name: 'secret-label-a', color: 'ff0000', description: null }],
   assignees: [{ id: 'u-a', login: 'alice-secret', name: 'Alice A', avatarUrl: null }],
   assigneeSearch: false,
   truncated: false
  })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });

 await panel.loadList(false);
 panel.openFilterSheet();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.deepEqual(panel.filterCandidateLabels.map((l) => l.name), ['secret-label-a']);
 const staleAssignee = panel.filteredFilterAssignees[0];
 assert.equal(staleAssignee.login, 'alice-secret');

 // Switch to Account B BEFORE next refresh, then click stale Account A label chip, assignee chip, and Apply
 liveAccess = accessB;
 panel.toggleFilterLabel('secret-label-a');
 panel.pickFilterAssignee(staleAssignee);
 assert.deepEqual(panel.labelFilters, [], 'stale Account A label chip must be rejected after account switch');
 assert.equal(panel.assigneeFilter, null, 'stale Account A assignee chip must be rejected after account switch');

 panel.applyFilterSheet();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.equal(bReqs.length, 1);
 assert.equal(bReqs[0].labels, undefined);
 assert.equal(bReqs[0].assignee, undefined);
});

test('Batch 7B Round 13 P1 #4: Editing Account A assignee search text after pre-tick account switch clears it instead of rebinding and replaying under Account B', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = { authenticated: true, sessionId: 'sess-r13-4-a', subject: 'user-a', permissions: ['orchestration:read'] };
 const accessB = { authenticated: true, sessionId: 'sess-r13-4-b', subject: 'user-b', permissions: ['orchestration:read'] };
 let liveAccess = accessA;
 const bCandQueries = [];
 const conn = {
  ready: true,
  get sessionAccess() { return liveAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   viewers: {},
   trackers: [],
   entries: [],
   errors: [],
   nextCursors: {},
   scopes: [{ projectId: 'proj-1', tracker: 'github', host: 'github.com', scope: 'org/repo' }]
  }),
  issueCandidates: async (_scopeRef, query) => {
   if (liveAccess === accessB) {
    bCandQueries.push(query);
   }
   return {
    labels: [],
    assignees: [{ id: 'u-b', login: 'bob', name: 'Bob', avatarUrl: null }],
    assigneeSearch: true,
    truncated: true
   };
  }
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });
 try {
  // Open filter sheet under A and type A's assignee search
  panel.openFilterSheet();
  panel.onFilterAssigneeSearchChange('secret-contact-A');
  assert.equal(panel.filterAssigneeSearchQuery, 'secret-contact-A');

  // Switch to Account B BEFORE next refresh, then deliver next keystroke with A's text + new char
  liveAccess = accessB;
  panel.onFilterAssigneeSearchChange('secret-contact-A!');
  assert.equal(panel.filterAssigneeSearchQuery, '', 'editing stale Account A assignee search must clear it instead of rebinding to B');

  // Now B loads list & candidates with assigneeSearch: true -> B must ONLY send unfiltered undefined query, NEVER A's text!
  await panel.loadList(false);
  await new Promise(setImmediate);
  await new Promise(setImmediate);
  assert.deepEqual(bCandQueries, [undefined], 'Account B must NEVER replay Account A edited assignee search query');
 } finally {
  panel.aboutToDisappear();
 }
});

test('Batch 7B Round 14 P1 #1: Editing Env A assignee search after switching to All environments while candidate load is pending never sends Env A text to Env B', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = { authenticated: true, sessionId: 'sess-r14-1-a', subject: 'user-a', permissions: ['orchestration:read'] };
 const accessB = { authenticated: true, sessionId: 'sess-r14-1-b', subject: 'user-b', permissions: ['orchestration:read'] };
 const callsA = [];
 const callsB = [];
 let holdAllLoad = false;
 let resolveSlowB;
 const connA = {
  ready: true,
  sessionAccess: accessA,
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   viewers: {},
   trackers: [],
   entries: [],
   errors: [],
   nextCursors: {},
   scopes: [{ projectId: 'proj-a', tracker: 'github', host: 'github.com', scope: 'org/repo-a' }]
  }),
  issueCandidates: async (_scopeRef, query) => {
   callsA.push(query);
   return { labels: [], assignees: [{ id: 'u-a', login: 'alice-a', name: 'Alice A', avatarUrl: null }], assigneeSearch: true, truncated: true };
  }
 };
 const connB = {
  ready: true,
  sessionAccess: accessB,
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-b',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   viewers: {},
   trackers: [],
   entries: [],
   errors: [],
   nextCursors: {},
   scopes: [{ projectId: 'proj-b', tracker: 'github', host: 'github.com', scope: 'org/repo-b' }]
  }),
  issueCandidates: async (_scopeRef, query) => {
   callsB.push(query);
   if (holdAllLoad && query === undefined) {
    return await new Promise((resolve) => { resolveSlowB = resolve; });
   }
   return { labels: [], assignees: [{ id: 'u-b', login: 'bob-b', name: 'Bob B', avatarUrl: null }], assigneeSearch: true, truncated: true };
  }
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [
   { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false },
   { localId: 'loc-b', environmentId: 'env-b', label: 'Mac B', enabled: true, deleting: false }
  ],
  connection: connA,
  connectionFor: (lid) => (lid === 'loc-a' ? connA : lid === 'loc-b' ? connB : undefined)
 });
 try {
  await panel.loadList(false);
  panel.openFilterSheet();
  await new Promise(setImmediate);
  await new Promise(setImmediate);

  // Select Env A only and type 'private-A'
  panel.selectedEnvLocalId = 'loc-a';
  await panel.loadFilterCandidates();
  panel.onFilterAssigneeSearchChange('private-A');

  // Switch to "All environments" (slow candidate load pending) and type '!'
  holdAllLoad = true;
  panel.selectedEnvLocalId = '';
  const slowLoad = panel.loadFilterCandidates();
  await new Promise(setImmediate);
  const callsBBeforeEdit = callsB.length;
  panel.onFilterAssigneeSearchChange('private-A!');

  // Wait for 300ms debounce to fire while slowLoad is still pending -> ONLY Env A may receive 'private-A!', NEVER Env B!
  await new Promise((resolve) => setTimeout(resolve, 360));
  await new Promise(setImmediate);

  assert.equal(callsA[callsA.length - 1], 'private-A!');
  assert.equal(
   callsB.slice(callsBBeforeEdit).includes('private-A!'),
   false,
   'Env B must NEVER receive Env A private assignee search text'
  );
  if (resolveSlowB) {
   resolveSlowB({ labels: [], assignees: [], assigneeSearch: true, truncated: false });
  }
  await slowLoad;
 } finally {
  panel.aboutToDisappear();
 }
});

test('Batch 7B Round 14 P1 #2: Typing a fresh search under Account B before refresh never returns Account A cached issue titles', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = { authenticated: true, sessionId: 'sess-r14-2-a', subject: 'user-a', permissions: ['orchestration:read'] };
 const accessB = { authenticated: true, sessionId: 'sess-r14-2-b', subject: 'user-b', permissions: ['orchestration:read'] };
 let liveAccess = accessA;
 const rowA = {
  tracker: 'github',
  host: 'github.com',
  scope: 'org/repo',
  key: '1',
  displayKey: '#1',
  title: 'Account A Secret Payroll',
  url: 'https://github.com/org/repo/issues/1',
  author: null,
  state: { category: 'open', name: 'Open' },
  createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:01:00Z',
  closedAt: null,
  assignees: [],
  labels: [],
  commentCount: 0,
  projectId: 'proj-1',
  projectTitle: 'Proj 1'
 };
 const conn = {
  ready: true,
  get sessionAccess() { return liveAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   viewers: {},
   trackers: [{ tracker: 'github', host: 'github.com', configured: true, capabilities: { search: false } }],
   entries: [rowA],
   errors: [],
   nextCursors: {},
   scopes: []
  })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });

 await panel.loadList(false);
 assert.deepEqual(panel.filteredEntries.map((e) => e.title), ['Account A Secret Payroll']);

 // Switch to Account B with empty search, then type first keystroke 'Secret' before refresh
 liveAccess = accessB;
 panel.onSearchQueryChange('Secret');
 assert.deepEqual(
  panel.filteredEntries,
  [],
  'first keystroke under Account B must purge Account A cache and never return Account A cached titles'
 );
});

test('Batch 7B Round 14 P1 #3: Saving view or cancelling filter sheet after pre-tick account switch purges Account A cache and backup without restoring Account A draft or titles', async () => {
 const { Panel } = await buildIssuesPanelClass({
  saveIssueSavedView: async () => []
 });
 const accessA = { authenticated: true, sessionId: 'sess-r14-3-a', subject: 'user-a', permissions: ['orchestration:read'] };
 const accessB = { authenticated: true, sessionId: 'sess-r14-3-b', subject: 'user-b', permissions: ['orchestration:read'] };
 let liveAccess = accessA;
 const mkRow = (key, title) => ({
  tracker: 'github',
  host: 'github.com',
  scope: 'org/repo',
  key,
  displayKey: '#' + key,
  title,
  url: 'https://github.com/org/repo/issues/' + key,
  author: null,
  state: { category: 'open', name: 'Open' },
  createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:01:00Z',
  closedAt: null,
  assignees: [],
  labels: [],
  commentCount: 0,
  projectId: 'proj-1',
  projectTitle: 'Proj 1'
 });
 const conn = {
  ready: true,
  get sessionAccess() { return liveAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   viewers: {},
   trackers: [{ tracker: 'github', host: 'github.com', configured: true, capabilities: { search: false } }],
   entries: [mkRow('1', 'Account A Secret Payroll'), mkRow('2', 'Public Note')],
   errors: [],
   nextCursors: {},
   scopes: []
  })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });

 // Case A: Save view after pre-tick account switch must purge A's cache and never unhide Secret Payroll
 await panel.loadList(false);
 panel.onSearchQueryChange('Public');
 panel.openFilterSheet();
 liveAccess = accessB;
 await panel.saveCurrentAsView();
 assert.equal(panel.query, '');
 assert.deepEqual(panel.filteredEntries, [], 'saveCurrentAsView after account switch must purge Account A cache');

 // Case B: Cancel / Back after pre-tick account switch must NOT restore Account A's Public draft or rows
 liveAccess = accessA;
 await panel.loadList(false);
 panel.onSearchQueryChange('Public');
 panel.openFilterSheet();
 liveAccess = accessB;
 panel.cancelFilterSheet();
 assert.equal(panel.query, '', 'cancelFilterSheet must NOT restore Account A draft from filterBackup');
 assert.deepEqual(panel.filteredEntries, [], 'cancelFilterSheet must purge Account A cached rows');
});

test('Batch 7B Round 14 P1 #4: Clearing local assignee search under Account B before refresh never reveals Account A hidden contacts', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = { authenticated: true, sessionId: 'sess-r14-4-a', subject: 'user-a', permissions: ['orchestration:read'] };
 const accessB = { authenticated: true, sessionId: 'sess-r14-4-b', subject: 'user-b', permissions: ['orchestration:read'] };
 let liveAccess = accessA;
 const conn = {
  ready: true,
  get sessionAccess() { return liveAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   viewers: {},
   trackers: [],
   entries: [],
   errors: [],
   nextCursors: {},
   scopes: [{ projectId: 'proj-1', tracker: 'github', host: 'github.com', scope: 'org/repo' }]
  }),
  issueCandidates: async () => ({
   labels: [],
   assignees: [{ id: 'u-a', login: 'alice-secret', name: 'Alice A', avatarUrl: null }],
   assigneeSearch: false,
   truncated: false
  })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });

 await panel.loadList(false);
 panel.openFilterSheet();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.deepEqual(panel.filteredFilterAssignees.map((a) => a.login), ['alice-secret']);

 // Hide Alice A with non-matching local query 'zzz', switch to Account B, and clear the field
 panel.onFilterAssigneeSearchChange('zzz');
 assert.deepEqual(panel.filteredFilterAssignees, []);
 liveAccess = accessB;
 panel.onFilterAssigneeSearchChange('');
 assert.deepEqual(
  panel.filteredFilterAssignees,
  [],
  'clearing local assignee search under Account B must validate candidate ownership and never reveal Account A contacts'
 );
});

test('Batch 7B Round 14 Hardening: Pre-tick account switch before openFilterSheet purges Account A filters/cache and never backs them up', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = { authenticated: true, sessionId: 'sess-r14-h1-a', subject: 'user-a', permissions: ['orchestration:read'] };
 const accessB = { authenticated: true, sessionId: 'sess-r14-h1-b', subject: 'user-b', permissions: ['orchestration:read'] };
 let liveAccess = accessA;
 const conn = {
  ready: true,
  get sessionAccess() { return liveAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   viewers: {},
   trackers: [],
   entries: [{
    tracker: 'github',
    host: 'github.com',
    scope: 'org/repo',
    key: '10',
    displayKey: '#10',
    title: 'Secret A Issue',
    url: 'https://github.com/org/repo/issues/10',
    author: null,
    state: { category: 'open', name: 'Open' },
    createdAt: '2026-11-29T00:00:00Z',
    updatedAt: '2026-11-29T00:00:00Z',
    closedAt: null,
    assignees: [],
    labels: [{ name: 'priv-a', color: 'ff0000', description: null }],
    commentCount: 0,
    projectId: 'proj-1',
    projectTitle: 'Proj 1'
   }],
   errors: [],
   nextCursors: {},
   scopes: [{ projectId: 'proj-1', tracker: 'github', host: 'github.com', scope: 'org/repo' }]
  }),
  issueCandidates: async () => ({
   labels: [{ name: 'priv-a', color: 'ff0000', description: null }],
   assignees: [],
   assigneeSearch: false,
   truncated: false
  })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });

 await panel.loadList(false);
 panel.openFilterSheet();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 panel.toggleFilterLabel('priv-a');
 panel.applyFilterSheet();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.deepEqual(panel.labelFilters, ['priv-a']);

 // Switch to Account B BEFORE next refresh, then open filter sheet
 liveAccess = accessB;
 panel.openFilterSheet();
 assert.deepEqual(panel.labelFilters, [], 'openFilterSheet after account switch must purge Account A labels immediately');
 assert.deepEqual(panel.filteredEntries, [], 'openFilterSheet after account switch must purge Account A list cache immediately');
 assert.deepEqual(panel.filterBackup.labels, [], 'filterBackup must never capture Account A labels under Account B');
});

test('Batch 7B Round 14 Hardening: Create sheet pre-tick account switch purges candidates and draft on assignee search clear or chip click', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = { authenticated: true, sessionId: 'sess-r14-h2-a', subject: 'user-a', permissions: ['orchestration:read', 'source-control:write'] };
 const accessB = { authenticated: true, sessionId: 'sess-r14-h2-b', subject: 'user-b', permissions: ['orchestration:read', 'source-control:write'] };
 let liveAccess = accessA;
 const conn = {
  ready: true,
  get sessionAccess() { return liveAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   viewers: {},
   trackers: [{ tracker: 'github', host: 'github.com', label: 'GitHub', viewer: null, status: 'ok', message: null, capabilities: { create: true, templates: true, search: false } }],
   entries: [],
   errors: [],
   nextCursors: {},
   scopes: [{ projectId: 'proj-1', tracker: 'github', host: 'github.com', scope: 'org/repo' }]
  }),
  issueTemplates: async () => ({
   blankIssuesEnabled: true,
   templates: [{ key: 'tpl-a', name: 'Private A', title: 'Secret Tpl', body: 'Body A', labels: ['sec-a'], assignees: ['alice-a'] }],
   externalTemplates: []
  }),
  issueCandidates: async () => ({
   labels: [{ name: 'sec-a', color: 'ff0000', description: null }],
   assignees: [{ id: 'u-a', login: 'alice-a', name: 'Alice A', avatarUrl: null }],
   assigneeSearch: false,
   truncated: false
  })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined)
 });

 await panel.loadList(false);
 panel.openCreateSheet();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 panel.createTitle = 'Account A draft';
 panel.onCreateAssigneeSearchChange('zzz');
 assert.deepEqual(panel.filteredCreateAssignees, []);

 // Switch to Account B BEFORE next refresh, then clear create assignee search
 liveAccess = accessB;
 panel.onCreateAssigneeSearchChange('');
 assert.deepEqual(panel.filteredCreateAssignees, [], 'clearing create assignee search under Account B must never reveal Account A contacts');
 assert.equal(panel.createTitle, '', 'create draft must be purged when author switched before search edit');
});

test('Batch 7B Round 14 Hardening: IssueDetailPanel picker pre-tick account switch purges hidden contacts on query clear', async () => {
 const { Panel } = await buildIssueDetailPanelClass();
 const accessA = { authenticated: true, sessionId: 'sess-r14-h3-a', subject: 'user-a', permissions: ['orchestration:read', 'source-control:write'] };
 const accessB = { authenticated: true, sessionId: 'sess-r14-h3-b', subject: 'user-b', permissions: ['orchestration:read', 'source-control:write'] };
 let liveAccess = accessA;
 const detail = {
  tracker: 'github',
  host: 'github.com',
  scope: 'org/repo',
  key: '77',
  displayKey: '#77',
  title: 'Secret Detail A',
  body: 'Body',
  url: 'https://github.com/org/repo/issues/77',
  author: null,
  state: { category: 'open', name: 'Open' },
  createdAt: '2026-11-29T00:00:00Z',
  updatedAt: '2026-11-29T00:00:00Z',
  closedAt: null,
  assignees: [],
  labels: [],
  reactions: [],
  commentCount: 0,
  comments: [],
  commentsCursor: null,
  events: [],
  linkedPullRequests: [],
  canEdit: true,
  canComment: true,
  canSetState: true,
  canLabel: true,
  canAssign: true,
  canReact: true,
  commentAudiences: false,
  projectId: 'proj-1',
  projectTitle: 'Proj 1'
 };
 const conn = {
  ready: true,
  get sessionAccess() { return liveAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  supportsIssueLinkedThreads: () => false,
  supportsLinkedThreadRefreshes: () => false,
  canScope: () => true,
  issueCandidates: async () => ({
   labels: [{ name: 'priv-a', color: 'ff0000', description: null }],
   assignees: [{ id: 'u-a', login: 'alice-secret', name: 'Alice A', avatarUrl: null }],
   assigneeSearch: false,
   truncated: false
  })
 };
 const panel = makeIssueDetailPanel(Panel, conn, {
  localId: 'loc-a',
  environmentId: 'env-a',
  projectId: 'proj-1',
  tracker: 'github',
  host: 'github.com',
  scope: 'org/repo',
  issueKey: '77',
  detail,
  activeAccess: {
   read: true,
   comment: true,
   edit: true,
   setState: true,
   labels: true,
   assignees: true,
   reactions: true,
   commentAudiences: false,
   linkedThreads: false
  }
 });

 panel.openAssigneePicker();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.deepEqual(panel.assigneeCandidateRows.map((a) => a.login), ['alice-secret']);

 // Hide Alice A with non-matching local query, switch to Account B pre-tick, then clear query
 panel.onPickerQueryChange('zzz');
 assert.deepEqual(panel.assigneeCandidateRows, []);
 liveAccess = accessB;
 panel.onPickerQueryChange('');
 assert.deepEqual(panel.assigneeCandidateRows, [], 'clearing picker query under Account B must purge protected cache and never reveal Account A contacts');
 assert.equal(panel.pickerMode, '', 'picker must close on pre-tick account switch');
 assert.equal(panel.detail, undefined, 'Account A detail must be purged on pre-tick account switch');
});

test('Batch 7B Round 15 P1 #1: Saved views persist account/env ownership, hide from Account B on reopen, reject apply under B, and restrict multi-env replay to original owners', async () => {
 const savedStore = [];
 const { Panel } = await buildIssuesPanelClass({
  localIssueSavedViews: () => savedStore.slice(),
  saveIssueSavedView: async (v) => {
   const idx = savedStore.findIndex((x) => x.id === v.id);
   if (idx >= 0) savedStore[idx] = v;
   else savedStore.push(v);
   return savedStore.slice();
  }
 });
 const accessA = { authenticated: true, sessionId: 'sess-r15-1-a', subject: 'user-a', permissions: ['orchestration:read'] };
 const accessB = { authenticated: true, sessionId: 'sess-r15-1-b', subject: 'user-b', permissions: ['orchestration:read'] };
 const accessEnv2 = { authenticated: true, sessionId: 'sess-r15-1-c', subject: 'user-c', permissions: ['orchestration:read'] };
 let liveAccessA = accessA;
 let env2Ready = false;
 const bReqs = [];
 const env2Reqs = [];
 const connA = {
  ready: true,
  get sessionAccess() { return liveAccessA; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async (req) => {
   if (liveAccessA === accessB) bReqs.push(req);
   return {
    viewers: {},
    trackers: [],
    entries: [],
    errors: [],
    nextCursors: {},
    scopes: [{ projectId: 'proj-a', tracker: 'github', host: 'github.com', scope: 'org/a' }]
   };
  },
  issueCandidates: async () => ({
   labels: [{ name: 'priv-label-a', color: 'ff0000', description: null }],
   assignees: [{ id: 'u-a', login: 'alice-secret', name: 'Alice A', avatarUrl: null }],
   assigneeSearch: false,
   truncated: false
  })
 };
 const conn2 = {
  get ready() { return env2Ready; },
  sessionAccess: accessEnv2,
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-2',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async (req) => {
   env2Reqs.push(req);
   return { viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] };
  },
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const envs = [
  { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false },
  { localId: 'loc-2', environmentId: 'env-2', label: 'Mac 2', enabled: true, deleting: false }
 ];
 const makePanel = () => makeIssuesPanel(Panel, {
  environments: envs,
  savedViews: savedStore.slice(),
  connection: connA,
  connectionFor: (lid) => (lid === 'loc-a' ? connA : lid === 'loc-2' ? conn2 : undefined)
 });

 // 1. Account A saves a view with private query, label, and assignee while only loc-a is online
 const panelA = makePanel();
 await panelA.loadList(false);
 panelA.onSearchQueryChange('secret-query-A');
 panelA.openFilterSheet();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 panelA.toggleFilterLabel('priv-label-a');
 panelA.pickFilterAssignee({ id: 'u-a', login: 'alice-secret', name: 'Alice A', avatarUrl: null });
 panelA.onSaveViewNameChange('Private A View');
 await panelA.saveCurrentAsView();
 assert.equal(savedStore.length, 1);
 assert.equal(savedStore[0].owners?.length, 1);
 assert.equal(savedStore[0].queryOwners?.length, 1);
 assert.equal(savedStore[0].labelOwners?.find((e) => e.label === 'priv-label-a')?.owners?.length, 1);
 assert.equal(savedStore[0].assigneeOwners?.length, 1);

 // 2. Switch to Account B on the same device and reopen Issues (fresh panel instance)
 liveAccessA = accessB;
 const panelB = makePanel();
 panelB.syncViewState();
 assert.deepEqual(panelB.savedViewChips, [], 'Account B must NOT see Account A saved views');
 panelB.applySavedView(savedStore[0]);
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.deepEqual(bReqs, [], 'applySavedView under Account B must abort with 0 RPCs');
 assert.equal(panelB.query, '');
 assert.deepEqual(panelB.labelFilters, []);
 assert.equal(panelB.assigneeFilter, null);

 // 3. Account A returns while Env 2 is ALSO online -> view reappears for A, but sensitive fields ONLY go to loc-a, NEVER loc-2
 liveAccessA = accessA;
 env2Ready = true;
 const panelA2 = makePanel();
 panelA2.syncViewState();
 assert.equal(panelA2.savedViewChips.length, 1, 'Account A must see own saved view again');
 panelA2.applySavedView(savedStore[0]);
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.equal(env2Reqs.length, 1);
 assert.equal(env2Reqs[0].query, undefined, 'Env 2 must NEVER receive Account A saved query');
 assert.equal(env2Reqs[0].labels, undefined, 'Env 2 must NEVER receive Account A saved labels');
 assert.equal(env2Reqs[0].assignee, undefined, 'Env 2 must NEVER receive Account A saved assignee');
});

test('Batch 7B Round 15 P1 #2: Copy and external-link actions in IssueDetailPanel and IssuesPanel create sheet reject export after pre-tick account switch', async () => {
 const { Panel: DetailPanel } = await buildIssueDetailPanelClass();
 const { Panel: ListPanel } = await buildIssuesPanelClass();
 const accessA = { authenticated: true, sessionId: 'sess-r15-2-a', subject: 'user-a', permissions: ['orchestration:read', 'source-control:write'] };
 const accessB = { authenticated: true, sessionId: 'sess-r15-2-b', subject: 'user-b', permissions: ['orchestration:read', 'source-control:write'] };
 let liveAccess = accessA;
 const copied = [];
 const openedUrls = [];
 const detail = {
  tracker: 'github',
  host: 'github.com',
  scope: 'org/repo',
  key: '88',
  displayKey: '#88',
  title: 'Secret A Issue',
  body: '```txt\nPRIVATE_TOKEN_A\n```',
  url: 'https://github.com/org/repo/issues/88',
  author: null,
  state: { category: 'open', name: 'Open' },
  createdAt: '2026-11-29T00:00:00Z',
  updatedAt: '2026-11-29T00:00:00Z',
  closedAt: null,
  assignees: [],
  labels: [],
  reactions: [],
  commentCount: 0,
  comments: [],
  commentsCursor: null,
  events: [],
  linkedPullRequests: [],
  canEdit: true,
  canComment: true,
  canSetState: true,
  canLabel: true,
  canAssign: true,
  canReact: true,
  commentAudiences: false,
  projectId: 'proj-1',
  projectTitle: 'Proj 1'
 };
 const conn = {
  ready: true,
  get sessionAccess() { return liveAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  supportsIssueLinkedThreads: () => false,
  supportsLinkedThreadRefreshes: () => false,
  canScope: () => true,
  listIssues: async () => ({
   viewers: {},
   trackers: [{ tracker: 'github', host: 'github.com', label: 'GitHub', viewer: null, status: 'ok', message: null, capabilities: { create: true, templates: true, search: false } }],
   entries: [],
   errors: [],
   nextCursors: {},
   scopes: [{ projectId: 'proj-1', tracker: 'github', host: 'github.com', scope: 'org/repo' }]
  }),
  issueTemplates: async () => ({
   blankIssuesEnabled: false,
   templates: [],
   externalTemplates: [{ name: 'Private Form', about: 'Internal', url: 'https://internal.example/form-a' }]
  }),
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const detailPanel = makeIssueDetailPanel(DetailPanel, conn, {
  localId: 'loc-a',
  environmentId: 'env-a',
  projectId: 'proj-1',
  tracker: 'github',
  host: 'github.com',
  scope: 'org/repo',
  issueKey: '88',
  detail,
  safeWebUrl: detail.url,
  onCopy: (v) => copied.push(v),
  onOpenExternalLink: (u) => openedUrls.push(u)
 });
 const listPanel = makeIssuesPanel(ListPanel, {
  environments: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  connection: conn,
  connectionFor: (lid) => (lid === 'loc-a' ? conn : undefined),
  onOpenExternalLink: (u) => openedUrls.push(u)
 });
 await listPanel.loadList(false);
 listPanel.openCreateSheet();
 await new Promise(setImmediate);
 await new Promise(setImmediate);
 assert.equal(listPanel.createExternalTemplates.length, 1);

 // Switch to Account B BEFORE next refresh tick
 liveAccess = accessB;
 detailPanel.copyProtectedText('PRIVATE_TOKEN_A');
 detailPanel.copyProtectedText(detail.url);
 detailPanel.openProtectedExternalLink(detail.url);
 detailPanel.handleMarkdownLink('https://internal.example/doc-a');
 listPanel.openCreateExternalTemplateLink('https://internal.example/form-a');

 assert.deepEqual(copied, [], 'Account A text/URL must NOT be copied under Account B');
 assert.deepEqual(openedUrls, [], 'Account A detail/template URLs must NOT be opened under Account B');
 assert.equal(detailPanel.detail, undefined, 'detail cache must be purged on rejected export');
 assert.deepEqual(listPanel.createExternalTemplates, [], 'create external templates must be purged on rejected export');
});

test('Batch 7B Round 15 P1 #3: Linked-thread navigation rejects Account A thread ID on pre-tick row click and mid-select same-client account switch', async () => {
 // Part A: IssueDetailPanel.openLinkedThreadRow rejects pre-tick account switch
 const { Panel: DetailPanel } = await buildIssueDetailPanelClass();
 const accessA = { authenticated: true, sessionId: 'sess-r15-3-a', subject: 'user-a', permissions: ['orchestration:read'] };
 const accessB = { authenticated: true, sessionId: 'sess-r15-3-b', subject: 'user-b', permissions: ['orchestration:read'] };
 let liveAccess = accessA;
 const openedThreads = [];
 const detailConn = {
  ready: true,
  get sessionAccess() { return liveAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  supportsIssueLinkedThreads: () => true,
  supportsLinkedThreadRefreshes: () => false,
  canScope: () => true,
  issueLinkedThreads: async () => ({
   threads: [{ id: 'secret-thread-a', projectId: 'proj-1', title: 'Private Thread A', createdAt: '2026-11-29T00:00:00Z', updatedAt: '2026-11-29T00:00:00Z', archivedAt: null, settled: false }]
  })
 };
 const detailPanel = makeIssueDetailPanel(DetailPanel, detailConn, {
  localId: 'loc-a',
  environmentId: 'env-a',
  projectId: 'proj-1',
  tracker: 'github',
  host: 'github.com',
  scope: 'org/repo',
  issueKey: '99',
  onOpenThread: (lid, eid, tid) => openedThreads.push({ lid, eid, tid })
 });
 await detailPanel.loadLinkedThreads();
 assert.equal(detailPanel.linkedThreads.length, 1);

 liveAccess = accessB;
 detailPanel.openLinkedThreadRow('secret-thread-a');
 assert.deepEqual(openedThreads, [], 'pre-tick account switch must reject linked-thread row tap');

 // Part B: Index.openIssueLinkedThread aborts when same client/generation switches session while registry.select is pending
 const workflowsSource = (await readFile(new URL('../entry/src/main/ets/protocol/Workflows.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
 const workflowsMod = await import(data(compile(workflowsSource)));
 const issuesSource = (await readFile(new URL('../entry/src/main/ets/protocol/Issues.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
 const issuesMod = await import(data(compile(issuesSource)));
 const linkedThreadSource = (await readFile(new URL('../entry/src/main/ets/protocol/LinkedThread.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
 const linkedMod = await import(data(compile(linkedThreadSource)));
 const wireMod = await import(wireUrl);
 const projectsMod = await import(projectsUrl);

 const bindEnvMethod = source.slice(
  source.indexOf('  private bindEnvironment(): void'),
  source.indexOf('  private workspace(): WorkspaceActions')
 );
 const watchMethod = source.slice(
  source.indexOf('  private async watch('),
  source.indexOf('  private async send()')
 );
 const wfMethods = source.slice(
  source.indexOf('  private optionalRegistry()'),
  source.indexOf('  private hasEnabledEnvironment()')
 );
 const openScopedMethod = source.slice(
  source.indexOf('  private async openScopedThread('),
  source.indexOf('  private environmentOptions()')
 );
 const compiled = ts.transpileModule(
  'let client = initialClient;\n' +
  'const bindClient = (next) => { if (next) client = next; };\n' +
  'return class { ' + bindEnvMethod + '\n' + watchMethod + '\n' + wfMethods + '\n' + openScopedMethod + ' }',
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
 ).outputText;

 const watched = [];
 let navSession = accessA;
 const connA = {
  id: 'loc-a',
  ready: true,
  get sessionAccess() { return navSession; },
  workflowsEnabled: true,
  environmentLabel: 'Mac A',
  draftScope: '',
  connectionPending: false,
  reconnectPending: false,
  scratchWorkspaceRoot: '',
  shell: { liveSynced: true, hasSnapshot: true, threads: [], projects: [] },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  supports: () => false,
  linkedEnvironmentsEnabled: () => false,
  peerLinkNamesSnapshot: () => [],
  peerLinkLabel: () => '',
  watch: async (tid) => { watched.push({ sessionId: navSession.sessionId, tid }); }
 };
 const Page = new Function(
  'initialClient',
  'applyWorkflowRunsUpdate',
  'isWorkflowAccessDeniedOrDisabledError',
  'isWorkflowDisabledError',
  'workflowNeedsYouCount',
  'parseWorkflowCounts',
  'workflowReferenceIssue',
  'workflowReferencePullRequest',
  'workflowReferenceThreadId',
  'workflowSafeWebUrl',
  'isGitHostIssueTracker',
  'isIssueAuthorizationError',
  'isIssueUnavailableError',
  'issueSafeWebUrl',
  'issueSessionIdentityKey',
  'issueSessionPrincipalKey',
  'optionalRecord',
  'buildScopedProjects',
  'buildScopedThreads',
  'emptyWorkMap',
  'emptyFloatingCapsule',
  'emptyLiveThinkingRow',
  compiled
 )(
  connA,
  workflowsMod.applyWorkflowRunsUpdate,
  workflowsMod.isWorkflowAccessDeniedOrDisabledError,
  workflowsMod.isWorkflowDisabledError,
  workflowsMod.workflowNeedsYouCount,
  workflowsMod.parseWorkflowCounts,
  workflowsMod.workflowReferenceIssue,
  workflowsMod.workflowReferencePullRequest,
  workflowsMod.workflowReferenceThreadId,
  workflowsMod.workflowSafeWebUrl,
  issuesMod.isGitHostIssueTracker,
  issuesMod.isIssueAuthorizationError,
  issuesMod.isIssueUnavailableError,
  issuesMod.issueSafeWebUrl,
  issuesMod.issueSessionIdentityKey,
  issuesMod.issueSessionPrincipalKey,
  wireMod.optionalRecord,
  projectsMod.buildScopedProjects,
  projectsMod.buildScopedThreads,
  () => ({}),
  () => ({ visible: false }),
  () => ({ visible: false })
 );

 let resolveSelect;
 const clients = new Map([['loc-a', connA]]);
 const registry = {
  clients,
  activeId: 'loc-a',
  active: () => connA,
  entries: () => [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  select: async () => await new Promise((resolve) => { resolveSelect = resolve; })
 };
 const page = Object.assign(new Page(), {
  alive: true,
  busy: false,
  page: 'home-issues',
  selectedLocalId: 'loc-a',
  projectId: 'proj-1',
  threadId: '',
  draftMode: false,
  renderedThreadKey: '',
  scopedThreads: [],
  scopedProjects: [],
  environmentEntries: [{ localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false }],
  textDrafts: new Map(),
  contextDrafts: new Map(),
  prompt: '',
  draftContext: [],
  issueNavEpoch: 0,
  workflowNavEpoch: 0,
  issueRevision: 0,
  preservePageDuringEnvSelectDepth: 0,
  panelOpen: false,
  showTools: false,
  sideThreadReturnStack: [],
  source: { update: () => {}, updateWithDelta: () => ({ kind: 'replace', prependedCount: 0 }) },
  picker: { canRetry: () => false },
  optionalRegistry: () => registry,
  registry: () => registry,
  draftKey: () => 'dk',
  clearInlineMention: () => {},
  persistDraft: async () => {},
  ensureBrowserPreviewWatch: () => {},
  refreshFloatingCapsule: () => {},
  resolveActiveModel: () => {},
  currentWorkspace: () => '',
  rememberProject: () => {},
  incomingPairing: () => {},
  syncHomeConnectionState: () => {},
  rebuildWorkspace: () => {},
  syncWorkflowsLifecycle: () => {}
 });

 const navPromise = page.openIssueLinkedThread('loc-a', 'env-a', 'secret-thread-a', 'home-issues');
 await new Promise(setImmediate);
 assert.equal(typeof resolveSelect, 'function');
 // Switch session from Account A to Account B on the SAME client and generation while select is pending
 navSession = accessB;
 resolveSelect();
 await navPromise;

 assert.deepEqual(watched, [], 'client.watch must NEVER be called under Account B with Account A thread ID');
 assert.equal(page.page, 'home-issues', 'page must NOT navigate to chat after mid-select account switch');
 assert.equal(page.threadId, '', 'threadId must remain unset after mid-select account switch');
});

test('Batch 7B Round 15 P1 #4: IssueTrackerSettingsPanel blocks expanding project bindings and hides scopes after pre-sync account switch or read revocation', async () => {
 const { Panel } = await buildIssueTrackerSettingsPanelClass();
 const accessA = {
  authenticated: true,
  sessionId: 'sess-r15-4-a',
  subject: 'user-a',
  permissions: ['orchestration:read', 'settings:write']
 };
 const accessB = {
  authenticated: true,
  sessionId: 'sess-r15-4-b',
  subject: 'user-b',
  permissions: ['orchestration:read', 'settings:write']
 };
 let liveAccess = accessA;
 let canReadNow = true;
 const openedHelp = [];
 const conn = {
  ready: true,
  get sessionAccess() { return liveAccess; },
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  supportsIssueTrackerAccounts: () => true,
  canScope: (scope) => (scope === 'orchestration:read' ? canReadNow : true),
  refreshSessionAccess: async () => {},
  listIssueTrackers: async () => ({
   trackers: [{
    tracker: 'linear',
    displayName: 'Linear',
    accountId: 'acc-a',
    connected: true,
    workspace: 'Secret Workspace A',
    account: 'Secret Account A',
    credential: { label: 'API Key', helpUrl: 'https://linear.app/settings/api', fields: [] },
    fields: {},
    scopes: [{ key: 'SEC', name: 'Secret Team A' }]
   }],
   accounts: [],
   bindings: {},
   accountBindings: { 'proj-1': { tracker: 'linear', accountId: 'acc-a', scope: 'SEC' } }
  })
 };
 const entryA = { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false };
 const panel = makeIssueTrackerSettingsPanel(Panel, {
  environments: [entryA],
  projects: [{ localId: 'loc-a', environmentId: 'env-a', id: 'proj-1', label: 'Proj 1', workspaceRoot: '/p1' }],
  connectionFor: (id) => (id === 'loc-a' ? conn : undefined),
  onOpenExternalLink: (u) => openedHelp.push(u)
 });

 await panel.refreshAll();
 const tracker = panel.envSnapshots[0].list.trackers[0];
 panel.openTrackerDetail('loc-a', tracker, false);
 assert.equal(panel.detailEnvCanRead(), true);
 assert.deepEqual(panel.detailScopeOptionsFor('proj-1').map((s) => s.key), ['SEC']);
 assert.equal(panel.expandedProjectId, '');

 // Switch to Account B BEFORE environment-change handler runs
 liveAccess = accessB;
 assert.equal(panel.detailEnvCanRead(), false, 'detailEnvCanRead must check live session owner');
 assert.deepEqual(panel.detailScopeOptionsFor('proj-1'), [], 'detailScopeOptionsFor must not expose Account A scopes under Account B');
 panel.toggleExpandedProject('proj-1');
 assert.equal(panel.expandedProjectId, '', 'expanding collapsed project after account switch must be blocked');
 panel.openCredentialHelpLink('https://linear.app/settings/api');
 assert.deepEqual(openedHelp, [], 'credential help link must not open after account switch');

 // Same test for read-permission revocation on Account A
 liveAccess = accessA;
 canReadNow = true;
 await panel.refreshAll();
 panel.openTrackerDetail('loc-a', panel.envSnapshots[0].list.trackers[0], false);
 canReadNow = false;
 assert.equal(panel.detailEnvCanRead(), false, 'detailEnvCanRead must return false when read permission is revoked');
 assert.deepEqual(panel.detailScopeOptionsFor('proj-1'), [], 'scopes must be hidden immediately when read permission is revoked');
 panel.toggleExpandedProject('proj-1');
 assert.equal(panel.expandedProjectId, '', 'expanding collapsed project after read revocation must be blocked');
});

test('Batch 7B Round 15 P2 #5: Switching from Env A to All environments with active assignee search hides Env B pre-cached unsearched contacts while reload is pending', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const accessA = { authenticated: true, sessionId: 'sess-r15-5-a', subject: 'user-a', permissions: ['orchestration:read'] };
 const accessB = { authenticated: true, sessionId: 'sess-r15-5-b', subject: 'user-b', permissions: ['orchestration:read'] };
 let slowReloadB = false;
 let resolveReloadB;
 const connA = {
  ready: true,
  sessionAccess: accessA,
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-a',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   viewers: {},
   trackers: [],
   entries: [],
   errors: [],
   nextCursors: {},
   scopes: [{ projectId: 'proj-a', tracker: 'github', host: 'github.com', scope: 'org/a' }]
  }),
  issueCandidates: async (_scopeRef, query) => ({
   labels: [{ name: 'lbl-a', color: 'ff0000', description: null }],
   assignees: query === 'alice-query'
    ? [{ id: 'u-a', login: 'alice-a', name: 'Alice A', avatarUrl: null }]
    : [{ id: 'u-a', login: 'alice-a', name: 'Alice A', avatarUrl: null }],
   assigneeSearch: true,
   truncated: true
  })
 };
 const connB = {
  ready: true,
  sessionAccess: accessB,
  generationValue: () => 1,
  currentEnvironmentId: () => 'env-b',
  supportsIssues: () => true,
  canScope: () => true,
  listIssues: async () => ({
   viewers: {},
   trackers: [],
   entries: [],
   errors: [],
   nextCursors: {},
   scopes: [{ projectId: 'proj-b', tracker: 'github', host: 'github.com', scope: 'org/b' }]
  }),
  issueCandidates: async () => {
   if (slowReloadB) {
    return await new Promise((resolve) => { resolveReloadB = resolve; });
   }
   return {
    labels: [{ name: 'lbl-b', color: '00ff00', description: null }],
    assignees: [{ id: 'u-b', login: 'bob-from-b', name: 'Bob B', avatarUrl: null }],
    assigneeSearch: true,
    truncated: true
   };
  }
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [
   { localId: 'loc-a', environmentId: 'env-a', label: 'Mac A', enabled: true, deleting: false },
   { localId: 'loc-b', environmentId: 'env-b', label: 'Mac B', enabled: true, deleting: false }
  ],
  connection: connA,
  connectionFor: (lid) => (lid === 'loc-a' ? connA : lid === 'loc-b' ? connB : undefined)
 });

 try {
  // 1. Load all-env list & open filter sheet so BOTH A and B contacts are cached
  await panel.loadList(false);
  panel.openFilterSheet();
  await new Promise(setImmediate);
  await new Promise(setImmediate);
  assert.deepEqual(
   panel.filteredFilterAssignees.map((a) => a.login).sort(),
   ['alice-a', 'bob-from-b']
  );

  // 2. Select Env A and let a server-side assignee search finish
  panel.selectFilterEnvironment('loc-a');
  await new Promise(setImmediate);
  await new Promise(setImmediate);
  panel.onFilterAssigneeSearchChange('alice-query');
  await new Promise((r) => setTimeout(r, 360));
  await new Promise(setImmediate);
  assert.deepEqual(panel.filteredFilterAssignees.map((a) => a.login), ['alice-a']);

  // 3. Switch back to "All environments" while Env B's candidate reload is slow
  slowReloadB = true;
  panel.selectFilterEnvironment('');
  assert.equal(panel.filterAssigneeSearchQuery, 'alice-query');
  assert.deepEqual(
   panel.filteredFilterAssignees.map((a) => a.login),
   ['alice-a'],
   'Env B pre-cached unsearched contacts must NOT appear beneath Env A active assignee query'
  );

  // 4. Once All-env reload finishes, mismatched A-only query clears and unfiltered [A, B] contacts appear
  resolveReloadB({
   labels: [{ name: 'lbl-b', color: '00ff00', description: null }],
   assignees: [{ id: 'u-b', login: 'bob-from-b', name: 'Bob B', avatarUrl: null }],
   assigneeSearch: true,
   truncated: true
  });
  await new Promise(setImmediate);
  await new Promise(setImmediate);
  assert.equal(panel.filterAssigneeSearchQuery, '');
  assert.deepEqual(
   panel.filteredFilterAssignees.map((a) => a.login).sort(),
   ['alice-a', 'bob-from-b']
  );
 } finally {
  panel.aboutToDisappear();
 }
});

test('Batch 7B Round 16 P1 #1: Saving and reopening a named filtered view works against the real workspace /api/auth/session response shape enriched via token', async () => {
 let persistedViews = [];
 const { Panel, issuesMod } = await buildIssuesPanelClass({
  localIssueSavedViews: () => persistedViews.slice(),
  saveIssueSavedView: async (v) => {
   persistedViews = issuesMod.parseIssueSavedViews([
    ...persistedViews.filter((x) => x.id !== v.id),
    v
   ]);
   return persistedViews.slice();
  }
 });

 const b64u = (obj) => Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
 const rawServerSession = {
  authenticated: true,
  auth: { policy: 'loopback-and-pairing' },
  scopes: ['orchestration:read'],
  permissions: ['orchestration:read', 'source-control:write'],
  sessionMethod: 'dpop-access-token'
 };
 const sessionA = issuesMod.enrichVerifiedSessionAccess(
  rawServerSession,
  'env-ws',
  `${b64u({ v: 1, kind: 'session', sid: 'sid-ws-A', sub: 'pairing-link', iat: 1, exp: 9999 })}.sigA`,
  ''
 );
 const sessionB = issuesMod.enrichVerifiedSessionAccess(
  rawServerSession,
  'env-ws',
  `${b64u({ v: 1, kind: 'session', sid: 'sid-ws-B', sub: 'pairing-link', iat: 1, exp: 9999 })}.sigB`,
  ''
 );

 const connA = {
  ready: true,
  config: { environment: { environmentId: 'env-ws' } },
  sessionAccess: sessionA,
  generationValue: () => 1,
  canScope(s) { return sessionAllows(this.sessionAccess, s); },
  supportsIssues: () => true,
  canReadIssues() { return sessionAllows(this.sessionAccess, 'orchestration:read') === true; },
  canWriteIssues() { return sessionAllows(this.sessionAccess, 'source-control:write') === true; },
  listIssues: async () => ({ entries: [], cursors: {}, errors: [], trackers: [] }),
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const wsProject = {
  key: 'loc-ws::p-1',
  localId: 'loc-ws',
  environmentId: 'env-ws',
  environmentLabel: 'Workspace',
  id: 'p-1',
  label: 'Alpha',
  workspaceRoot: '/repo/alpha',
  archivedAt: '',
  pinnedAt: '',
  isScratch: false
 };
 const panel1 = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-ws', label: 'Workspace', environmentId: 'env-ws', enabled: true }],
  projects: [wsProject],
  connectionFor: (id) => (id === 'loc-ws' ? connA : undefined)
 });
 try {
  panel1.aboutToAppear();
  await new Promise(setImmediate);
  panel1.openFilterSheet();
  panel1.onSearchQueryChange('triage-query');
  panel1.onSaveViewNameChange('My triage');
  await panel1.saveCurrentAsView(undefined);

  assert.equal(panel1.filterNotice, '');
  assert.equal(persistedViews.length, 1);
  assert.equal(persistedViews[0].name, 'My triage');
  assert.equal(persistedViews[0].query, 'triage-query');
  assert.equal(persistedViews[0].owners.length, 1);
  assert.equal(persistedViews[0].nameOwners.length, 1);
 } finally {
  panel1.aboutToDisappear();
 }

 // Reopen under same session A -> visible and applicable
 const panelReopenA = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-ws', label: 'Workspace', environmentId: 'env-ws', enabled: true }],
  projects: [wsProject],
  connectionFor: (id) => (id === 'loc-ws' ? connA : undefined)
 });
 try {
  panelReopenA.aboutToAppear();
  await new Promise(setImmediate);
  assert.deepEqual(panelReopenA.savedViewChips.map((c) => c.view.name), ['My triage']);
 } finally {
  panelReopenA.aboutToDisappear();
 }

 // Reopen under different session B -> hidden
 const connB = { ...connA, sessionAccess: sessionB, generationValue: () => 2 };
 const panelReopenB = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-ws', label: 'Workspace', environmentId: 'env-ws', enabled: true }],
  projects: [wsProject],
  connectionFor: (id) => (id === 'loc-ws' ? connB : undefined)
 });
 try {
  panelReopenB.aboutToAppear();
  await new Promise(setImmediate);
  assert.deepEqual(panelReopenB.savedViewChips, []);
 } finally {
  panelReopenB.aboutToDisappear();
 }
});

test('Batch 7B Round 16 P1 #2: Custom saved view name requires verified owner and captures typing-time owners so another account never sees it', async () => {
 let persistedViews = [];
 const { Panel, issuesMod } = await buildIssuesPanelClass({
  localIssueSavedViews: () => persistedViews.slice(),
  saveIssueSavedView: async (v) => {
   persistedViews = issuesMod.parseIssueSavedViews([
    ...persistedViews.filter((x) => x.id !== v.id),
    v
   ]);
   return persistedViews.slice();
  }
 });

 // Case 2a: All environments offline -> custom name with empty filters MUST be refused
 const offlinePanel = makeIssuesPanel(Panel, {
  environments: [],
  projects: [],
  connectionFor: () => undefined
 });
 try {
  offlinePanel.aboutToAppear();
  offlinePanel.openFilterSheet();
  offlinePanel.onSaveViewNameChange('Offline Secret Name');
  await offlinePanel.saveCurrentAsView(undefined);
  assert.equal(persistedViews.length, 0, 'offline custom-named view must not be persisted without owner');
  assert.ok(offlinePanel.filterNotice.length > 0);
 } finally {
  offlinePanel.aboutToDisappear();
 }

 // Case 2b: A online -> type custom name -> B comes online before Save -> disconnect A -> B must NOT see the name
 let envAOnline = true;
 let envBOnline = false;
 const connA = {
  ready: true,
  config: { environment: { environmentId: 'env-a' } },
  sessionAccess: { authenticated: true, sessionId: 'sess-a', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  canScope: (s) => s === 'orchestration:read',
  supportsIssues: () => true,
  canReadIssues: () => true,
  canWriteIssues: () => false,
  listIssues: async () => ({ entries: [], cursors: {}, errors: [], trackers: [] }),
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const connB = {
  ready: true,
  config: { environment: { environmentId: 'env-b' } },
  sessionAccess: { authenticated: true, sessionId: 'sess-b', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  canScope: (s) => s === 'orchestration:read',
  supportsIssues: () => true,
  canReadIssues: () => true,
  canWriteIssues: () => false,
  listIssues: async () => ({ entries: [], cursors: {}, errors: [], trackers: [] }),
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const multiPanel = makeIssuesPanel(Panel, {
  environments: [
   { localId: 'loc-a', label: 'Env A', environmentId: 'env-a', enabled: true },
   { localId: 'loc-b', label: 'Env B', environmentId: 'env-b', enabled: true }
  ],
  projects: [],
  connectionFor: (id) => {
   if (id === 'loc-a') return envAOnline ? connA : undefined;
   if (id === 'loc-b') return envBOnline ? connB : undefined;
   return undefined;
  }
 });
 try {
  multiPanel.aboutToAppear();
  await new Promise(setImmediate);
  multiPanel.openFilterSheet();
  multiPanel.onSaveViewNameChange('Private Name From A');

  // B comes online before user taps Save
  envBOnline = true;
  await multiPanel.saveCurrentAsView(undefined);
  assert.equal(persistedViews.length, 1);
  assert.deepEqual(
   persistedViews[0].nameOwners.map((o) => o.localId),
   ['loc-a'],
   'nameOwners must only capture targets online when typing began'
  );

  // Disconnect A -> only B remains online -> B must NOT see A's custom view name
  envAOnline = false;
  multiPanel.onRefreshTick();
  await new Promise(setImmediate);
  assert.deepEqual(
   multiPanel.savedViewChips,
   [],
   'Env B must not see custom view name authored under Env A once A disconnects'
  );
 } finally {
  multiPanel.aboutToDisappear();
 }
});

test('Batch 7B Round 16 P1 #3: IssueDetailPanel disables native text-selection copy and MarkdownView gates all copyOption uses on selectable', async () => {
 const detailSrc = await readFile(
  new URL('../entry/src/main/ets/components/IssueDetailPanel.ets', import.meta.url),
  'utf8'
 );
 const mdSrc = await readFile(
  new URL('../entry/src/main/ets/components/MarkdownView.ets', import.meta.url),
  'utf8'
 );

 assert.equal(
  detailSrc.includes('CopyOptions.LocalDevice'),
  false,
  'IssueDetailPanel must not enable native CopyOptions.LocalDevice on protected issue text'
 );
 const mdCalls = detailSrc.match(/MarkdownView\(\{[\s\S]*?\}\)/g) || [];
 assert.equal(mdCalls.length, 2, 'IssueDetailPanel should have description and comment MarkdownView instances');
 for (const call of mdCalls) {
  assert.equal(call.includes('selectable: false'), true, 'MarkdownView in IssueDetailPanel must pass selectable: false');
  assert.equal(call.includes('selectable: true'), false);
 }

 const copyOptionMatches = mdSrc.match(/\.copyOption\([^)]*\)/g) || [];
 assert.ok(copyOptionMatches.length >= 4, 'MarkdownView should have copyOption bindings for inline, code, and math');
 for (const binding of copyOptionMatches) {
  assert.equal(
   binding,
   '.copyOption(this.selectable ? CopyOptions.LocalDevice : CopyOptions.None)',
   `Unexpected unconditional copyOption in MarkdownView.ets: ${binding}`
  );
 }
});

test('Batch 7B Round 16 P2 #4: Expanding assignee search to another project on the same environment suppresses unsearched project B contacts and does not replay query to B', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const candidateQueriesB = [];
 let slowReloadB = false;
 let resolveReloadB = null;

 const conn = {
  ready: true,
  config: { environment: { environmentId: 'env-1' } },
  sessionAccess: { authenticated: true, sessionId: 'sess-1', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  canScope: (s) => s === 'orchestration:read',
  supportsIssues: () => true,
  canReadIssues: () => true,
  canWriteIssues: () => false,
  listIssues: async () => ({
   viewers: {},
   trackers: [],
   entries: [],
   nextCursors: {},
   errors: [],
   scopes: [
    { projectId: 'proj-a', tracker: 'github', host: 'github.com', scope: 'org/a' },
    { projectId: 'proj-b', tracker: 'github', host: 'github.com', scope: 'org/b' }
   ]
  }),
  issueCandidates: async (scopeRef, q) => {
   if (scopeRef.projectId === 'proj-b') {
    candidateQueriesB.push(q);
    if (slowReloadB) {
     return new Promise((resolve) => { resolveReloadB = resolve; });
    }
    return {
     labels: [{ name: 'lbl-b', color: '00ff00', description: null }],
     assignees: [{ id: 'u-b', login: 'bob-proj-b', name: 'Bob B', avatarUrl: null }],
     assigneeSearch: true,
     truncated: true
    };
   }
   return {
    labels: [{ name: 'lbl-a', color: 'ff0000', description: null }],
    assignees: [{ id: 'u-a', login: 'alice-proj-a', name: 'Alice A', avatarUrl: null }],
    assigneeSearch: true,
    truncated: true
   };
  }
 };

 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-1', label: 'Env 1', environmentId: 'env-1', enabled: true }],
  projects: [
   { key: 'loc-1::proj-a', localId: 'loc-1', environmentId: 'env-1', environmentLabel: 'Env 1', id: 'proj-a', label: 'Proj A', workspaceRoot: '/repo/a', archivedAt: '', pinnedAt: '', isScratch: false },
   { key: 'loc-1::proj-b', localId: 'loc-1', environmentId: 'env-1', environmentLabel: 'Env 1', id: 'proj-b', label: 'Proj B', workspaceRoot: '/repo/b', archivedAt: '', pinnedAt: '', isScratch: false }
  ],
  connectionFor: (id) => (id === 'loc-1' ? conn : undefined)
 });
 try {
  panel.aboutToAppear();
  await new Promise(setImmediate);

  // 1. Open Filter sheet on All projects to pre-cache both proj-a and proj-b on the same connection.
  panel.openFilterSheet();
  await new Promise(setImmediate);
  await new Promise(setImmediate);
  assert.deepEqual(
   panel.filteredFilterAssignees.map((a) => a.login).sort(),
   ['alice-proj-a', 'bob-proj-b']
  );

  // 2. Narrow to Proj A only and search 'sample'
  const projAChoice = panel.buildProjectChoices().find((c) => c.projectId === 'proj-a');
  assert.ok(projAChoice);
  panel.selectFilterProject(projAChoice.key, projAChoice.localId);
  await new Promise(setImmediate);
  await new Promise(setImmediate);

  candidateQueriesB.length = 0;
  panel.onFilterAssigneeSearchChange('sample');
  await new Promise((r) => setTimeout(r, 360));
  await new Promise(setImmediate);
  assert.deepEqual(panel.filteredFilterAssignees.map((a) => a.login), ['alice-proj-a']);

  // 3. Expand back to All projects while Proj B's reload is pending -> Proj B must NOT appear yet!
  slowReloadB = true;
  panel.selectFilterProject('');
  assert.equal(panel.filterAssigneeSearchQuery, 'sample');
  assert.deepEqual(
   panel.filteredFilterAssignees.map((a) => a.login),
   ['alice-proj-a'],
   'Project B pre-cached unsearched assignees must not appear under Project A query'
  );

  // 4. Finish Proj B reload -> mismatched A-only query clears and Proj B must NEVER receive 'sample'
  resolveReloadB({
   labels: [{ name: 'lbl-b', color: '00ff00', description: null }],
   assignees: [{ id: 'u-b', login: 'bob-proj-b', name: 'Bob B', avatarUrl: null }],
   assigneeSearch: true,
   truncated: true
  });
  await new Promise(setImmediate);
  await new Promise(setImmediate);
  assert.equal(panel.filterAssigneeSearchQuery, '');
  assert.equal(
   candidateQueriesB.includes('sample'),
   false,
   'Project B must never receive assignee search query captured solely for Project A'
  );
 } finally {
  panel.aboutToDisappear();
 }
});

test('Batch 7B Round 16 P2 #5: 32 hidden legacy pre-upgrade views can be cleared via recovery action without revealing names/filters, unblocking new saves', async () => {
 let persistedViews = [];
 const statuses = [];
 const { Panel, issuesMod } = await buildIssuesPanelClass({
  localIssueSavedViews: () => persistedViews.slice(),
  pruneIssueSavedViews: async (keep) => {
   persistedViews = persistedViews.filter((v) => keep(v));
   return persistedViews.slice();
  },
  saveIssueSavedView: async (v) => {
   const updating = persistedViews.some((x) => x.id === v.id);
   if (!updating && persistedViews.length >= issuesMod.ISSUE_SAVED_VIEWS_MAX) {
    throw new Error('最多只能保存 ' + issuesMod.ISSUE_SAVED_VIEWS_MAX + ' 个议题视图，请先删除旧视图');
   }
   persistedViews = issuesMod.parseIssueSavedViews([
    ...persistedViews.filter((x) => x.id !== v.id),
    v
   ]);
   return persistedViews.slice();
  }
 });

 // Seed 32 legacy pre-upgrade views with private queries and no owners
 persistedViews = Array.from({ length: issuesMod.ISSUE_SAVED_VIEWS_MAX }, (_, idx) => ({
  id: `legacy-${idx + 1}`,
  name: `Confidential Legacy ${idx + 1}`,
  query: `secret-query-${idx + 1}`,
  state: 'open',
  involvement: 'all',
  sort: 'updated',
  labels: [],
  assignee: null
 }));

 const conn = {
  ready: true,
  config: { environment: { environmentId: 'env-1' } },
  sessionAccess: { authenticated: true, sessionId: 'sess-new', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  canScope: (s) => s === 'orchestration:read',
  supportsIssues: () => true,
  canReadIssues: () => true,
  canWriteIssues: () => false,
  listIssues: async () => ({ entries: [], cursors: {}, errors: [], trackers: [] }),
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-1', label: 'Env 1', environmentId: 'env-1', enabled: true }],
  projects: [],
  connectionFor: (id) => (id === 'loc-1' ? conn : undefined),
  onStatus: (m) => statuses.push(m)
 });
 try {
  panel.aboutToAppear();
  await new Promise(setImmediate);

  assert.equal(panel.savedViewChips.length, 0);
  assert.equal(panel.hiddenLegacySavedViewCount, 32);

  // Attempting to save while full hits the 32-view cap
  panel.openFilterSheet();
  panel.onSaveViewNameChange('Fresh View');
  await panel.saveCurrentAsView(undefined);
  assert.ok(panel.filterNotice.includes('32'));
  assert.equal(persistedViews.length, 32);

  // Clear hidden legacy views -> removes all 32 without leaking any confidential name/query
  await panel.clearHiddenLegacySavedViews();
  assert.equal(persistedViews.length, 0);
  assert.equal(panel.hiddenLegacySavedViewCount, 0);
  const lastStatus = statuses[statuses.length - 1] || '';
  assert.ok(lastStatus.includes('32'));
  assert.equal(lastStatus.includes('Confidential Legacy'), false);
  assert.equal(lastStatus.includes('secret-query'), false);

  // Saving a new view now succeeds!
  panel.onSaveViewNameChange('Fresh View');
  await panel.saveCurrentAsView(undefined);
  assert.equal(persistedViews.length, 1);
  assert.equal(persistedViews[0].name, 'Fresh View');
  assert.deepEqual(panel.savedViewChips.map((c) => c.view.name), ['Fresh View']);
 } finally {
  panel.aboutToDisappear();
 }
});

test('Batch 7B Round 17 P1 #1: Switching to Env B inside an open filter sheet captures Env B as nameOwners instead of the applied Env A snapshot', async () => {
 let persistedViews = [];
 const { Panel, issuesMod } = await buildIssuesPanelClass({
  localIssueSavedViews: () => persistedViews.slice(),
  saveIssueSavedView: async (v) => {
   persistedViews = issuesMod.parseIssueSavedViews([
    ...persistedViews.filter((x) => x.id !== v.id),
    v
   ]);
   return persistedViews.slice();
  }
 });

 let envBOnline = true;
 const connA = {
  ready: true,
  config: { environment: { environmentId: 'env-a' } },
  sessionAccess: { authenticated: true, sessionId: 'sess-a', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  canScope(s) { return sessionAllows(this.sessionAccess, s); },
  supportsIssues: () => true,
  listIssues: async () => ({ viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] }),
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const connB = {
  ready: true,
  config: { environment: { environmentId: 'env-b' } },
  sessionAccess: { authenticated: true, sessionId: 'sess-b', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  canScope(s) { return sessionAllows(this.sessionAccess, s); },
  supportsIssues: () => true,
  listIssues: async () => ({ viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] }),
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [
   { localId: 'loc-a', label: 'Env A', environmentId: 'env-a', enabled: true },
   { localId: 'loc-b', label: 'Env B', environmentId: 'env-b', enabled: true }
  ],
  projects: [],
  connectionFor: (id) => (id === 'loc-a' ? connA : id === 'loc-b' && envBOnline ? connB : undefined)
 });
 try {
  panel.aboutToAppear();
  await new Promise(setImmediate);

  // Apply Env A first
  panel.openFilterSheet();
  panel.selectFilterEnvironment('loc-a');
  panel.applyFilterSheet();
  await new Promise(setImmediate);

  // Reopen sheet, switch to Env B, type custom name, and save BEFORE applying sheet
  panel.openFilterSheet();
  panel.selectFilterEnvironment('loc-b');
  panel.onSaveViewNameChange('Env B Secret Triage');
  await panel.saveCurrentAsView(undefined);

  assert.equal(persistedViews.length, 1);
  assert.deepEqual(
   persistedViews[0].nameOwners.map((o) => o.localId),
   ['loc-b'],
   'nameOwners must capture sheet current selection Env B, not opening snapshot Env A'
  );
  assert.deepEqual(persistedViews[0].owners.map((o) => o.localId), ['loc-b']);

  // Disconnect B and return to Env A -> Env A must NOT see Env B's custom name
  envBOnline = false;
  panel.cancelFilterSheet();
  panel.onRefreshTick();
  await new Promise(setImmediate);
  assert.deepEqual(panel.savedViewChips, []);
 } finally {
  panel.aboutToDisappear();
 }
});

test('Batch 7B Round 17 P1 #2: Upgraded custom-named view with general owners [A, B] and no nameOwners is hidden and recoverable via anonymous cleanup', async () => {
 let persistedViews = [
  {
   id: 'v-upgraded-r15',
   name: 'Secret A Name From R15',
   query: '',
   state: 'open',
   involvement: 'all',
   sort: 'updated',
   labels: [],
   assignee: null,
   owners: [
    { localId: 'loc-a', environmentId: 'env-a', principal: '[true,"sess-a","","",""]' },
    { localId: 'loc-b', environmentId: 'env-b', principal: '[true,"sess-b","","",""]' }
   ]
  }
 ];
 const statuses = [];
 const { Panel } = await buildIssuesPanelClass({
  localIssueSavedViews: () => persistedViews.slice(),
  pruneIssueSavedViews: async (keep) => {
   persistedViews = persistedViews.filter((v) => keep(v));
   return persistedViews.slice();
  }
 });

 const connB = {
  ready: true,
  config: { environment: { environmentId: 'env-b' } },
  sessionAccess: { authenticated: true, sessionId: 'sess-b', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  canScope(s) { return sessionAllows(this.sessionAccess, s); },
  supportsIssues: () => true,
  listIssues: async () => ({ viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] }),
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-b', label: 'Env B', environmentId: 'env-b', enabled: true }],
  projects: [],
  connectionFor: (id) => (id === 'loc-b' ? connB : undefined),
  onStatus: (m) => statuses.push(m)
 });
 try {
  panel.aboutToAppear();
  await new Promise(setImmediate);

  assert.deepEqual(panel.savedViewChips, [], 'custom-named view without nameOwners must stay hidden under B');
  assert.equal(panel.hiddenLegacySavedViewCount, 1);

  await panel.clearHiddenLegacySavedViews();
  assert.equal(persistedViews.length, 0);
  assert.equal(panel.hiddenLegacySavedViewCount, 0);
  assert.equal((statuses[statuses.length - 1] || '').includes('Secret A Name'), false);
 } finally {
  panel.aboutToDisappear();
 }
});

test('Batch 7B Round 17 P1 #3: IssueDetailPanel edit inputs and IssuesPanel create template inputs explicitly disable native copy via CopyOptions.None', async () => {
 const detailSrc = await readFile(
  new URL('../entry/src/main/ets/components/IssueDetailPanel.ets', import.meta.url),
  'utf8'
 );
 const listSrc = await readFile(
  new URL('../entry/src/main/ets/components/IssuesPanel.ets', import.meta.url),
  'utf8'
 );

 const editTitleIdx = detailSrc.indexOf("TextInput({ placeholder: '输入议题标题', text: this.editTitle })");
 const editBodyIdx = detailSrc.indexOf("TextArea({ placeholder: '输入议题描述…', text: this.editBody })");
 assert.ok(editTitleIdx > 0 && editBodyIdx > editTitleIdx);
 assert.ok(
  detailSrc.slice(editTitleIdx, editBodyIdx).includes('.copyOption(CopyOptions.None)'),
  'editTitle TextInput must set .copyOption(CopyOptions.None)'
 );
 assert.ok(
  detailSrc.slice(editBodyIdx, editBodyIdx + 800).includes('.copyOption(CopyOptions.None)'),
  'editBody TextArea must set .copyOption(CopyOptions.None)'
 );

 const createTitleIdx = listSrc.indexOf("TextInput({ placeholder: '输入简明清晰的议题标题', text: this.createTitle })");
 const createBodyIdx = listSrc.indexOf("TextArea({ placeholder: '补充复现步骤、期望行为或相关上下文…', text: this.createBody })");
 assert.ok(createTitleIdx > 0 && createBodyIdx > createTitleIdx);
 assert.ok(
  listSrc.slice(createTitleIdx, createBodyIdx).includes('.copyOption(CopyOptions.None)'),
  'createTitle TextInput must set .copyOption(CopyOptions.None)'
 );
 assert.ok(
  listSrc.slice(createBodyIdx, createBodyIdx + 800).includes('.copyOption(CopyOptions.None)'),
  'createBody TextArea must set .copyOption(CopyOptions.None)'
 );
});

test('Batch 7B Round 17 P2 #4: Assignee query entered under Project A with zero tracker scopes is never sent to Project B on the same connection', async () => {
 const { Panel } = await buildIssuesPanelClass();
 const queriesSentToB = [];
 const conn = {
  ready: true,
  config: { environment: { environmentId: 'env-1' } },
  sessionAccess: { authenticated: true, sessionId: 'sess-1', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  canScope(s) { return sessionAllows(this.sessionAccess, s); },
  supportsIssues: () => true,
  listIssues: async () => ({
   viewers: {},
   trackers: [],
   entries: [],
   errors: [],
   nextCursors: {},
   // Only proj-b has a tracker scope; proj-a has zero scopes!
   scopes: [{ projectId: 'proj-b', tracker: 'github', host: 'github.com', scope: 'org/b' }]
  }),
  issueCandidates: async (scopeRef, q) => {
   if (scopeRef.projectId === 'proj-b') {
    queriesSentToB.push(q);
   }
   return {
    labels: [],
    assignees: [{ id: 'u-b', login: 'bob-b', name: 'Bob B', avatarUrl: null }],
    assigneeSearch: true,
    truncated: true
   };
  }
 };

 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-1', label: 'Env 1', environmentId: 'env-1', enabled: true }],
  projects: [
   { key: 'loc-1::proj-a', localId: 'loc-1', environmentId: 'env-1', environmentLabel: 'Env 1', id: 'proj-a', label: 'Proj A', workspaceRoot: '/repo/a', archivedAt: '', pinnedAt: '', isScratch: false },
   { key: 'loc-1::proj-b', localId: 'loc-1', environmentId: 'env-1', environmentLabel: 'Env 1', id: 'proj-b', label: 'Proj B', workspaceRoot: '/repo/b', archivedAt: '', pinnedAt: '', isScratch: false }
  ],
  connectionFor: (id) => (id === 'loc-1' ? conn : undefined)
 });
 try {
  panel.aboutToAppear();
  await new Promise(setImmediate);
  panel.openFilterSheet();
  await new Promise(setImmediate);

  const projA = panel.buildProjectChoices().find((c) => c.projectId === 'proj-a');
  const projB = panel.buildProjectChoices().find((c) => c.projectId === 'proj-b');
  assert.ok(projA && projB);

  // Select Proj A (zero scopes), enter search term
  panel.selectFilterProject(projA.key, projA.localId);
  await new Promise(setImmediate);
  queriesSentToB.length = 0;
  panel.onFilterAssigneeSearchChange('secret-from-empty-proj-a');

  // Switch to Proj B on the same connection
  panel.selectFilterProject(projB.key, projB.localId);
  await new Promise(setImmediate);
  await new Promise(setImmediate);
  await new Promise((r) => setTimeout(r, 360));

  assert.deepEqual(
   queriesSentToB,
   [undefined],
   'Project B must receive only its initial unfiltered candidate request, never the query typed under zero-scope Project A'
  );
  assert.equal(panel.filterAssigneeSearchQuery, '');
 } finally {
  panel.aboutToDisappear();
 }
});

test('Batch 7B Round 17 P2 #5: Re-pairing a direct environment recovers 32 retired-session views without deleting another account views and unblocks new saves', async () => {
 let persistedViews = [];
 const { Panel, issuesMod } = await buildIssuesPanelClass({
  localIssueSavedViews: () => persistedViews.slice(),
  pruneIssueSavedViews: async (keep) => {
   persistedViews = persistedViews.filter((v) => keep(v));
   return persistedViews.slice();
  },
  saveIssueSavedView: async (v) => {
   const updating = persistedViews.some((x) => x.id === v.id);
   if (!updating && persistedViews.length >= issuesMod.ISSUE_SAVED_VIEWS_MAX) {
    throw new Error('最多只能保存 ' + issuesMod.ISSUE_SAVED_VIEWS_MAX + ' 个议题视图，请先删除旧视图');
   }
   persistedViews = issuesMod.parseIssueSavedViews([
    ...persistedViews.filter((x) => x.id !== v.id),
    v
   ]);
   return persistedViews.slice();
  }
 });

 const oldOwner = [{ localId: 'loc-1', environmentId: 'env-1', principal: '[true,"sess-revoked-A1","","",""]' }];
 const otherAccountOwner = [{ localId: 'loc-other', environmentId: 'env-other', principal: '[true,"sess-other-B","","",""]' }];

 // 31 views from retired session A1 on (loc-1, env-1) + 1 view from separate account B on (loc-other, env-other) = 32 (full cap)
 persistedViews = [
  ...Array.from({ length: 31 }, (_, idx) => ({
   id: `retired-${idx + 1}`,
   name: `Retired View ${idx + 1}`,
   query: `q-${idx + 1}`,
   state: 'open',
   involvement: 'all',
   sort: 'updated',
   labels: [],
   assignee: null,
   owners: oldOwner,
   nameOwners: oldOwner,
   queryOwners: oldOwner
  })),
  {
   id: 'other-account-view',
   name: 'Other Account View',
   query: 'other-q',
   state: 'open',
   involvement: 'all',
   sort: 'updated',
   labels: [],
   assignee: null,
   owners: otherAccountOwner,
   nameOwners: otherAccountOwner,
   queryOwners: otherAccountOwner
  }
 ];

 // Re-paired session A2 on the same (loc-1, env-1) slot
 const connA2 = {
  ready: true,
  config: { environment: { environmentId: 'env-1' } },
  sessionAccess: { authenticated: true, sessionId: 'sess-repaired-A2', permissions: ['orchestration:read'] },
  generationValue: () => 2,
  canScope(s) { return sessionAllows(this.sessionAccess, s); },
  supportsIssues: () => true,
  listIssues: async () => ({ viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] }),
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-1', label: 'Env 1', environmentId: 'env-1', enabled: true }],
  projects: [],
  connectionFor: (id) => (id === 'loc-1' ? connA2 : undefined)
 });
 try {
  panel.aboutToAppear();
  await new Promise(setImmediate);

  assert.equal(panel.savedViewChips.length, 0);
  assert.equal(panel.hiddenLegacySavedViewCount, 31, 'only the 31 retired same-slot views are prunable; other account view is preserved');

  // Cleanup removes only the 31 retired views and keeps other-account-view intact
  await panel.clearHiddenLegacySavedViews();
  assert.deepEqual(persistedViews.map((v) => v.id), ['other-account-view']);
  assert.equal(panel.hiddenLegacySavedViewCount, 0);

  // Re-paired session A2 can now save a new view immediately
  panel.openFilterSheet();
  panel.onSaveViewNameChange('New A2 View');
  await panel.saveCurrentAsView(undefined);
  assert.equal(persistedViews.length, 2);
  assert.deepEqual(panel.savedViewChips.map((c) => c.view.name), ['New A2 View']);
 } finally {
  panel.aboutToDisappear();
 }
});

test('Batch 7B Round 18 P1 #1/#5: Switching environment clears draft view name so replacement under B belongs to B, and save status never leaks custom name', async () => {
 let persistedViews = [];
 const statuses = [];
 const { Panel, issuesMod } = await buildIssuesPanelClass({
  localIssueSavedViews: () => persistedViews.slice(),
  saveIssueSavedView: async (v) => {
   persistedViews = issuesMod.parseIssueSavedViews([
    ...persistedViews.filter((x) => x.id !== v.id),
    v
   ]);
   return persistedViews.slice();
  }
 });

 let envBOnline = true;
 const connA = {
  ready: true,
  config: { environment: { environmentId: 'env-a' } },
  sessionAccess: { authenticated: true, sessionId: 'sess-a', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  canScope(s) { return sessionAllows(this.sessionAccess, s); },
  supportsIssues: () => true,
  listIssues: async () => ({ viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] }),
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const connB = {
  ready: true,
  config: { environment: { environmentId: 'env-b' } },
  sessionAccess: { authenticated: true, sessionId: 'sess-b', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  canScope(s) { return sessionAllows(this.sessionAccess, s); },
  supportsIssues: () => true,
  listIssues: async () => ({ viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] }),
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [
   { localId: 'loc-a', label: 'Env A', environmentId: 'env-a', enabled: true },
   { localId: 'loc-b', label: 'Env B', environmentId: 'env-b', enabled: true }
  ],
  projects: [],
  connectionFor: (id) => (id === 'loc-a' ? connA : id === 'loc-b' && envBOnline ? connB : undefined),
  onStatus: (m) => statuses.push(m)
 });
 try {
  panel.aboutToAppear();
  await new Promise(setImmediate);
  panel.openFilterSheet();
  panel.selectFilterEnvironment('loc-a');
  panel.onSaveViewNameChange('x');
  assert.equal(panel.saveViewName, 'x');

  // Switch to B -> previous draft name cleared; replacement typed under B belongs to B
  panel.selectFilterEnvironment('loc-b');
  assert.equal(panel.saveViewName, '');
  panel.onSaveViewNameChange('B-only replacement');
  await panel.saveCurrentAsView(undefined);

  assert.equal(persistedViews.length, 1);
  assert.deepEqual(persistedViews[0].nameOwners.map((o) => o.localId), ['loc-b']);
  const lastStatus = statuses[statuses.length - 1] || '';
  assert.equal(lastStatus, '已保存视图');
  assert.equal(lastStatus.includes('B-only replacement'), false, 'status bar must never leak protected view name');

  // Return to A and disconnect B -> A must not see B's view
  envBOnline = false;
  panel.selectFilterEnvironment('loc-a');
  panel.applyFilterSheet();
  panel.onRefreshTick();
  await new Promise(setImmediate);
  assert.deepEqual(panel.savedViewChips, []);
 } finally {
  panel.aboutToDisappear();
 }
});

test('Batch 7B Round 18 P1 #2 & P2 #4: Direct A and Cloud B sharing the same environmentId do not prune or hide each other views in All environments', async () => {
 let persistedViews = [];
 const { Panel, issuesMod } = await buildIssuesPanelClass({
  localIssueSavedViews: () => persistedViews.slice(),
  pruneIssueSavedViews: async (keep) => {
   persistedViews = persistedViews.filter((v) => keep(v));
   return persistedViews.slice();
  },
  saveIssueSavedView: async (v) => {
   persistedViews = issuesMod.parseIssueSavedViews([
    ...persistedViews.filter((x) => x.id !== v.id),
    v
   ]);
   return persistedViews.slice();
  }
 });

 const connDirectA = {
  ready: true,
  config: { environment: { environmentId: 'env-shared' } },
  sessionAccess: { authenticated: true, sessionId: 'sess-direct-a', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  canScope(s) { return sessionAllows(this.sessionAccess, s); },
  supportsIssues: () => true,
  listIssues: async () => ({ viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] }),
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const connCloudB = {
  ready: true,
  config: { environment: { environmentId: 'env-shared' } },
  sessionAccess: { authenticated: true, userId: 'cloud:acct-b', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  canScope(s) { return sessionAllows(this.sessionAccess, s); },
  supportsIssues: () => true,
  listIssues: async () => ({ viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] }),
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [
   { localId: 'loc-direct-a', label: 'Direct A', environmentId: 'env-shared', enabled: true },
   { localId: 'loc-cloud-b', label: 'Cloud B', environmentId: 'env-shared', enabled: true }
  ],
  projects: [],
  connectionFor: (id) => (id === 'loc-direct-a' ? connDirectA : id === 'loc-cloud-b' ? connCloudB : undefined)
 });
 try {
  panel.aboutToAppear();
  await new Promise(setImmediate);

  // Save a view under Cloud B
  panel.openFilterSheet();
  panel.selectFilterEnvironment('loc-cloud-b');
  panel.onSaveViewNameChange('Cloud B View');
  await panel.saveCurrentAsView(undefined);
  assert.equal(persistedViews.length, 1);

  // Apply Direct A filter -> Cloud B's view is NOT prunable as retired!
  panel.selectFilterEnvironment('loc-direct-a');
  panel.applyFilterSheet();
  await new Promise(setImmediate);
  assert.equal(panel.hiddenLegacySavedViewCount, 0);
  await panel.clearHiddenLegacySavedViews();
  assert.equal(persistedViews.length, 1, 'cleaning under Direct A must not delete online Cloud B view');

  // Switch to All environments (both Direct A and Cloud B online) -> Cloud B's view remains visible!
  panel.openFilterSheet();
  panel.selectFilterEnvironment('');
  panel.applyFilterSheet();
  await new Promise(setImmediate);
  assert.deepEqual(
   panel.savedViewChips.map((c) => c.view.name),
   ['Cloud B View'],
   'All environments must keep Cloud B view visible alongside Direct A on the same environmentId'
  );
 } finally {
  panel.aboutToDisappear();
 }
});

test('Batch 7B Round 18 P1 #3: Unowned legacy view named "视图 20261129" or "视图 01" is hidden offline and recoverable via cleanup', async () => {
 let persistedViews = [
  { id: 'v-date', name: '视图 20261129', query: '', state: 'open', involvement: 'all', sort: 'updated', labels: [], assignee: null },
  { id: 'v-lead0', name: '视图 01', query: '', state: 'open', involvement: 'all', sort: 'updated', labels: [], assignee: null },
  { id: 'v-over', name: '视图 33', query: '', state: 'open', involvement: 'all', sort: 'updated', labels: [], assignee: null },
  { id: 'v-valid', name: '视图 1', query: '', state: 'open', involvement: 'all', sort: 'updated', labels: [], assignee: null }
 ];
 const { Panel } = await buildIssuesPanelClass({
  localIssueSavedViews: () => persistedViews.slice(),
  pruneIssueSavedViews: async (keep) => {
   persistedViews = persistedViews.filter((v) => keep(v));
   return persistedViews.slice();
  }
 });

 const offlinePanel = makeIssuesPanel(Panel, {
  environments: [],
  projects: [],
  connectionFor: () => undefined
 });
 try {
  offlinePanel.aboutToAppear();
  assert.deepEqual(offlinePanel.savedViewChips.map((c) => c.view.id), ['v-valid']);
  assert.equal(offlinePanel.hiddenLegacySavedViewCount, 3);
  await offlinePanel.clearHiddenLegacySavedViews();
  assert.deepEqual(persistedViews.map((v) => v.id), ['v-valid']);
 } finally {
  offlinePanel.aboutToDisappear();
 }
});

test('Batch 7B Round 19 P1 #1: Switching projects under All environments clears draft view name so replacement under project B belongs to B, and resetAllFilters clears draft name', async () => {
 let persistedViews = [];
 const { Panel, issuesMod } = await buildIssuesPanelClass({
  localIssueSavedViews: () => persistedViews.slice(),
  saveIssueSavedView: async (v) => {
   persistedViews = issuesMod.parseIssueSavedViews([
    ...persistedViews.filter((x) => x.id !== v.id),
    v
   ]);
   return persistedViews.slice();
  }
 });

 let envBOnline = true;
 const connA = {
  ready: true,
  config: { environment: { environmentId: 'env-a' } },
  sessionAccess: { authenticated: true, sessionId: 'sess-a', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  canScope(s) { return sessionAllows(this.sessionAccess, s); },
  supportsIssues: () => true,
  listIssues: async () => ({ viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] }),
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const connB = {
  ready: true,
  config: { environment: { environmentId: 'env-b' } },
  sessionAccess: { authenticated: true, sessionId: 'sess-b', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  canScope(s) { return sessionAllows(this.sessionAccess, s); },
  supportsIssues: () => true,
  listIssues: async () => ({ viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] }),
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [
   { localId: 'loc-a', label: 'Env A', environmentId: 'env-a', enabled: true },
   { localId: 'loc-b', label: 'Env B', environmentId: 'env-b', enabled: true }
  ],
  projects: [
   { key: 'loc-a::pa', localId: 'loc-a', environmentId: 'env-a', environmentLabel: 'Env A', id: 'pa', label: 'Proj A', workspaceRoot: '/a', archivedAt: '', pinnedAt: '', isScratch: false },
   { key: 'loc-b::pb', localId: 'loc-b', environmentId: 'env-b', environmentLabel: 'Env B', id: 'pb', label: 'Proj B', workspaceRoot: '/b', archivedAt: '', pinnedAt: '', isScratch: false }
  ],
  connectionFor: (id) => (id === 'loc-a' ? connA : id === 'loc-b' && envBOnline ? connB : undefined)
 });
 try {
  panel.aboutToAppear();
  await new Promise(setImmediate);
  panel.openFilterSheet();

  const choices = panel.buildProjectChoices();
  const choiceA = choices.find((c) => c.projectId === 'pa');
  const choiceB = choices.find((c) => c.projectId === 'pb');
  assert.ok(choiceA && choiceB);

  // Keep All environments selected, pick project in A, type name, switch to project in B
  panel.selectFilterProject(choiceA.key, choiceA.localId);
  panel.onSaveViewNameChange('Draft A');
  assert.equal(panel.saveViewName, 'Draft A');

  panel.selectFilterProject(choiceB.key, choiceB.localId);
  assert.equal(panel.saveViewName, '', 'switching projects must clear draft view name');
  panel.onSaveViewNameChange('B-only project name');
  await panel.saveCurrentAsView(undefined);

  assert.equal(persistedViews.length, 1);
  assert.deepEqual(persistedViews[0].nameOwners.map((o) => o.localId), ['loc-b']);

  // resetAllFilters also clears draft view name
  panel.onSaveViewNameChange('Temp draft');
  panel.resetAllFilters();
  assert.equal(panel.saveViewName, '');

  // Return to A with B offline -> A must not see B's replacement name
  envBOnline = false;
  panel.selectFilterEnvironment('loc-a');
  panel.applyFilterSheet();
  panel.onRefreshTick();
  await new Promise(setImmediate);
  assert.deepEqual(panel.savedViewChips, []);
 } finally {
  panel.aboutToDisappear();
 }
});

test('Batch 7B Round 19 P1 #2: Filter sheet evaluates saved view visibility, application, and unnamed save against sheet current targets instead of applied snapshot', async () => {
 let persistedViews = [];
 const { Panel, issuesMod } = await buildIssuesPanelClass({
  localIssueSavedViews: () => persistedViews.slice(),
  saveIssueSavedView: async (v) => {
   persistedViews = issuesMod.parseIssueSavedViews([
    ...persistedViews.filter((x) => x.id !== v.id),
    v
   ]);
   return persistedViews.slice();
  }
 });

 const connA = {
  ready: true,
  config: { environment: { environmentId: 'env-a' } },
  sessionAccess: { authenticated: true, sessionId: 'sess-a', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  canScope(s) { return sessionAllows(this.sessionAccess, s); },
  supportsIssues: () => true,
  listIssues: async () => ({ viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] }),
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const connB = {
  ready: true,
  config: { environment: { environmentId: 'env-b' } },
  sessionAccess: { authenticated: true, sessionId: 'sess-b', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  canScope(s) { return sessionAllows(this.sessionAccess, s); },
  supportsIssues: () => true,
  listIssues: async () => ({ viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] }),
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [
   { localId: 'loc-a', label: 'Env A', environmentId: 'env-a', enabled: true },
   { localId: 'loc-b', label: 'Env B', environmentId: 'env-b', enabled: true }
  ],
  projects: [],
  connectionFor: (id) => (id === 'loc-a' ? connA : id === 'loc-b' ? connB : undefined)
 });
 try {
  panel.aboutToAppear();
  await new Promise(setImmediate);

  // Apply A and save an A-only view containing a private query
  panel.openFilterSheet();
  panel.selectFilterEnvironment('loc-a');
  panel.applyFilterSheet();
  await new Promise(setImmediate);
  panel.onSearchQueryChange('secret-query-a');
  panel.openFilterSheet();
  panel.onSaveViewNameChange('Only A View');
  await panel.saveCurrentAsView(undefined);
  const viewA = persistedViews[0];
  assert.ok(viewA);
  panel.cancelFilterSheet();
  panel.onSearchQueryChange('');

  // Reopen sheet, select B -> viewA must NOT be visible under B and direct applySavedView(viewA) must be rejected
  panel.openFilterSheet();
  panel.selectFilterEnvironment('loc-b');
  assert.deepEqual(panel.savedViewChips, [], 'A-only saved view must hide when B is selected in filter sheet');
  panel.applySavedView(viewA);
  assert.equal(panel.query, '', 'applying A-only view under B must not display A query in B search field');

  // Saving an unnamed view while B is selected assigns it to loc-b and keeps it visible when B is applied
  await panel.saveCurrentAsView(undefined);
  const unnamedB = persistedViews.find((v) => v.id !== viewA.id);
  assert.ok(unnamedB);
  assert.deepEqual(unnamedB.owners.map((o) => o.localId), ['loc-b']);
  panel.applyFilterSheet();
  await new Promise(setImmediate);
  assert.deepEqual(panel.savedViewChips.map((c) => c.view.id), [unnamedB.id]);
 } finally {
  panel.aboutToDisappear();
 }
});

test('Batch 7B Round 19 P1 #3: Cleanup does not delete an owned view when the live session on that slot has no verifiable principal', async () => {
 let persistedViews = [
  {
   id: 'owned-a',
   name: 'Owned A View',
   query: 'secret-a',
   state: 'open',
   involvement: 'all',
   sort: 'updated',
   labels: [],
   assignee: null,
   owners: [{ localId: 'loc-a', environmentId: 'env-a', principal: '[true,"sess-a","","",""]' }],
   nameOwners: [{ localId: 'loc-a', environmentId: 'env-a', principal: '[true,"sess-a","","",""]' }],
   queryOwners: [{ localId: 'loc-a', environmentId: 'env-a', principal: '[true,"sess-a","","",""]' }]
  }
 ];
 const { Panel } = await buildIssuesPanelClass({
  localIssueSavedViews: () => persistedViews.slice(),
  pruneIssueSavedViews: async (keep) => {
   persistedViews = persistedViews.filter((v) => keep(v));
   return persistedViews.slice();
  }
 });

 // Authenticated, read-authorized session on the same (loc-a, env-a) slot WITHOUT a verifiable principal
 const connNoPrincipal = {
  ready: true,
  config: { environment: { environmentId: 'env-a' } },
  sessionAccess: { authenticated: true, permissions: ['orchestration:read'] },
  generationValue: () => 2,
  canScope(s) { return sessionAllows(this.sessionAccess, s); },
  supportsIssues: () => true,
  listIssues: async () => ({ viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] }),
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', label: 'Env A', environmentId: 'env-a', enabled: true }],
  projects: [],
  connectionFor: (id) => (id === 'loc-a' ? connNoPrincipal : undefined)
 });
 try {
  panel.aboutToAppear();
  await new Promise(setImmediate);

  assert.deepEqual(panel.savedViewChips, [], 'owned view stays hidden when current principal is unknown');
  assert.equal(panel.hiddenLegacySavedViewCount, 0, 'unknown principal must not classify owned view as retired/cleanable');
  await panel.clearHiddenLegacySavedViews();
  assert.equal(persistedViews.length, 1, 'cleanup must preserve owned view when replacement principal is unverified');
 } finally {
  panel.aboutToDisappear();
 }
});

test('Batch 7B Round 20 P1 #1: Switching to Env B after applying A-owned query clears A query so replacement typed under B goes to B and never leaks to A', async () => {
 const queriesA = [];
 const queriesB = [];
 const { Panel } = await buildIssuesPanelClass({
  localIssueSavedViews: () => []
 });

 const connA = {
  ready: true,
  config: { environment: { environmentId: 'env-a' } },
  sessionAccess: { authenticated: true, sessionId: 'sess-a', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  canScope(s) { return sessionAllows(this.sessionAccess, s); },
  supportsIssues: () => true,
  listIssues: async (req) => {
   queriesA.push(req.query);
   return { viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] };
  },
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const connB = {
  ready: true,
  config: { environment: { environmentId: 'env-b' } },
  sessionAccess: { authenticated: true, sessionId: 'sess-b', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  canScope(s) { return sessionAllows(this.sessionAccess, s); },
  supportsIssues: () => true,
  listIssues: async (req) => {
   queriesB.push(req.query);
   return { viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] };
  },
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [
   { localId: 'loc-a', label: 'Env A', environmentId: 'env-a', enabled: true },
   { localId: 'loc-b', label: 'Env B', environmentId: 'env-b', enabled: true }
  ],
  projects: [],
  connectionFor: (id) => (id === 'loc-a' ? connA : id === 'loc-b' ? connB : undefined)
 });
 try {
  panel.aboutToAppear();
  await new Promise(setImmediate);

  // Apply Env A and an A-owned saved view containing a query
  panel.openFilterSheet();
  panel.selectFilterEnvironment('loc-a');
  panel.applyFilterSheet();
  await new Promise(setImmediate);

  const ownerA = [{ localId: 'loc-a', environmentId: 'env-a', principal: '[true,"sess-a","","",""]' }];
  panel.applySavedView({
   id: 'sv-a',
   name: 'A Query View',
   query: 'query-from-a',
   state: 'open',
   involvement: 'all',
   sort: 'updated',
   labels: [],
   assignee: null,
   owners: ownerA,
   nameOwners: ownerA,
   queryOwners: ownerA
  });
  await new Promise(setImmediate);
  assert.equal(panel.query, 'query-from-a');

  // Switch to Env B while A stays connected -> A's query is cleared
  queriesA.length = 0;
  queriesB.length = 0;
  panel.openFilterSheet();
  panel.selectFilterEnvironment('loc-b');
  panel.applyFilterSheet();
  await new Promise(setImmediate);
  assert.equal(panel.query, '');

  // Type B-only replacement and submit -> goes to B, never to A when switching back
  panel.onSearchQueryChange('B-only replacement');
  panel.submitSearchQuery();
  await new Promise(setImmediate);
  assert.equal(queriesB.includes('B-only replacement'), true, 'B must receive query entered under B');

  queriesA.length = 0;
  panel.openFilterSheet();
  panel.selectFilterEnvironment('loc-a');
  panel.applyFilterSheet();
  await new Promise(setImmediate);
  assert.equal(
   queriesA.includes('B-only replacement'),
   false,
   'Env A must never receive query entered under Env B'
  );
 } finally {
  panel.aboutToDisappear();
 }
});

test('Batch 7B Round 20 P2 #3: Automatic project deselection in scopeChanged clears draft view name and owners so replacement captures new live targets', async () => {
 let persistedViews = [];
 const { Panel, issuesMod } = await buildIssuesPanelClass({
  localIssueSavedViews: () => persistedViews.slice(),
  saveIssueSavedView: async (v) => {
   persistedViews = issuesMod.parseIssueSavedViews([
    ...persistedViews.filter((x) => x.id !== v.id),
    v
   ]);
   return persistedViews.slice();
  }
 });

 const connA = {
  ready: true,
  config: { environment: { environmentId: 'env-a' } },
  sessionAccess: { authenticated: true, sessionId: 'sess-a', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  canScope(s) { return sessionAllows(this.sessionAccess, s); },
  supportsIssues: () => true,
  listIssues: async () => ({ viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] }),
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const connB = {
  ready: true,
  config: { environment: { environmentId: 'env-b' } },
  sessionAccess: { authenticated: true, sessionId: 'sess-b', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  canScope(s) { return sessionAllows(this.sessionAccess, s); },
  supportsIssues: () => true,
  listIssues: async () => ({ viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] }),
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [
   { localId: 'loc-a', label: 'Env A', environmentId: 'env-a', enabled: true },
   { localId: 'loc-b', label: 'Env B', environmentId: 'env-b', enabled: true }
  ],
  projects: [
   { key: 'loc-a::pa', localId: 'loc-a', environmentId: 'env-a', environmentLabel: 'Env A', id: 'pa', label: 'Proj A', workspaceRoot: '/a', archivedAt: '', pinnedAt: '', isScratch: false }
  ],
  connectionFor: (id) => (id === 'loc-a' ? connA : id === 'loc-b' ? connB : undefined)
 });
 try {
  panel.aboutToAppear();
  await new Promise(setImmediate);
  panel.openFilterSheet();

  const choiceA = panel.buildProjectChoices().find((c) => c.projectId === 'pa');
  assert.ok(choiceA);
  panel.selectFilterProject(choiceA.key, choiceA.localId);
  panel.onSaveViewNameChange('Draft Under Proj A');

  // Remove Proj A from project feed while sheet stays open -> scopeChanged auto-deselects project and clears draft name
  panel.projects = [];
  panel.scopeChanged();
  assert.equal(panel.selectedProjectKey, '');
  assert.equal(panel.saveViewName, '', 'auto-deselection in scopeChanged must clear draft view name');

  panel.onSaveViewNameChange('All Env Name');
  await panel.saveCurrentAsView(undefined);
  assert.equal(persistedViews.length, 1);
  assert.deepEqual(
   persistedViews[0].nameOwners.map((o) => o.localId).sort(),
   ['loc-a', 'loc-b'],
   'replacement name after auto-deselection must capture live All-environments targets [A, B]'
  );
 } finally {
  panel.aboutToDisappear();
 }
});

test('Batch 7B Round 21 P1 #1: Appending to a shared [A, B] query while filtered to B narrows draft owners to [B] so A never receives text entered under B', async () => {
 const queriesA = [];
 const queriesB = [];
 const { Panel } = await buildIssuesPanelClass({
  localIssueSavedViews: () => []
 });

 const connA = {
  ready: true,
  config: { environment: { environmentId: 'env-a' } },
  sessionAccess: { authenticated: true, sessionId: 'sess-a', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  canScope(s) { return sessionAllows(this.sessionAccess, s); },
  supportsIssues: () => true,
  listIssues: async (req) => {
   queriesA.push(req.query);
   return { viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] };
  },
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const connB = {
  ready: true,
  config: { environment: { environmentId: 'env-b' } },
  sessionAccess: { authenticated: true, sessionId: 'sess-b', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  canScope(s) { return sessionAllows(this.sessionAccess, s); },
  supportsIssues: () => true,
  listIssues: async (req) => {
   queriesB.push(req.query);
   return { viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [] };
  },
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [
   { localId: 'loc-a', label: 'Env A', environmentId: 'env-a', enabled: true },
   { localId: 'loc-b', label: 'Env B', environmentId: 'env-b', enabled: true }
  ],
  projects: [],
  connectionFor: (id) => (id === 'loc-a' ? connA : id === 'loc-b' ? connB : undefined)
 });
 try {
  panel.aboutToAppear();
  await new Promise(setImmediate);

  // 1. Submit shared query under All environments ([A, B])
  panel.onSearchQueryChange('shared');
  panel.submitSearchQuery();
  await new Promise(setImmediate);

  // 2. Apply Env B filter, append B-only text, and submit
  panel.openFilterSheet();
  panel.selectFilterEnvironment('loc-b');
  panel.applyFilterSheet();
  await new Promise(setImmediate);

  queriesB.length = 0;
  panel.onSearchQueryChange('shared secret-under-b');
  panel.submitSearchQuery();
  await new Promise(setImmediate);
  assert.equal(queriesB.includes('shared secret-under-b'), true);

  // 3. Switch back to All environments -> B gets 'shared secret-under-b', A MUST NOT receive it
  queriesA.length = 0;
  queriesB.length = 0;
  panel.openFilterSheet();
  panel.selectFilterEnvironment('');
  panel.applyFilterSheet();
  await new Promise(setImmediate);
  assert.equal(queriesB.includes('shared secret-under-b'), true);
  assert.equal(
   queriesA.includes('shared secret-under-b'),
   false,
   'Env A must never receive query text appended while filtered to Env B'
  );
 } finally {
  panel.aboutToDisappear();
 }
});

test('Batch 7B Round 22 P1 #1/#2: Appending assignee search under B narrows owners to B so A never receives it, and oversized >512-char principal is refused at save', async () => {
 const assigneeQueriesA = [];
 const assigneeQueriesB = [];
 let persistedViews = [];
 const { Panel, issuesMod } = await buildIssuesPanelClass({
  localIssueSavedViews: () => persistedViews.slice(),
  saveIssueSavedView: async (v) => {
   persistedViews = issuesMod.parseIssueSavedViews([
    ...persistedViews.filter((x) => x.id !== v.id),
    v
   ]);
   return persistedViews.slice();
  }
 });

 const connA = {
  ready: true,
  config: { environment: { environmentId: 'env-a' } },
  sessionAccess: { authenticated: true, sessionId: 'sess-a', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  canScope(s) { return sessionAllows(this.sessionAccess, s); },
  supportsIssues: () => true,
  listIssues: async () => ({
   viewers: {},
   trackers: [],
   entries: [],
   errors: [],
   nextCursors: {},
   scopes: [{ projectId: 'pa', tracker: 'github', host: 'github.com', scope: 'org/a' }]
  }),
  issueCandidates: async (_ref, q) => {
   assigneeQueriesA.push(q);
   return { labels: [], assignees: [], assigneeSearch: true, truncated: true };
  }
 };
 const connB = {
  ready: true,
  config: { environment: { environmentId: 'env-b' } },
  sessionAccess: { authenticated: true, sessionId: 'sess-b', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  canScope(s) { return sessionAllows(this.sessionAccess, s); },
  supportsIssues: () => true,
  listIssues: async () => ({
   viewers: {},
   trackers: [],
   entries: [],
   errors: [],
   nextCursors: {},
   scopes: [{ projectId: 'pb', tracker: 'github', host: 'github.com', scope: 'org/b' }]
  }),
  issueCandidates: async (_ref, q) => {
   assigneeQueriesB.push(q);
   return { labels: [], assignees: [], assigneeSearch: true, truncated: true };
  }
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [
   { localId: 'loc-a', label: 'Env A', environmentId: 'env-a', enabled: true },
   { localId: 'loc-b', label: 'Env B', environmentId: 'env-b', enabled: true }
  ],
  projects: [],
  connectionFor: (id) => (id === 'loc-a' ? connA : id === 'loc-b' ? connB : undefined)
 });
 try {
  panel.aboutToAppear();
  await new Promise(setImmediate);

  // P1 #1: Open filter sheet under All environments, type 'shared', switch to B, append '-B', switch back to All
  panel.openFilterSheet();
  await new Promise(setImmediate);
  await new Promise(setImmediate);
  panel.onFilterAssigneeSearchChange('shared');

  panel.selectFilterEnvironment('loc-b');
  await new Promise(setImmediate);
  await new Promise(setImmediate);
  panel.onFilterAssigneeSearchChange('shared-B');

  assigneeQueriesA.length = 0;
  panel.selectFilterEnvironment('');
  await new Promise(setImmediate);
  await new Promise(setImmediate);
  await new Promise((r) => setTimeout(r, 360));
  assert.equal(
   assigneeQueriesA.includes('shared-B'),
   false,
   'Env A must never receive assignee search text appended under Env B'
  );

  // P1 #2: Oversized (>512 char) session principal on B refuses saving B's query instead of broadening to A
  connB.sessionAccess = { authenticated: true, sessionId: 's'.repeat(600), permissions: ['orchestration:read'] };
  panel.selectFilterEnvironment('loc-b');
  panel.applyFilterSheet();
  await new Promise(setImmediate);
  panel.onSearchQueryChange('b-only-secret-query');
  panel.openFilterSheet();
  panel.selectFilterEnvironment('');
  await panel.saveCurrentAsView(undefined);
  assert.equal(persistedViews.length, 0, 'view with >512-char query owner principal must not be persisted');
  assert.ok(panel.filterNotice.length > 0);
 } finally {
  panel.aboutToDisappear();
 }
});

test('Batch 7B Round 23 P1 #1: Applying a JSON-reloaded view with "__proto__" label owned solely by B never sends "__proto__" to A', async () => {
 const labelsSentToA = [];
 const labelsSentToB = [];
 let persistedViews = [];
 const { Panel, issuesMod } = await buildIssuesPanelClass({
  localIssueSavedViews: () => persistedViews.slice(),
  saveIssueSavedView: async (v) => {
   persistedViews = issuesMod.parseIssueSavedViews(
    JSON.parse(JSON.stringify([...persistedViews.filter((x) => x.id !== v.id), v]))
   );
   return persistedViews.slice();
  }
 });

 const connA = {
  ready: true,
  config: { environment: { environmentId: 'env-a' } },
  sessionAccess: { authenticated: true, sessionId: 'sess-a', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  canScope(s) { return sessionAllows(this.sessionAccess, s); },
  supportsIssues: () => true,
  listIssues: async (req) => {
   labelsSentToA.push(req.labels ?? []);
   return { viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [{ projectId: 'pa', tracker: 'github', host: 'github.com', scope: 'org/a' }] };
  },
  issueCandidates: async () => ({ labels: [{ name: 'bug', color: 'ff0000', description: null }], assignees: [], assigneeSearch: false, truncated: false })
 };
 const connB = {
  ready: true,
  config: { environment: { environmentId: 'env-b' } },
  sessionAccess: { authenticated: true, sessionId: 'sess-b', permissions: ['orchestration:read'] },
  generationValue: () => 1,
  canScope(s) { return sessionAllows(this.sessionAccess, s); },
  supportsIssues: () => true,
  listIssues: async (req) => {
   labelsSentToB.push(req.labels ?? []);
   return { viewers: {}, trackers: [], entries: [], errors: [], nextCursors: {}, scopes: [{ projectId: 'pb', tracker: 'github', host: 'github.com', scope: 'org/b' }] };
  },
  issueCandidates: async () => ({ labels: [{ name: '__proto__', color: '00ff00', description: null }], assignees: [], assigneeSearch: false, truncated: false })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [
   { localId: 'loc-a', label: 'Env A', environmentId: 'env-a', enabled: true },
   { localId: 'loc-b', label: 'Env B', environmentId: 'env-b', enabled: true }
  ],
  projects: [],
  connectionFor: (id) => (id === 'loc-a' ? connA : id === 'loc-b' ? connB : undefined)
 });
 try {
  panel.aboutToAppear();
  await new Promise(setImmediate);

  // Open filter sheet under All environments, select B-only label "__proto__", and save view
  panel.openFilterSheet();
  await new Promise(setImmediate);
  await new Promise(setImmediate);
  panel.toggleFilterLabel('__proto__');
  panel.onSaveViewNameChange('Proto B Label View');
  await panel.saveCurrentAsView(undefined);
  assert.equal(persistedViews.length, 1);

  // Simulate full JSON reload and apply the view under All environments
  const reloaded = issuesMod.parseIssueSavedViews(JSON.parse(JSON.stringify(persistedViews)))[0];
  assert.deepEqual(
   issuesMod.findIssueSavedViewLabelOwners(reloaded.labelOwners, '__proto__').map((o) => o.localId),
   ['loc-b']
  );

  labelsSentToA.length = 0;
  labelsSentToB.length = 0;
  panel.applySavedView(reloaded);
  await new Promise(setImmediate);
  assert.equal(labelsSentToB.some((arr) => arr.includes('__proto__')), true, 'B must receive its own __proto__ label');
  assert.equal(labelsSentToA.some((arr) => arr.includes('__proto__')), false, 'A must never receive B-only __proto__ label after JSON reload');

  // Batch 7B Round 24 P1 #1: Legacy object labelOwners where JSON dropped "__proto__" must not fall back to [A, B]
  const legacySerialized = JSON.parse(JSON.stringify([{
   id: 'legacy-proto-view',
   name: 'Legacy Proto View',
   query: '',
   state: 'open',
   involvement: 'all',
   sort: 'updated',
   labels: ['__proto__'],
   assignee: null,
   owners: reloaded.owners,
   nameOwners: reloaded.nameOwners,
   labelOwners: {}
  }]));
  const legacyReloaded = issuesMod.parseIssueSavedViews(legacySerialized)[0];
  assert.deepEqual(legacyReloaded.labels, [], 'legacy unowned __proto__ label must be dropped on parse');

  labelsSentToA.length = 0;
  labelsSentToB.length = 0;
  panel.applySavedView(legacyReloaded);
  await new Promise(setImmediate);
  assert.equal(labelsSentToA.some((arr) => arr.includes('__proto__')), false, 'A must never receive legacy unowned __proto__ label');
  assert.equal(labelsSentToB.some((arr) => arr.includes('__proto__')), false, 'B must not receive dropped legacy unowned __proto__ label');
 } finally {
  panel.aboutToDisappear();
 }
});

test('Batch 7B Round 25 P2: Mounted home screen refreshes recovered environmentFilter and preserves newly selected sort order after transient startup read failure', async () => {
 const issuesSrc = (await readFile(new URL('../entry/src/main/ets/protocol/Issues.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
 const issuesUrlLocal = data(compile(issuesSrc));
 const prevAppStorage = globalThis.AppStorage;
 const published = new Map();
 globalThis.AppStorage = { setOrCreate: (k, v) => published.set(k, v) };
 const prefsSrc = (await readFile(new URL('../entry/src/main/ets/services/WorkspacePrefs.ets', import.meta.url), 'utf8'))
  .replace("import { fileIo } from '@kit.CoreFileKit';", "const fileIo = { readTextSync: () => { const e = new Error('enoent'); e.code = 13900002; throw e; } };")
  .replace("import { BusinessError } from '@kit.BasicServicesKit';", '')
  .replace("'../protocol/Composer'", JSON.stringify(composerUrl))
  .replace("'../protocol/Issues'", JSON.stringify(issuesUrlLocal))
  .replace("'../protocol/R5'", JSON.stringify(r5Url))
  .replace("'../protocol/HostPressure'", JSON.stringify(hostPressureUrl))
  .replace("'../protocol/Terminal'", JSON.stringify(new URL('../entry/src/main/ets/protocol/Terminal.ts', import.meta.url).href));
 const prefsUrl = data(compile(prefsSrc));
 const prefs = await import(prefsUrl);

 const methodRange = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
 const syncMethod = methodRange('  private syncWorkspacePrefsFromStore(', '  aboutToAppear(): void');
 const sortAndRebuild = methodRange('  private setThreadSortOrder(', '    if (this.snoozeTimer)') + '\n  }';
 const filterHelpers = methodRange('  private selectedProjectFilter(', '  private setThreadQuery(');
 const { HomePage } = await import(data(compile(`
  import { buildProjectGroups, projectGroupRefs, buildThreadShelves } from ${JSON.stringify(projectsUrl)};
  import { buildProjectLookupMap, computeNextSnoozeBoundaryMs, computeSearchHitsSignature, computeTurnableThreads, computeWorkspaceRebuildSignature, equalBooleanRecord } from ${JSON.stringify(threadListPerfUrl)};
  import { localModelFavorites, saveWorkspacePreferences, subscribeWorkspacePrefs, workspacePrefs } from ${JSON.stringify(prefsUrl)};
  export class HomePage {
   ${syncMethod}
   ${sortAndRebuild}
   ${filterHelpers}
   mount() {
    this.alive = true;
    this.syncWorkspacePrefsFromStore(false);
    this.unsubscribeWorkspacePrefs = subscribeWorkspacePrefs(() => {
     if (!this.alive) return;
     this.syncWorkspacePrefsFromStore(true);
    });
   }
   unmount() {
    this.alive = false;
    if (this.unsubscribeWorkspacePrefs) {
     this.unsubscribeWorkspacePrefs();
     this.unsubscribeWorkspacePrefs = undefined;
    }
   }
  }
 `)));

 let diskSnapshot = prefs.workspacePreferences({
  ...prefs.defaultWorkspacePreferences(),
  environmentFilter: 'A',
  threadSortOrder: 'updated_at'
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
 const page = Object.assign(new HomePage(), {
  alive: false,
  selectedLocalId: 'A',
  threadId: '',
  threadQuery: '',
  threadSearchHits: {},
  projectFilterKey: '',
  projectFilterRefs: [],
  projectFilterLabel: '所有项目',
  environmentFilter: '',
  threadSortOrder: 'updated_at',
  workingExpanded: false,
  snoozedExpanded: false,
  settledExpanded: true,
  localFavorites: [],
  projectGroups: [],
  scopedProjects: [
   { localId: 'A', environmentId: 'env-a', environmentLabel: 'Env A', id: 'proj-a', title: 'Repo A', workspaceRoot: '/repo-a', archivedAt: '', isScratch: false },
   { localId: 'B', environmentId: 'env-b', environmentLabel: 'Env B', id: 'proj-b', title: 'Repo B', workspaceRoot: '/repo-b', archivedAt: '', isScratch: false }
  ],
  scopedThreads: [
   { localId: 'A', id: 'thread-a', projectId: 'proj-a', title: 'Thread A', updatedAt: '2026-01-01T00:00:00Z', createdAt: '2026-01-01T00:00:00Z', status: 'idle', archived: false, snoozedUntil: '' },
   { localId: 'B', id: 'thread-b', projectId: 'proj-b', title: 'Thread B', updatedAt: '2026-01-02T00:00:00Z', createdAt: '2026-01-02T00:00:00Z', status: 'idle', archived: false, snoozedUntil: '' }
  ],
  threadCapabilities: {},
  environmentEntries: [],
  turnableThreads: {},
  lastWorkspaceSignature: '',
  shelves: { working: [], active: [], snoozed: [], settled: [] },
  registry: () => ({ clients: new Map() })
 });
 try {
  // 1. First read fails on startup; home screen opens with default "" filter (showing both A and B)
  await prefs.prepareWorkspacePreferences('/synthetic-r25');
  page.mount();
  page.rebuildWorkspace();
  const initialIds = [...page.shelves.working, ...page.shelves.active, ...page.shelves.snoozed, ...page.shelves.settled].map((t) => t.id);
  assert.equal(page.environmentFilter, '');
  assert.deepEqual(initialIds.sort(), ['thread-a', 'thread-b']);

  // 2. Change thread sort order to created_at -> triggers retry load + patch save + home screen refresh
  page.setThreadSortOrder('created_at');
  await savedPromise;
  await new Promise(setImmediate);

  const visibleIds = [...page.shelves.working, ...page.shelves.active, ...page.shelves.snoozed, ...page.shelves.settled].map((t) => t.id);
  assert.equal(page.environmentFilter, 'A', 'mounted home screen must adopt recovered environmentFilter');
  assert.equal(page.threadSortOrder, 'created_at', 'mounted home screen must retain newly selected sort order');
  assert.equal(diskSnapshot.environmentFilter, 'A');
  assert.equal(diskSnapshot.threadSortOrder, 'created_at');
  assert.deepEqual(visibleIds, ['thread-a'], 'only environment A thread must remain visible after prefs recovery');
 } finally {
  page.unmount();
  prefs.WorkspacePrefsStore.prototype.load = origLoad;
  prefs.WorkspacePrefsStore.prototype.save = origSave;
  globalThis.AppStorage = prevAppStorage;
 }
});

test('Batch 7B Round 26 P2: Mounted IssuesPanel refreshes savedViews on preference recovery so 32-view capacity rejection displays all 32 views to delete', async () => {
 const issuesSrc = (await readFile(new URL('../entry/src/main/ets/protocol/Issues.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
 const issuesUrlLocal = data(compile(issuesSrc));
 const issuesModLocal = await import(issuesUrlLocal);
 const prevAppStorage = globalThis.AppStorage;
 const published = new Map();
 globalThis.AppStorage = { setOrCreate: (k, v) => published.set(k, v) };
 const prefsSrc = (await readFile(new URL('../entry/src/main/ets/services/WorkspacePrefs.ets', import.meta.url), 'utf8'))
  .replace("import { fileIo } from '@kit.CoreFileKit';", "const fileIo = { readTextSync: () => { const e = new Error('enoent'); e.code = 13900002; throw e; } };")
  .replace("import { BusinessError } from '@kit.BasicServicesKit';", '')
  .replace("'../protocol/Composer'", JSON.stringify(composerUrl))
  .replace("'../protocol/Issues'", JSON.stringify(issuesUrlLocal))
  .replace("'../protocol/R5'", JSON.stringify(r5Url))
  .replace("'../protocol/HostPressure'", JSON.stringify(hostPressureUrl))
  .replace("'../protocol/Terminal'", JSON.stringify(new URL('../entry/src/main/ets/protocol/Terminal.ts', import.meta.url).href));
 const prefs = await import(data(compile(prefsSrc)));

 const sessionA = { authenticated: true, sessionId: 'sess-a', permissions: ['orchestration:read'] };
 const ownerA = {
  localId: 'loc-a',
  environmentId: 'env-a',
  principal: issuesModLocal.issueSessionPrincipalKey(sessionA)
 };
 const thirtyTwoViews = Array.from({ length: 32 }, (_, idx) => ({
  id: 'view-' + String(idx + 1),
  name: 'Saved ' + String(idx + 1),
  query: 'q' + String(idx + 1),
  state: 'open',
  involvement: 'all',
  sort: 'updated',
  labels: [],
  assignee: null,
  owners: [ownerA],
  nameOwners: [ownerA],
  queryOwners: [ownerA]
 }));
 let diskSnapshot = prefs.workspacePreferences({
  ...prefs.defaultWorkspacePreferences(),
  issueSavedViews: thirtyTwoViews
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
  diskSnapshot = structuredClone(v);
 };

 const { Panel } = await buildIssuesPanelClass({
  localIssueSavedViews: () => prefs.localIssueSavedViews(),
  saveIssueSavedView: (v) => prefs.saveIssueSavedView(v),
  deleteIssueSavedView: (id) => prefs.deleteIssueSavedView(id),
  pruneIssueSavedViews: (keep) => prefs.pruneIssueSavedViews(keep),
  subscribeWorkspacePrefs: (listener) => prefs.subscribeWorkspacePrefs(listener)
 });
 const connA = {
  ready: true,
  config: { environment: { environmentId: 'env-a' } },
  sessionAccess: sessionA,
  generationValue: () => 1,
  canScope(s) { return sessionAllows(this.sessionAccess, s); },
  supportsIssues: () => true,
  listIssues: async () => ({
   viewers: {},
   trackers: [],
   entries: [],
   errors: [],
   nextCursors: {},
   scopes: [{ projectId: 'pa', tracker: 'github', host: 'github.com', scope: 'org/a' }]
  }),
  issueCandidates: async () => ({ labels: [], assignees: [], assigneeSearch: false, truncated: false })
 };
 const panel = makeIssuesPanel(Panel, {
  environments: [{ localId: 'loc-a', label: 'Env A', environmentId: 'env-a', enabled: true }],
  projects: [],
  connectionFor: (id) => (id === 'loc-a' ? connA : undefined)
 });
 try {
  // 1. Startup preference read fails transiently
  await prefs.prepareWorkspacePreferences('/synthetic-r26');
  // 2. Mount IssuesPanel before any other preference write -> initially sees 0 views
  panel.aboutToAppear();
  await new Promise(setImmediate);
  assert.equal(panel.savedViewChips.length, 0);

  // 3. Open filter sheet and tap Save -> recovers 32 views, rejects 33rd, and displays all 32 views to delete
  panel.openFilterSheet();
  await new Promise(setImmediate);
  panel.onSaveViewNameChange('33rd View');
  await panel.saveCurrentAsView(undefined);

  assert.match(panel.filterNotice, /最多只能保存 32 个议题视图/);
  assert.equal(panel.savedViews.length, 32, 'panel must recover all 32 saved views when store reloads on save');
  assert.equal(panel.savedViewChips.length, 32, 'panel must display all 32 recovered views so user can delete one');
 } finally {
  panel.aboutToDisappear();
  prefs.WorkspacePrefsStore.prototype.load = origLoad;
  prefs.WorkspacePrefsStore.prototype.save = origSave;
  globalThis.AppStorage = prevAppStorage;
 }
});

test('clicking threads while environments are loading clears stale state, honors latest tap, keeps cross-env select coherent, and guards mismatched client.thread reads', async () => {
 const bindEnvMethod = source.slice(
  source.indexOf('  private bindEnvironment(): void'),
  source.indexOf('  private workspace(): WorkspaceActions')
 );
 const watchMethod = source.slice(
  source.indexOf('  private async watch('),
  source.indexOf('  private async send()')
 );
 const resetPendingMethod = source.slice(
  source.indexOf('  private resetChatForPendingThread('),
  source.indexOf('  private worktreeRecoveryDraftFor(')
 );
 const openScopedMethod = source.slice(
  source.indexOf('  private async openScopedThread('),
  source.indexOf('  private environmentOptions()')
 );
 const restoreMethod = source.slice(
  source.indexOf('  private async restoreAddress()'),
  source.indexOf('  aboutToDisappear()')
 );
 const currentWorkspaceMethod = source.slice(
  source.indexOf('  private currentWorkspace(): string'),
  source.indexOf('  private async openPreview()')
 );
 const extrasMethods = source.slice(
  source.indexOf('  private currentChatTitle(): string'),
  source.indexOf('  private syncDelayedConnectionUi(): void')
 );
 const compiled = ts.transpileModule(
  'let client = initialClient;\n' +
  'const bindClient = (next) => { if (next) client = next; };\n' +
  'return class {\n' +
  bindEnvMethod + '\n' +
  watchMethod + '\n' +
  resetPendingMethod + '\n' +
  openScopedMethod + '\n' +
  restoreMethod + '\n' +
  currentWorkspaceMethod + '\n' +
  extrasMethods + '\n' +
  '  getBoundClient() { return client; }\n' +
  '}',
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
 ).outputText;

 const pendingSelections = [];
 const reconnects = [];
 const watchedCalls = [];
 const sourceUpdates = [];
 const connA = {
  id: 'loc-a',
  ready: false,
  connectionPending: true,
  reconnectPending: true,
  status: '正在连接与校验服务器',
  draftScope: '',
  scratchWorkspaceRoot: '',
  thread: { threadId: 't-old-a', cursor: 5, details: { title: 'Old A' }, items: [], plans: [{ id: 'p-old' }], messageRecords: [], subagents: [] },
  shell: {
   liveSynced: false,
   hasSnapshot: true,
   threads: [{ id: 't-new-a', projectId: 'proj-a', label: 'New Thread A', providerInstanceId: 'codex', model: 'gpt-5' }],
   projects: [{ id: 'proj-a', label: 'Project A', workspaceRoot: '/a' }]
  },
  generationValue: () => 2,
  supports: () => false,
  canScope: () => true,
  threadCwd: () => '/old-a',
  threadSubagents: () => [{ id: 'sub-old' }],
  threadBackgroundTasks: () => [],
  threadGuestShare: () => undefined,
  currentUsage: () => undefined,
  selectPendingThread: (tid) => { pendingSelections.push(['loc-a', tid]); },
  watch: async (tid) => { watchedCalls.push(['loc-a', tid]); }
 };
 const connB = {
  id: 'loc-b',
  ready: true,
  connectionPending: false,
  reconnectPending: false,
  status: '已连接',
  draftScope: '',
  scratchWorkspaceRoot: '',
  thread: { threadId: 't-old-b', cursor: 3, details: { title: 'Old B' }, items: [], plans: [], messageRecords: [], subagents: [] },
  shell: {
   liveSynced: true,
   hasSnapshot: true,
   threads: [
    { id: 't-target-b', projectId: 'proj-b', label: 'Target Thread B', providerInstanceId: 'claude', model: 'sonnet' },
    { id: 't-second-b', projectId: 'proj-b', label: 'Second Thread B', providerInstanceId: 'claude', model: 'sonnet' }
   ],
   projects: [{ id: 'proj-b', label: 'Project B', workspaceRoot: '/b' }]
  },
  generationValue: () => 1,
  supports: () => false,
  canScope: () => true,
  threadCwd: () => '/old-b',
  threadSubagents: () => [],
  threadBackgroundTasks: () => [],
  threadGuestShare: () => undefined,
  currentUsage: () => undefined,
  selectPendingThread: (tid) => { pendingSelections.push(['loc-b', tid]); },
  watch: async (tid) => { watchedCalls.push(['loc-b', tid]); }
 };
 class FakePicker {
  constructor(owner) { this.owner = owner; }
  belongsTo(owner) { return this.owner === owner; }
  canRetry() { return false; }
 }
 const Page = new Function(
  'initialClient',
  'AttachmentPicker',
  'attachPendingSubagentRequests',
  'scopedProjectView',
  'scopedThreadView',
  'samePath',
  'buildProjectGroups',
  'workspacePrefs',
  'emptyWorkMap',
  'emptyFloatingCapsule',
  'emptyLiveThinkingRow',
  'proposedPlans',
  'parseMcpSignInNotices',
  'extractLinkedEnvironmentIdsFromThread',
  compiled
 )(
  connA,
  FakePicker,
  attachPendingSubagentRequests,
  (project, localId, environmentId, environmentLabel, isScratch) => ({ ...project, localId, environmentId, environmentLabel, isScratch }),
  (thread, localId, environmentId, environmentLabel, projectLabel, projectIcon) => ({ ...thread, localId, environmentId, environmentLabel, projectLabel, projectIcon }),
  (a, b) => a === b,
  () => [],
  { projectGroupingMode: 'repository' },
  emptyWorkMap,
  () => ({ visible: false }),
  emptyLiveThinkingRow,
  (plans) => plans || [],
  () => [{ id: 'm1', server: 'srv' }],
  () => []
 );

 const entries = [
  { localId: 'loc-a', environmentId: 'env-a', label: 'Env A', base: 'https://a', enabled: true, deleting: false },
  { localId: 'loc-b', environmentId: 'env-b', label: 'Env B', base: 'https://b', enabled: true, deleting: false }
 ];
 const selectHooks = [];
 const registry = {
  initialized: true,
  directory: { entries, selectedLocalId: 'loc-a' },
  clients: new Map([['loc-a', connA], ['loc-b', connB]]),
  entryVisible: () => true,
  resolvePriorityWakeLocalId: () => '',
  onUpdate: () => {},
  select: async (localId) => {
   const hook = selectHooks.shift();
   if (hook) await hook(localId);
   registry.directory.selectedLocalId = localId;
   page.bindEnvironment();
  },
  reconnect: async (localId) => { reconnects.push(localId); }
 };

 const threadNewA = {
  localId: 'loc-a', id: 't-new-a', projectId: 'proj-a',
  label: 'New Thread A', projectLabel: 'Project A', providerInstanceId: 'codex', model: 'gpt-5'
 };
 const threadTargetB = {
  localId: 'loc-b', id: 't-target-b', projectId: 'proj-b',
  label: 'Target Thread B', projectLabel: 'Project B', providerInstanceId: 'claude', model: 'sonnet'
 };
 const threadSecondB = {
  localId: 'loc-b', id: 't-second-b', projectId: 'proj-b',
  label: 'Second Thread B', projectLabel: 'Project B', providerInstanceId: 'claude', model: 'sonnet'
 };
 const visitResolvers = new Map();
 const page = Object.assign(new Page(), {
  alive: true,
  loaded: true,
  restoringEnvironments: false,
  page: 'sessions',
  selectedLocalId: 'loc-a',
  threadId: 't-old-a',
  projectId: 'proj-old',
  draftMode: false,
  prompt: 'unsent draft for old A',
  draftContext: [{ contextId: 'ctx-old-a' }],
  textDrafts: new Map([['loc-a\nT:t-new-a', 'saved draft for new A']]),
  contextDrafts: new Map(),
  renderedThreadKey: 'loc-a:t-old-a',
  lastAutoWatchKey: 'loc-a:2:t-old-a',
  messages: [{ id: 'm-old', role: 'assistant', text: 'stale old A message' }],
  actions: [{ id: 'act-old' }],
  queued: [{ id: 'q-old' }],
  tools: ['tool-old'],
  linkItems: [{ id: 'link-old' }],
  workMap: { hasVisible: true },
  extraPlans: [{ id: 'p-old' }],
  mcpSignInNotices: [{ id: 'm1', server: 'srv' }],
  mcpSignedInAtByScope: {},
  mcpGatewaySignedInByEnv: {},
  threads: [],
  scopedThreads: [threadNewA, threadTargetB, threadSecondB],
  scopedProjects: [
   { localId: 'loc-a', id: 'proj-a', label: 'Project A' },
   { localId: 'loc-b', id: 'proj-b', label: 'Project B' }
  ],
  environmentEntries: entries,
  pickers: new Map(),
  picker: new FakePicker(connA),
  source: { update: (rows) => { sourceUpdates.push(rows.slice()); } },
  optionalRegistry: () => registry,
  registry: () => registry,
  workspace: () => ({
   visit: (thread) => new Promise((resolve) => { visitResolvers.set(thread.id, resolve); })
  }),
  draftKey: () => page.selectedLocalId + '\nT:' + page.threadId,
  clearInlineMention: () => {},
  persistDraft: async () => {},
  syncProjectFilter: () => {},
  resetChatSearch: () => {},
  resolveActiveModel: () => {},
  ensureBrowserPreviewWatch: () => {},
  refreshFloatingCapsule: () => {},
  rememberProject: () => {},
  incomingPairing: () => {},
  mcpSignInScopeKey: (tid) => page.selectedLocalId + ':' + tid
 });

 // 1. Clicking a thread on a loading environment clears all stale thread UI, swaps drafts, and records selectPendingThread
 const openedOffline = await page.openScopedThread(threadNewA);
 assert.equal(openedOffline, true);
 assert.equal(page.page, 'chat');
 assert.equal(page.threadId, 't-new-a');
 assert.equal(page.cachedChatTitle, 'New Thread A');
 assert.equal(page.cachedChatProject, 'Project A');
 assert.deepEqual(page.messages, []);
 assert.deepEqual(sourceUpdates.at(-1), []);
 assert.deepEqual(page.actions, []);
 assert.deepEqual(page.queued, []);
 assert.deepEqual(page.tools, []);
 assert.deepEqual(page.linkItems, []);
 assert.equal(page.renderedThreadKey, '');
 assert.equal(page.lastAutoWatchKey, '');
 assert.equal(page.pendingScrollBottomKey, 'loc-a:t-new-a');
 assert.equal(page.prompt, 'saved draft for new A');
 assert.equal(page.textDrafts.get('loc-a\nT:t-old-a'), 'unsent draft for old A');
 assert.deepEqual(pendingSelections, [['loc-a', 't-new-a'], ['loc-a', 't-new-a']]);
 assert.deepEqual(reconnects, [], 'must not trigger duplicate reconnect while connectionPending is already true');

 // Mismatched client.thread (still t-old-a) must never leak workspace, title, extras, or MCP notices into t-new-a
 assert.equal(page.currentWorkspace(), '');
 assert.equal(page.currentChatTitle(), 'New Thread A');
 page.refreshExtras();
 assert.deepEqual(page.extraPlans, []);
 assert.deepEqual(page.extraSubagents, []);
 page.recomputeMcpSignInNotices();
 assert.deepEqual(page.mcpSignInNotices, []);

 // 2. Cross-env open sets pendingEnvSelectThreadId during select so bindEnvironment never flashes connB's stale t-old-b
 let observedThreadIdDuringBind = '';
 const origBind = page.bindEnvironment.bind(page);
 page.bindEnvironment = () => {
  origBind();
  if (page.selectedLocalId === 'loc-b' && !observedThreadIdDuringBind) {
   observedThreadIdDuringBind = page.threadId;
  }
 };
 const tapFirst = page.openScopedThread(threadTargetB);
 await new Promise(setImmediate);
 assert.equal(observedThreadIdDuringBind, 't-target-b', 'bindEnvironment must adopt target thread instead of flashing t-old-b');

 // 3. Rapid second tap while first tap is awaiting visit() supersedes the first tap cleanly
 const tapSecond = page.openScopedThread(threadSecondB);
 await new Promise(setImmediate);
 visitResolvers.get('t-second-b')();
 assert.equal(await tapSecond, true);
 visitResolvers.get('t-target-b')();
 assert.equal(await tapFirst, false);
 assert.equal(page.threadId, 't-second-b');
 assert.equal(page.cachedChatTitle, 'Second Thread B');
 assert.deepEqual(watchedCalls, [['loc-b', 't-second-b']]);

 // 4. restoreAddress skips already-ready and already-connecting environments so it never tears down live/connecting clients
 await page.restoreAddress();
 assert.deepEqual(reconnects, [], 'restoreAddress must not reconnect ready or connectionPending environments');
});

test('Index update() never overwrites selected threadId with stale client.thread, never leaks mismatched thread data, and suppresses auto-watch during env select', () => {
 const updateBlock = source.slice(
  source.indexOf('    const update = (): void => {'),
  source.indexOf('    this.registry().onUpdate = update;')
 );
 const compiled = ts.transpileModule(
  'return function(page) { return (function() { ' + updateBlock + '\n return update; }).call(page); };',
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
 ).outputText;

 const watched = [];
 let liveClient = {
  status: '已连接',
  server: 'Mac',
  ready: true,
  submitting: false,
  pendingWatchThreadId: 't-old',
  recoveredMessageId: '',
  attachment: undefined,
  recovery: { threadId: 't-old', pendingId: '' },
  thread: {
   threadId: 't-old',
   cursor: 10,
   resumeCursor: 10,
   hasMoreHistory: true,
   messages: [{ id: 'm-old', role: 'assistant', text: 'old message' }],
   runs: [{ id: 'r1', status: 'running' }],
   items: [{ id: 'i1', type: 'tool', status: 'running' }],
   requests: [{ id: 'req1' }],
   checkpoints: [],
   messageRecords: [],
   providerThreads: [],
   providerSessions: [],
   details: { title: 'Old Thread' }
  },
  worktreeSetupThreadId: 't-old',
  worktreeSetup: { phase: 'preparing' },
  shell: { projects: [{ id: 'p1', label: 'Proj 1' }], threads: [{ id: 't-old', projectId: 'p1', label: 'Old Thread' }, { id: 't-clicked', projectId: 'p1', label: 'Clicked Thread' }] },
  models: [],
  generationValue: () => 5,
  canScope: () => true,
  threadCwd: () => '/repo',
  unconfirmedStopRunId: () => '',
  resumableRunId: () => 'r1',
  threadWorktreePath: () => '',
  watch: async (tid) => { watched.push(tid); }
 };

 const buildUpdate = new Function(
  'client',
  'voiceSession',
  'queuedRuns',
  'runStopRequested',
  'cards',
  'parseAgentFeedbackRequests',
  'extractMcpAppEntries',
  'linkRequests',
  'groupWorkByMessage',
  'emptyWorkMap',
  'buildMessageFooterMap',
  'visibleWorkItems',
  'Edge',
  compiled
 )(
  liveClient,
  { onEnvironmentsChanged: () => {} },
  () => [{ id: 'q-old' }],
  () => true,
  () => [{ id: 'act-old' }],
  () => [{ id: 'fb-old' }],
  () => [{ id: 'app-old' }],
  () => [{ id: 'link-old', status: 'pending', visibility: 'local' }],
  () => ({ hasVisible: true }),
  emptyWorkMap,
  () => ({ 'm-old': { canFork: true } }),
  () => [{ type: 'tool', status: 'running' }],
  { Bottom: 1 }
 );

 const page = {
  alive: true,
  page: 'chat',
  draftMode: false,
  busy: false,
  selectedLocalId: 'loc-a',
  threadId: 't-clicked',
  projectId: 'p1',
  renderedThreadKey: '',
  lastAutoWatchKey: '',
  lastWorkThreadKey: '',
  linkPermissionKey: '',
  cachedChatTitle: 'Clicked Thread',
  cachedChatProject: 'Proj 1',
  preservePageDuringEnvSelectDepth: 1,
  messages: [{ id: 'stale-msg', role: 'user', text: 'stale' }],
  hasMoreHistory: true,
  prompt: '',
  textDrafts: new Map(),
  scopedThreads: [],
  scopedProjects: [],
  panel: '',
  panelOpen: false,
  activeLink: undefined,
  linkOwner: undefined,
  fullscreenMcpApp: undefined,
  chatSearchOpen: false,
  chatSearchQuery: '',
  pendingScrollRestore: undefined,
  pendingScrollBottomKey: '',
  source: { update: () => {}, updateWithDelta: () => ({ kind: 'replace', prependedCount: 0 }) },
  draftKey: () => 'loc-a\nT:' + page.threadId,
  bindEnvironment: () => {},
  invalidateSecretPasteIfStale: () => {},
  recomputeMcpSignInNotices: () => {},
  refreshExtras: () => {},
  clearPersistedWorktreeRecovery: () => {},
  refreshAttachments: () => {},
  refreshPeerPermission: async () => {},
  currentWorkspace: () => '',
  resolveActiveModel: () => {},
  ensureDeviceWatch: () => {},
  ensureBrowserPreviewWatch: () => {},
  syncWorkflowsLifecycle: () => {},
  refreshLinkedWhenChanged: () => {},
  rebuildWorkspace: () => {},
  syncDelayedConnectionUi: () => {},
  refreshFloatingCapsule: () => {},
  updateTaskNotifications: () => {},
  openNotificationTarget: async () => {},
  openShortcut: async () => {}
 };
 const update = buildUpdate(page);

 // 1. While preservePageDuringEnvSelectDepth > 0 and client.thread is stale t-old:
 //    threadId stays t-clicked, all thread-scoped arrays/maps stay empty, and auto-watch is suppressed
 update();
 assert.equal(page.threadId, 't-clicked', 'update() must not overwrite selected threadId with stale client.thread');
 assert.deepEqual(page.messages, []);
 assert.equal(page.hasMoreHistory, false);
 assert.deepEqual(page.queued, []);
 assert.equal(page.threadRunning, false);
 assert.equal(page.canOperateChat, false);
 assert.equal(page.canResumeLatestRun, false);
 assert.equal(page.threadTerminalEnabled, false);
 assert.deepEqual(page.actions, []);
 assert.deepEqual(page.feedbackItems, []);
 assert.deepEqual(page.mcpAppEntries, []);
 assert.deepEqual(page.linkItems, []);
 assert.equal(page.worktreeSetup, undefined);
 assert.deepEqual(page.tools, []);
 assert.deepEqual(watched, [], 'auto-watch must be suppressed while preservePageDuringEnvSelectDepth > 0');

 // 2. Once env select finishes (preservePageDuringEnvSelectDepth === 0), update() auto-watches t-clicked (not t-old)
 page.preservePageDuringEnvSelectDepth = 0;
 update();
 assert.equal(page.threadId, 't-clicked');
 assert.deepEqual(watched, ['t-clicked']);

 // 3. If recovery.pendingId IS set on t-old, update() MUST adopt t-old for unknown-submission reconciliation and clear stale cached header
 liveClient.recovery = { threadId: 't-old', pendingId: 'msg-unknown-1' };
 update();
 assert.equal(page.threadId, 't-old');
 assert.equal(page.messages.length, 1);
 assert.equal(page.messages[0].id, 'm-old');
 assert.equal(page.cachedChatTitle, 'Old Thread');
});

test('portrait sessions pane stays mounted behind chat and restores list scroll only when reset to top', async () => {
 assert.ok(
  source.includes("if (!this.usesSplitView()) {\n            Column() {\n              this.sessionsPaneView()"),
  'portrait sessionsPaneView must remain mounted in Stack so ThreadList preserves scroll position across navigation'
 );
 const scrollHelpers = source.slice(
  source.indexOf('  private recordThreadListScrollPosition('),
  source.indexOf('  private focusComposerSoon(')
 );
 const compiled = ts.transpileModule('return class { ' + scrollHelpers + ' }', {
  compilerOptions: { target: ts.ScriptTarget.ES2022 }
 }).outputText;
 const ScrollPage = new Function(compiled)();
 const scrolledTo = [];
 let currentY = 640;
 const page = Object.assign(new ScrollPage(), {
  alive: true,
  page: 'sessions',
  searchOpen: false,
  threadQuery: '',
  savedThreadListScrollY: 0,
  savedThreadListFirstIndex: 0,
  splitSidebarVisible: () => false,
  threadListScroller: {
   currentOffset: () => ({ yOffset: currentY }),
   scrollTo: (opts) => { scrolledTo.push(opts); currentY = opts.yOffset; },
   scrollToIndex: (idx) => { scrolledTo.push({ index: idx }); }
  }
 });

 page.recordThreadListScrollPosition(640, 12);
 page.captureThreadListScrollPosition();
 assert.equal(page.savedThreadListScrollY, 640);
 assert.equal(page.savedThreadListFirstIndex, 12);

 // If ArkUI already preserved the offset when returning to sessions, restore is a no-op
 page.restoreThreadListScrollIfReset();
 await new Promise((r) => setTimeout(r, 200));
 assert.deepEqual(scrolledTo, []);

 // If ArkUI reset the list to yOffset=0 (e.g. after remount), restore snaps back to saved offset
 currentY = 0;
 page.restoreThreadListScrollIfReset();
 await new Promise((r) => setTimeout(r, 200));
 assert.equal(scrolledTo.length, 1);
 assert.deepEqual(scrolledTo[0], { xOffset: 0, yOffset: 640, animation: false });
 assert.equal(currentY, 640);
});

test('thread list search header is pinned outside List so search opens while scrolled down, retries focus, and resets query scroll to top', async () => {
 const listSrc = await readFile(new URL('../entry/src/main/ets/components/ThreadList.ets', import.meta.url), 'utf8');
 const buildStart = listSrc.indexOf('  build() {');
 const listStart = listSrc.indexOf('List({ space: 0, scroller: this.listScroller })', buildStart);
 const headerCallIdx = listSrc.indexOf('this.header()', buildStart);
 assert.ok(buildStart >= 0 && listStart > buildStart, 'ThreadList build() must render List');
 assert.ok(
  headerCallIdx > buildStart && headerCallIdx < listStart,
  'ThreadList must mount this.header() above List so scrolled lists still display the search bar immediately'
 );
 assert.equal(
  listSrc.includes('ListItem() { this.header() }'),
  false,
  'ThreadList must not bury this.header() as a virtualized ListItem at index 0'
 );

 const focusHelper = source.slice(
  source.indexOf('  private focusListSearchSoon('),
  source.indexOf('  private focusChatSearchSoon(')
 );
 const toggleHelper = source.slice(
  source.indexOf('  private toggleHomeSearch('),
  source.indexOf('  private usesSplitView(')
 );
 const scrollHelpers = source.slice(
  source.indexOf('  private recordThreadListScrollPosition('),
  source.indexOf('  private focusComposerSoon(')
 );
 const queryHelper = source.slice(
  source.indexOf('  private setThreadQuery('),
  source.indexOf('  private filterProjectKey(')
 );
 const compiled = ts.transpileModule(
  `return class { ${scrollHelpers}\n${focusHelper}\n${toggleHelper}\n${queryHelper} }`,
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
 ).outputText;
 const SearchPage = new Function(compiled)();

 const focusCalls = [];
 let focusAttempts = 0;
 const scrolledTo = [];
 let stopEditingCount = 0;
 let rebuildCount = 0;
 let currentY = 1280;
 const page = Object.assign(new SearchPage(), {
  alive: true,
  page: 'sessions',
  panelOpen: false,
  searchOpen: false,
  searchFocused: false,
  searchComposingText: false,
  threadQuery: '',
  threadSearchHits: {},
  threadSearchTargets: {},
  searchTimer: 0,
  searchGeneration: 0,
  savedThreadListScrollY: 0,
  savedThreadListFirstIndex: 0,
  usesSplitView: () => false,
  splitSidebarVisible: () => false,
  rebuildWorkspace: () => { rebuildCount += 1; },
  threadSearchController: { stopEditing: () => { stopEditingCount += 1; } },
  threadListScroller: {
   currentOffset: () => ({ yOffset: currentY }),
   scrollTo: (opts) => { scrolledTo.push(opts); currentY = opts.yOffset; },
   scrollToIndex: (idx) => { scrolledTo.push({ index: idx }); }
  },
  getUIContext: () => ({
   getFocusController: () => ({
    requestFocus: (id) => {
     focusAttempts += 1;
     if (focusAttempts === 1) throw new Error('150003 not on tree yet');
     focusCalls.push(id);
    }
   })
  })
 });

 // Opening search while scrolled down focuses thread-search (retrying once on transient mount error) without shifting list scroll
 page.toggleHomeSearch();
 assert.equal(page.searchOpen, true);
 assert.deepEqual(scrolledTo, []);
 await new Promise((r) => setTimeout(r, 180));
 assert.equal(focusAttempts, 2);
 assert.deepEqual(focusCalls, ['thread-search']);

 // Typing a query captures the pre-search offset and scrolls results to the top
 page.setThreadQuery('f');
 assert.equal(page.savedThreadListScrollY, 1280);
 assert.equal(currentY, 0);
 assert.deepEqual(scrolledTo, [{ xOffset: 0, yOffset: 0, animation: false }]);
 assert.equal(rebuildCount, 1);

 // Clearing query and toggling search closed stops editing and clears composing state
 page.setThreadQuery('');
 page.searchFocused = true;
 page.searchComposingText = true;
 page.toggleHomeSearch();
 assert.equal(page.searchOpen, false);
 assert.equal(page.searchFocused, false);
 assert.equal(page.searchComposingText, false);
 assert.equal(stopEditingCount, 1);
});
