import { projectsUrl } from './load-projects.mjs';
const { attachPendingSubagentRequests, projectGroupRefs } = await import(projectsUrl);
import { previewTabs } from '../entry/src/main/ets/protocol/Preview.ts';
import { followUpDelivery } from '../entry/src/main/ets/protocol/Settings.ts';
globalThis.__uiFollowUpDelivery = followUpDelivery;
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import { compile, data, floatingStatusUrl, r4Url, threadItemsUrl } from './load-core.mjs';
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
const code=ts.transpileModule("const followUpDelivery=globalThis.__uiFollowUpDelivery; const runStopRequested=globalThis.__uiRunStopRequested; const formatWorktreeLayoutError=globalThis.__uiFormatWorktreeLayoutError; const workspacePrefs={followUpBehavior:'steer'}; return class { "+method+' }',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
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
 const Page=new Function(compiled)();const page=new Page();let attempts=0,reconnects=0,release;
 const registry={initialized:false,directory:{entries:[{localId:'saved',enabled:true}]},entryVisible:()=>true,onUpdate(){},
  async initialize(){if(++attempts===1)throw Error('locked');await new Promise(r=>release=r);this.initialized=true},async reconnect(){reconnects++}};
 Object.assign(page,{alive:true,loaded:false,restoringEnvironments:false,appForeground:true,registry:()=>registry,openShortcut:async()=>{},startClockTimer(){},stopClockTimer(){},rebuildWorkspace(){},refreshFloatingCapsule(){},ensureDeviceWatch(){},drainNewConnectDeviceAlerts(){},refreshLinkedWhenChanged(){},ensureBrowserPreviewWatch(){},workflowFailedSubKeys:new Map(),stopAllWorkflowSubscriptions(){},syncWorkflowsLifecycle(){}});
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
test('voice only appends to the still-bound draft and never sends',()=>{
 const method=source.slice(source.indexOf('  private insertVoice('),source.indexOf('  private shareChanged('));
 const compiled=ts.transpileModule('return class { '+method+' }',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const Page=new Function('MAX_SHARED_TEXT_CHARS',compiled)(20);const page=new Page();let saves=0;
 Object.assign(page,{voiceTarget:'e:d',draftKey:()=> 'e:d',prompt:'old',page:'voice',scheduleDraftSave:()=>saves++,send(){throw Error('must not send')}});
 page.insertVoice('new');assert.equal(page.prompt,'old\nnew');assert.equal(saves,1);assert.equal(page.page,'chat');
 page.voiceTarget='other';page.insertVoice('bad');assert.equal(page.prompt,'old\nnew');assert.equal(saves,1);
 page.voiceTarget='e:d';page.insertVoice('x'.repeat(30));assert.equal(page.prompt,'old\nnew');assert.equal(saves,1);
});
test('notification click waits for initialization and rejects an old environment identity',async()=>{
 const method=source.slice(source.indexOf('  private async openNotificationTarget('),source.indexOf('  private insertVoice('));
 const compiled=ts.transpileModule('return class { '+method+' }',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const target={localId:'e',environmentId:'env',threadId:'t'};let clears=0,opened=0;
 const Page=new Function('peekNotificationTarget','clearNotificationTarget',compiled)(()=>target,()=>clears++);
 const page=new Page();const entry={localId:'e',environmentId:'env'};const thread={localId:'e',id:'t'};
 Object.assign(page,{alive:true,loaded:false,scopedThreads:[thread],registry:()=>({directory:{entries:[entry]},entryVisible:()=>true,clients:new Map([['e',{ready:true}]])}),openScopedThread:async value=>{assert.equal(value,thread);opened++}});
 await page.openNotificationTarget();assert.equal(clears,0);
 page.loaded=true;entry.environmentId='changed';await page.openNotificationTarget();assert.equal(clears,1);assert.equal(opened,0);
 entry.environmentId='env';await page.openNotificationTarget();assert.equal(clears,2);assert.equal(opened,1);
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
  "const followUpDelivery=globalThis.__uiFollowUpDelivery; const formatWorktreeLayoutError=globalThis.__uiFormatWorktreeLayoutError; const workspacePrefs={followUpBehavior:'steer'}; return class { " + method + '\n' + restoreMethod + ' }',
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
 assert.ok(source.includes("} else if (this.page === 'workflow-run' && this.workflowReturnPage !== 'pull-requests') {"));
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
  'workflowReferencePullRequest',
  'workflowReferenceThreadId',
  'workflowSafeWebUrl',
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
  workflowsMod.workflowReferencePullRequest,
  workflowsMod.workflowReferenceThreadId,
  workflowsMod.workflowSafeWebUrl,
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

async function buildWorkflowIntegrationClass() {
 const workflowsSource = (await readFile(new URL('../entry/src/main/ets/protocol/Workflows.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
 const workflowsMod = await import(data(compile(workflowsSource)));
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
  'workflowReferencePullRequest',
  'workflowReferenceThreadId',
  'workflowSafeWebUrl',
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
  workflowsMod.workflowReferencePullRequest,
  workflowsMod.workflowReferenceThreadId,
  workflowsMod.workflowSafeWebUrl,
  linkedMod.resolveLinkedThreadOpen,
  wireMod.optionalRecord
 );
 return { Page, workflowsMod };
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
  'workflowReferencePullRequest',
  'workflowReferenceThreadId',
  'workflowSafeWebUrl',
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
  workflowsMod.workflowReferencePullRequest,
  workflowsMod.workflowReferenceThreadId,
  workflowsMod.workflowSafeWebUrl,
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
  'workflowReferencePullRequest',
  'workflowReferenceThreadId',
  'workflowSafeWebUrl',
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
  workflowsMod.workflowReferencePullRequest,
  workflowsMod.workflowReferenceThreadId,
  workflowsMod.workflowSafeWebUrl,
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
  'workflowReferencePullRequest',
  'workflowReferenceThreadId',
  'workflowSafeWebUrl',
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
  workflowsMod.workflowReferencePullRequest,
  workflowsMod.workflowReferenceThreadId,
  workflowsMod.workflowSafeWebUrl,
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
