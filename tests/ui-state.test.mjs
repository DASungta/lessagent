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
 Object.assign(page,{alive:true,loaded:false,restoringEnvironments:false,appForeground:true,registry:()=>registry,openShortcut:async()=>{},startClockTimer(){},stopClockTimer(){},rebuildWorkspace(){},refreshFloatingCapsule(){},ensureDeviceWatch(){},drainNewConnectDeviceAlerts(){},refreshLinkedWhenChanged(){},ensureBrowserPreviewWatch(){}});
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
