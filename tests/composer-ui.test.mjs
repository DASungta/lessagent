import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compile, threadItemsUrl, floatingStatusUrl} from './load-core.mjs';
const { emptyWorkMap, emptyLiveThinkingRow } = await import(threadItemsUrl);
const { emptyFloatingCapsule } = await import(floatingStatusUrl);
const source=await readFile(new URL('../entry/src/main/ets/pages/Index.ets',import.meta.url),'utf8');
const methods=source.slice(source.indexOf('  private draftKey()'),source.indexOf('  private openTaskSettings()'));
const emptyWorkspace=()=>({mode:'local',branch:'',worktreePath:'',startFromOrigin:true});
const draftSettings=d=>({modelSelection:d.modelSelection,runtimeMode:d.runtimeMode,interactionMode:d.interactionMode});
let counter=0;
const util={generateRandomUUID:()=>`draft-${++counter}`};
const draftStore={async save(){}};
const client={bindDraftAttachments(){}};
const Page=new Function('client','util','emptyWorkspace','draftSettings','draftStore','emptyWorkMap','emptyFloatingCapsule','emptyLiveThinkingRow',compile('return class { '+methods+' }'))(client,util,emptyWorkspace,draftSettings,draftStore,emptyWorkMap,emptyFloatingCapsule,emptyLiveThinkingRow);
function page(localId='a') {
  return Object.assign(new Page(),{selectedLocalId:localId,threadId:'old',draftMode:false,projectId:'old-project',prompt:'old text',
    remembered:[],rememberProject:function(id){this.remembered.push(id)},activeDraftId:'',draftRecords:[],textDrafts:new Map(),settingsDrafts:new Map(),contextDrafts:new Map(),models:[{instanceId:'codex',model:'m'}],
    source:{update(){}},picker:{clear(){}},panelOpen:true,draftWorkspace:emptyWorkspace(),draftContext:[],attachments:[],
    branches:[],branchesLoading:false,commandPanel:'',sendMode:'auto',messages:[],actions:[],tools:[],linkItems:[],queued:[],
    extraPlans:[],extraSubagents:[],extraGuest:undefined,extraUsage:undefined,draftEnvironment:()=> 'env-a',
    loadBranches:async()=>{}, stopBrowserPreviewWatch(){}, newDraftDefaults:async()=>({runtimeMode:'approval-required',workspace:emptyWorkspace()}),
    persistDraft:async function(){const r=this.draftRecord();if(r)this.draftRecords=[r,...this.draftRecords.filter(d=>d.draftId!==r.draftId)];},
    taskSettings:{modelSelection:{instanceId:'codex',model:'m'},runtimeMode:'approval-required',interactionMode:'default'}});
}
test('choosing a project opens a local draft without a server create, preserving the previous thread composer',async()=>{
 const p=page();await p.beginDraft('new-project');
 assert.deepEqual(p.remembered,['new-project']);assert.equal(p.page,'chat');assert.equal(p.draftMode,true);assert.equal(p.threadId,'');assert.equal(p.projectId,'new-project');assert.equal(p.prompt,'');
 assert.equal(p.textDrafts.get('a\nT:old'),'old text');assert.equal(p.panelOpen,false);assert.deepEqual(p.messages,[]);assert.deepEqual(p.actions,[]);
 assert.equal(p.draftRecords.length,1);assert.equal(p.draftRecords[0].draftId,p.activeDraftId);assert.equal(p.draftRecords[0].projectId,'new-project');
});
test('draft text, model and workspace survive project changes without colliding across environments',async()=>{
 const p=page();await p.beginDraft('p');const first=p.activeDraftId;p.prompt='draft A';
 p.taskSettings={modelSelection:{instanceId:'codex',model:'m',options:[{id:'effort',value:'high'}]},runtimeMode:'approval-required',interactionMode:'plan'};
 p.draftWorkspace={mode:'worktree',branch:'main',worktreePath:'',startFromOrigin:true};
 await p.beginDraft('q');p.prompt='draft Q';await p.beginDraft('p',first);
 assert.equal(p.prompt,'draft A');assert.equal(p.taskSettings.interactionMode,'plan');assert.equal(p.draftWorkspace.mode,'worktree');
 p.selectedLocalId='b';p.draftMode=false;await p.beginDraft('p');assert.equal(p.prompt,'');assert.equal(p.taskSettings.interactionMode,'default');
 assert.equal(p.draftRecords.find(d=>d.draftId===first).text,'draft A');
});
test('a draft cannot replace another composer while its first send is pending or unresolved',async()=>{
 for(const state of [{busy:true},{unknown:true}]){
  const p=page();Object.assign(p,state);await p.beginDraft('new');assert.equal(p.projectId,'old-project');assert.equal(p.prompt,'old text');assert.equal(p.draftMode,false);
 }
});
const sendMethod=source.slice(source.indexOf('  private async send()'),source.indexOf('  private async stop()'));
test('unknown first submission transfers its draft to the allocated thread without resurrecting it as a new task',async()=>{
 const owner={recovery:{threadId:'allocated',pendingId:'m'},attachments:[],async launch(){throw Error('lost acknowledgement')}};
 const voiceSession={blocksSubmission:()=>false};
 const SendPage=new Function('client','voiceSession',compile('return class { '+sendMethod+' }'))(owner,voiceSession);
 const settings={modelSelection:{instanceId:'codex',model:'m'},runtimeMode:'approval-required',interactionMode:'default'};
 const draft={draftId:'d1',localId:'a',projectId:'p',text:'first'};
 const p=Object.assign(new SendPage(),{selectedLocalId:'a',draftMode:true,activeDraftId:'d1',projectId:'p',prompt:'first',taskSettings:settings,
   draftWorkspace:emptyWorkspace(),draftContext:[],draftRecords:[draft],textDrafts:new Map(),drafts:new Map([['a\nD:d1','first']]),settingsDrafts:new Map(),
  contextDrafts:new Map(),
   draftKey:()=> 'a\nD:d1',deleteDraft:async()=>{},incomingPairing(){},persistDraft:async()=>{}});
 await p.send();assert.equal(p.draftMode,false);assert.equal(p.threadId,'allocated');
 assert.equal(p.textDrafts.get('a\nT:allocated'),'first');
});

test('send() blocks submission across button and hardware keyboard while voice session is active for current draft',async()=>{
 let sent=0;
 const owner={attachments:[],async send(){sent++},async launch(){sent++}};
 const blockedSession={blocksSubmission:(key)=>key==='a\nT:active'};
 const SendPage=new Function('client','voiceSession',compile('return class { '+sendMethod+' }'))(owner,blockedSession);
 const p=Object.assign(new SendPage(),{selectedLocalId:'a',draftMode:false,threadId:'active',prompt:'hello',draftContext:[],
   textDrafts:new Map(),contextDrafts:new Map(),draftKey:()=> 'a\nT:active',incomingPairing(){}});
 await p.send();
 assert.equal(sent,0);
 assert.equal(p.busy,undefined);
});

test('new drafts consume resolved defaults while restored drafts keep their saved choices',async()=>{
 const p=page();let reads=0;
 p.newDraftDefaults=async()=>{reads++;return {runtimeMode:'auto-accept-edits',workspace:{mode:'worktree',branch:'',worktreePath:'',startFromOrigin:false}}};
 await p.beginDraft('p');const id=p.activeDraftId;
 assert.equal(p.taskSettings.runtimeMode,'auto-accept-edits');assert.equal(p.draftWorkspace.mode,'worktree');assert.equal(p.draftWorkspace.startFromOrigin,false);
 p.newDraftDefaults=async()=>{throw Error('must not read for existing draft')};
 await p.beginDraft('p',id);assert.equal(reads,1);assert.equal(p.taskSettings.runtimeMode,'auto-accept-edits');
});
test('defaults failure leaves the old composer intact and concurrent new draft cannot overtake its read',async()=>{
 const p=page();let reject;let reads=0;
 p.newDraftDefaults=async()=>{reads++;return await new Promise((_,r)=>{reject=r})};
 const pending=p.beginDraft('p');assert.equal(p.busy,true);
 await p.beginDraft('q');assert.equal(reads,1);
 reject(Error('environment changed'));await pending;
 assert.equal(p.busy,false);assert.equal(p.draftMode,false);assert.equal(p.projectId,'old-project');assert.equal(p.prompt,'old text');assert.equal(p.draftRecords.length,0);
});

test('defaults read is bound to selected environment and project until it returns',async()=>{
 const helper=source.slice(source.indexOf('  private async newDraftDefaults('),source.indexOf('  private async beginDraft('));
 for(const mutate of [p=>p.selectedLocalId='other',p=>p.page='home',p=>p.scopedProjects[0].workspaceRoot='/changed']) {
  let finish;
  const owner={ready:true,generationValue:()=>3};
  const ReadPage=new Function('client','readDraftDefaults',compile('return class { '+helper+' }'))(owner,async()=>await new Promise(r=>finish=r));
  const p=Object.assign(new ReadPage(),{selectedLocalId:'e',page:'choose-project',scopedProjects:[{id:'p',localId:'e',environmentId:'env',workspaceRoot:'/repo',archivedAt:''}],scopedThreads:[]});
  const pending=p.newDraftDefaults('p');mutate(p);finish({runtimeMode:'auto',workspace:emptyWorkspace()});
  await assert.rejects(pending,/变化/);
 }
});

test('draft mode exposes project switching and retargets active drafts across projects and environments',async()=>{
 assert.match(source,/accessibilityDescription\('切换项目'\)\.onClick\(\(\) => this\.openProjectPicker\(false, true\)\)/);
 assert.match(source,/label:\s*'切换项目'[\s\S]*?onTap:\s*\(\) => this\.openProjectPicker\(false, true\)/);
 assert.match(source,/if \(this\.draftMode\) this\.openProjectPicker\(false, true\);/);

 const pickerMethods = source.slice(source.indexOf('  private openProjectPicker('), source.indexOf('  private pickerGroups(')) +
   '\n' + source.slice(source.indexOf('  private closeProjectPicker('), source.indexOf('  private async chooseProject('));
 const PickerPage = new Function(compile('return class { ' + pickerMethods + ' }'))();
 const picker = Object.assign(new PickerPage(), {
   keyboard: { reset() {} }, ready: true, environmentEntries: [], draftMode: true, activeDraftId: 'd-active',
   draftSaveTimer: 0, draftRecords: [{ draftId: 'd-active', text: 'stale' }],
   draftRecord: () => ({ draftId: 'd-active', text: 'fresh typed text' }),
   persistDraft: async () => {}, page: 'chat', panelOpen: true, choosingShare: false, pendingDraftId: '', projectPickerReturn: 'sessions'
 });
 picker.openProjectPicker(false, true);
 assert.equal(picker.page, 'choose-project');
 assert.equal(picker.pendingDraftId, 'd-active');
 assert.equal(picker.projectPickerReturn, 'chat');
 assert.equal(picker.panelOpen, false);
 assert.equal(picker.draftRecords[0].text, 'fresh typed text');
 picker.closeProjectPicker();
 assert.equal(picker.page, 'chat');
 assert.equal(picker.pendingDraftId, '');
 assert.equal(picker.projectPickerReturn, 'sessions');

 const p = page('env-a');
 await p.beginDraft('proj-a');
 const activeId = p.activeDraftId;
 p.prompt = 'keep this prompt';
 p.draftWorkspace = { mode: 'worktree', branch: 'feat-old', worktreePath: '/old/wt', startFromOrigin: false };
 p.draftContext = [
   { version: 1, kind: 'mention', contextId: 'm1', label: 'old.ts', payload: { path: 'old.ts' } },
   { version: 1, kind: 'skill', contextId: 's1', label: 'skill:test', payload: { name: 'test' } }
 ];
 client.attachments = [{ type: 'image', id: 'att-1', name: 'a.png', mimeType: 'image/png', sizeBytes: 123 }];
 p.attachments = client.attachments.slice();
 await p.persistDraft();

 p.newDraftDefaults = async (projectId) => ({
   runtimeMode: projectId === 'proj-b' ? 'auto-accept-edits' : 'full-access',
   workspace: { mode: 'local', branch: 'main', worktreePath: '', startFromOrigin: true }
 });
 const sameEnvProject = { id: 'proj-b', label: 'Project B', localId: 'env-a', environmentId: 'env-a' };
 const retargetedSame = await p.retargetDraft(sameEnvProject, activeId);
 assert.equal(retargetedSame, true);
 assert.equal(p.projectId, 'proj-b');
 assert.equal(p.activeDraftId, activeId);
 assert.equal(p.draftRecords.length, 1);
 assert.equal(p.prompt, 'keep this prompt');
 assert.deepEqual(p.draftWorkspace, { mode: 'local', branch: 'main', worktreePath: '', startFromOrigin: true });
 assert.deepEqual(p.draftContext.map(item => item.kind), ['skill']);
 assert.equal(p.attachments.length, 1);
 assert.equal(p.remembered[p.remembered.length - 1], 'proj-b');

 p.selectedLocalId = 'env-b';
 p.draftEnvironment = () => 'eid-b';
 p.models = [{ instanceId: 'claude', model: 'sonnet' }];
 const otherEnvProject = { id: 'proj-c', label: 'Project C', localId: 'env-b', environmentId: 'eid-b' };
 const retargetedOther = await p.retargetDraft(otherEnvProject, activeId);
 assert.equal(retargetedOther, true);
 assert.equal(p.projectId, 'proj-c');
 assert.equal(p.prompt, 'keep this prompt');
 assert.equal(p.attachments.length, 0);
 assert.deepEqual(p.taskSettings.modelSelection, { instanceId: 'claude', model: 'sonnet' });
 assert.equal(p.taskSettings.runtimeMode, 'full-access');
 assert.match(p.status, /附件未带入/);
});

test('composer starts single-line with icon-only model trigger, expands to stacked layout with bounded long model names, and consolidates actions inside plus menu', () => {
 assert.doesNotMatch(source, /app\.media\.ui_image/);
 assert.doesNotMatch(source, /composerToolsOpen/);
 assert.match(source, /Stack\(\{ alignContent: Alignment\.BottomStart \}\)[\s\S]*?Image\(\$r\('app\.media\.ui_plus'\)\)[\s\S]*?if \(!this\.composerExpanded\)[\s\S]*?ProviderLogo[\s\S]*?this\.expandedModelMaxLabelWidth\(\)[\s\S]*?this\.expandedModelMaxSummaryWidth\(\)[\s\S]*?this\.expandedModelMaxButtonWidth\(\)[\s\S]*?this\.openTaskSettings\(\)[\s\S]*?TextArea\(\{[\s\S]*?controller: this\.composerController[\s\S]*?\.width\(this\.composerExpanded \? '100%' : this\.compactEditorGeometry\(\)\.widthVp\)/);
 assert.equal((source.match(/TextArea\(\{\s*placeholder: this\.draftMode/g) || []).length, 1, 'single mounted TextArea preserves focus and IME composition across single-line/expanded transitions');
 assert.match(source, /\.bindMenu\(this\.composerAttachmentMenu\(\s*this\.uploadingAttachment,\s*this\.canRetryAttachment,\s*this\.attachments\.length > 0,\s*this\.draftMode,\s*this\.sendMode,\s*this\.queued\.length,\s*this\.threadRunning\s*\)\)/);

 const menuMethod = source.slice(
  source.indexOf('  private composerAttachmentMenu('),
  source.indexOf('  private async acknowledge()')
 );
 const MenuPage = new Function(compile('return class { ' + menuMethod + ' }'))();
 const page = new MenuPage();

 assert.deepEqual(
  page.composerAttachmentMenu(false, false, false, false, 'auto', 0, false).map((item) => item.value),
  ['从图库选择', '选择文件', '文件与提及 @', '命令 /', '技能', '语音输入', '粘贴结构化上下文', '队列']
 );
 assert.deepEqual(
  page.composerAttachmentMenu(false, false, false, true, 'auto', 0, false).map((item) => item.value),
  ['从图库选择', '选择文件', '文件与提及 @', '命令 /', '技能', '语音输入', '粘贴结构化上下文']
 );
 assert.deepEqual(
  page.composerAttachmentMenu(true, false, false, false, 'auto', 0, false).map((item) => item.value),
  ['取消上传', '粘贴结构化上下文']
 );
 assert.deepEqual(
  page.composerAttachmentMenu(false, true, false, false, 'auto', 2, true).map((item) => item.value),
  ['从图库选择', '选择文件', '重试上传', '文件与提及 @', '命令 /', '技能', '语音输入', '粘贴结构化上下文', '队列 (2)', '排队发送', '引导运行']
 );
 assert.deepEqual(
  page.composerAttachmentMenu(false, false, true, false, 'queue', 1, true).map((item) => item.value),
  ['从图库选择', '选择文件', '文件与提及 @', '命令 /', '技能', '语音输入', '粘贴结构化上下文', '队列 (1)', '恢复自动发送', '清空附件']
 );
});

test('new drafts adopt resolved defaultModelSelection with options and retarget uncustomized drafts across projects', async () => {
  const clientWithConfig = {
    bindDraftAttachments() {},
    config: {
      providers: [
        { instanceId: 'codex', driver: 'codex' },
        { instanceId: 'antigravity', driver: 'antigravity' }
      ],
      settings: {
        projectSettingsOverrides: {
          'proj-disabled': { providerInstances: { antigravity: { enabled: false } } }
        }
      }
    }
  };
  const ConfiguredPage = new Function('client', 'util', 'emptyWorkspace', 'draftSettings', 'draftStore', 'emptyWorkMap', 'emptyFloatingCapsule', 'emptyLiveThinkingRow',
    compile('return class { ' + methods + ' }'))(clientWithConfig, util, emptyWorkspace, draftSettings, draftStore, emptyWorkMap, emptyFloatingCapsule, emptyLiveThinkingRow);
  const p = Object.assign(new ConfiguredPage(), {
    selectedLocalId: 'env-a', threadId: '', draftMode: false, projectId: '', prompt: '',
    remembered: [], rememberProject() {}, activeDraftId: '', draftRecords: [],
    textDrafts: new Map(), settingsDrafts: new Map(), contextDrafts: new Map(),
    models: [{ instanceId: 'codex', model: 'grok' }, { instanceId: 'antigravity', model: 'gemini-4-neon' }, { instanceId: 'codex', model: 'deepseek' }],
    source: { update() {} }, picker: { clear() {} }, panelOpen: false, draftWorkspace: emptyWorkspace(),
    draftContext: [], attachments: [], branches: [], branchesLoading: false, commandPanel: '', sendMode: 'auto',
    messages: [], actions: [], tools: [], linkItems: [], queued: [], extraPlans: [], extraSubagents: [],
    extraGuest: undefined, extraUsage: undefined, draftEnvironment: () => 'env-a', loadBranches: async () => {},
    stopBrowserPreviewWatch() {},
    persistDraft: async function() { const r = this.draftRecord(); if (r) this.draftRecords = [r, ...this.draftRecords.filter(d => d.draftId !== r.draftId)]; },
    taskSettings: { modelSelection: { instanceId: '', model: '' }, runtimeMode: 'approval-required', interactionMode: 'default' },
    newDraftDefaults: async (projectId) => ({
      runtimeMode: 'full-access',
      workspace: emptyWorkspace(),
      modelSelection: projectId === 'proj-a'
        ? { instanceId: 'antigravity', model: 'gemini-4-neon', options: [{ id: 'thought_level', value: 'xhigh' }] }
        : { instanceId: 'codex', model: 'deepseek', options: [{ id: 'reasoningEffort', value: 'max' }] }
    })
  });

  await p.beginDraft('proj-a');
  assert.deepEqual(p.taskSettings.modelSelection, { instanceId: 'antigravity', model: 'gemini-4-neon', options: [{ id: 'thought_level', value: 'xhigh' }] });
  assert.equal(p.draftModelCustomized, false);

  // Uncustomized draft switches to new project's default model when retargeted
  const draftId = p.activeDraftId;
  await p.retargetDraft({ id: 'proj-b', label: 'B', localId: 'env-a', environmentId: 'env-a' }, draftId);
  assert.deepEqual(p.taskSettings.modelSelection, { instanceId: 'codex', model: 'deepseek', options: [{ id: 'reasoningEffort', value: 'max' }] });

  // Customized draft keeps explicit model if selectable in target project, else resets to target project's default
  p.taskSettings = { ...p.taskSettings, modelSelection: { instanceId: 'antigravity', model: 'gemini-4-neon', options: [{ id: 'thought_level', value: 'high' }] } };
  p.draftModelCustomized = true;
  await p.persistDraft();
  await p.retargetDraft({ id: 'proj-a', label: 'A', localId: 'env-a', environmentId: 'env-a' }, draftId);
  assert.deepEqual(p.taskSettings.modelSelection, { instanceId: 'antigravity', model: 'gemini-4-neon', options: [{ id: 'thought_level', value: 'high' }] });
  assert.equal(p.draftModelCustomized, true);

  await p.retargetDraft({ id: 'proj-disabled', label: 'Disabled', localId: 'env-a', environmentId: 'env-a' }, draftId);
  assert.deepEqual(p.taskSettings.modelSelection, { instanceId: 'codex', model: 'deepseek', options: [{ id: 'reasoningEffort', value: 'max' }] });
  assert.equal(p.draftModelCustomized, false);
});

test('TaskSettingsPanel watches settings prop and mounts only while panelOpen is true', async () => {
  const panelSource = await readFile(new URL('../entry/src/main/ets/components/TaskSettingsPanel.ets', import.meta.url), 'utf8');
  assert.match(panelSource, /@Prop\s+@Watch\('syncSettings'\)\s+settings:\s*TaskSettings\b/);
  assert.match(source, /this\.panelOpen\s*&&\s*this\.panel\s*===\s*'task-settings'/);
  // Favorite star button must use a zero-padding container Button so default 16vp button padding never clips the glyph
  assert.doesNotMatch(panelSource, /Button\(this\.isFavorite\(model\)/);
  assert.match(panelSource, /Button\(\{\s*type:\s*ButtonType\.Normal,\s*stateEffect:\s*true\s*\}\)\s*\{\s*Text\(this\.isFavorite\(model\)\s*\?\s*'★'\s*:\s*'☆'\)[\s\S]*?\.width\(44\)[\s\S]*?\.padding\(0\)[\s\S]*?\.flexShrink\(0\)/);
});

test('composer TextArea and other multiline editors allow native scrolling and newlines without clipping MaxLinesMode.SCROLL', async () => {
  const checkedFiles = [
    '../entry/src/main/ets/pages/Index.ets',
    '../entry/src/main/ets/components/RequestCard.ets',
    '../entry/src/main/ets/components/ProjectWorktreeSettingsPanel.ets',
    '../entry/src/main/ets/components/ShareImportPanel.ets'
  ];
  for (const rel of checkedFiles) {
    const content = await readFile(new URL(rel, import.meta.url), 'utf8');
    assert.doesNotMatch(content, /MaxLinesMode\.SCROLL/, `${rel} should use constraintSize maxHeight instead of MaxLinesMode.SCROLL`);
  }
  assert.match(source, /\.id\('composer-input'\)[\s\S]*?\.enterKeyType\(EnterKeyType\.NEW_LINE\)[\s\S]*?\.constraintSize\(\{\s*minHeight:\s*this\.composerExpanded\s*\?\s*46\s*:\s*38,\s*maxHeight:\s*156\s*\}\)[\s\S]*?\.barState\(BarState\.Auto\)/);
  assert.match(source, /ComposerAttachmentStrip\(\{[\s\S]*?attachments:\s*this\.attachments[\s\S]*?uploading:\s*this\.uploadingAttachment[\s\S]*?previewUris:\s*this\.attachmentPreviewMap[\s\S]*?onOpenAttachment:\s*\(item:\s*DraftAttachment\)\s*=>\s*\{\s*void this\.openAttachmentItem\(item\);\s*\}/);
  const stripSource = await readFile(new URL('../entry/src/main/ets/components/ComposerAttachmentStrip.ets', import.meta.url), 'utf8');
  assert.match(stripSource, /ImageFit\.Cover/);
  assert.match(stripSource, /composerAttachmentExtensionBadge/);
  assert.match(stripSource, /formatAttachmentSize/);
});

test('QueuePanel ForEach key uses structured JSON serialization of mutable display fields so queued-run.edit re-renders without delimiter collisions', async () => {
  const queueSource = await readFile(new URL('../entry/src/main/ets/components/QueuePanel.ets', import.meta.url), 'utf8');
  assert.match(queueSource, /private queueRowKey\(run: QueuedRun\): string\s*\{\s*return JSON\.stringify\(/);
  assert.match(queueSource, /this\.queueRowKey\(run\)/);
  assert.doesNotMatch(queueSource, /\},\s*\(run:\s*QueuedRun\)\s*=>\s*run\.id\)/);
  // Prove ["a,b","c"] vs ["a","b,c"] produce distinct keys
  const key = (attachments) => JSON.stringify(['r1', 0, false, false, null, attachments, 'hi']);
  assert.notEqual(key(['a,b', 'c']), key(['a', 'b,c']));
});

test('inline voice composer keeps waveform isolated in ComposerVoiceBar, retires fullscreen VoiceInputPanel, and never disables TextArea', async () => {
  const voiceBarSource = await readFile(new URL('../entry/src/main/ets/components/ComposerVoiceBar.ets', import.meta.url), 'utf8');
  const pillSource = await readFile(new URL('../entry/src/main/ets/components/FloatingVoicePill.ets', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /VoiceInputPanel/);
  assert.doesNotMatch(source, /page\s*===\s*'voice'/);
  assert.doesNotMatch(source, /@State[\s\S]{0,40}waveformLevels/);
  assert.match(voiceBarSource, /@State\s+private\s+waveformLevels:\s*number\[\]/);
  assert.match(source, /ComposerVoiceBar\(\{/);
  assert.match(source, /ComposerVoiceBanner\(\{/);
  assert.match(source, /FloatingVoicePill\(\{/);
  assert.match(source, /requestPermissionOnSetting\(context,\s*\['ohos\.permission\.MICROPHONE'\]\)/);
  assert.match(source, /voiceSession\.onEnvironmentsChanged\(\)/);
  assert.match(source, /if \(voiceSession\.blocksSubmission\(this\.draftKey\(\)\)\) return;/);
  assert.match(pillSource, /formatVoiceElapsed/);
  // Composer TextArea must not set .enabled(false) during voice recording
  const textAreaBlock = source.slice(source.indexOf("TextArea({\n          placeholder: this.draftMode"), source.indexOf(".backgroundColor(Color.Transparent).accessibilityText('消息输入框')"));
  assert.doesNotMatch(textAreaBlock, /\.enabled\(false\)/);
  // liveTranscript is isolated inside ComposerVoiceBanner rather than passed as @Prop from Index.ets
  assert.match(voiceBarSource, /@State\s+private\s+liveTranscript:\s*string/);
  assert.match(voiceBarSource, /voiceSession\.subscribeLiveTranscript/);
  const bannerCall = source.slice(source.indexOf('ComposerVoiceBanner({'), source.indexOf('})', source.indexOf('ComposerVoiceBanner({')) + 2);
  assert.doesNotMatch(bannerCall, /liveTranscript:/);
  // Stop button stays accessible inside ComposerVoiceBar during active runs
  assert.match(voiceBarSource, /@Prop\s+showStopButton:\s*boolean/);
  assert.match(source, /showStopButton:\s*!this\.draftMode && this\.threadRunning && !this\.busy && !this\.unknown/);
  // FloatingVoicePill absorbs pill-body touches without blocking its child buttons, and uses dynamic bottom offset
  assert.doesNotMatch(pillSource, /HitTestMode\.Block/);
  assert.match(pillSource, /\.hitTestBehavior\(HitTestMode\.Default\)[\s\S]*?\.onClick\(\(\) => \{\}\)/);
  assert.match(source, /bottomOffset:\s*this\.floatingVoiceBottomOffset\(\)/);
  // panelOpen watches syncVoiceFocus and unfocuses currentVoiceOwnerKey
  assert.match(source, /@State\s+@Watch\('syncVoiceFocus'\)\s+panelOpen:\s*boolean/);
  assert.match(source, /if \(this\.page !== 'chat' \|\| this\.panelOpen\) return null;/);
  // Preserved transcript blocks starting a new voice session before copy/dismiss
  assert.match(source, /if \(voiceSession\.hasPreservedTranscript\(\)\)/);
  // First permission denial offers requestPermissionOnSetting directly
  assert.match(source, /return \{ granted, canAskAgain: false \};/);
});

test('persistDraft updates draftRecords before awaiting save so concurrent background voice commit is never reverted, and DraftStore serializes concurrent saves', async () => {
  // 1. Real persistDraft from Index.ets with slow async draftStore.save
  let resolveSlowSave;
  const savedSnapshots = [];
  const slowStore = {
    save(rows) {
      savedSnapshots.push(rows.map((r) => ({ draftId: r.draftId, text: r.text })));
      if (!resolveSlowSave) {
        return new Promise((r) => { resolveSlowSave = r; });
      }
      return Promise.resolve();
    }
  };
  const RealDraftPage = new Function(
    'client', 'util', 'emptyWorkspace', 'draftSettings', 'draftStore', 'emptyWorkMap', 'emptyFloatingCapsule', 'emptyLiveThinkingRow',
    compile('return class { ' + methods + ' }')
  )(client, util, emptyWorkspace, draftSettings, slowStore, emptyWorkMap, emptyFloatingCapsule, emptyLiveThinkingRow);
  const p = Object.assign(new RealDraftPage(), {
    selectedLocalId: 'e1', draftMode: true, activeDraftId: 'draft-b', projectId: 'p1', prompt: 'edited B',
    draftRecords: [
      { draftId: 'draft-a', localId: 'e1', environmentId: 'env1', projectId: 'p1', text: 'old A', attachments: [], context: [], updatedAt: 1 },
      { draftId: 'draft-b', localId: 'e1', environmentId: 'env1', projectId: 'p1', text: 'old B', attachments: [], context: [], updatedAt: 1 }
    ],
    draftContext: [], draftWorkspace: emptyWorkspace(), draftModelCustomized: false,
    taskSettings: { modelSelection: { instanceId: 'c', model: 'm' }, runtimeMode: 'auto', interactionMode: 'default' },
    draftEnvironment: () => 'env1'
  });
  client.attachments = [];
  const slowPersist = p.persistDraft();
  // While draftStore.save for draft-b is still in flight, background voice commit updates draft-a in draftRecords
  p.draftRecords = p.draftRecords.map((d) => d.draftId === 'draft-a' ? { ...d, text: 'voice A' } : d);
  resolveSlowSave();
  await slowPersist;
  assert.equal(p.draftRecords.find((d) => d.draftId === 'draft-a').text, 'voice A');
  assert.equal(p.draftRecords.find((d) => d.draftId === 'draft-b').text, 'edited B');

  // 2. Real DraftStore serializes queued saves and recovers after a write error
  const draftStoreSrc = (await readFile(new URL('../entry/src/main/ets/storage/DraftStore.ets', import.meta.url), 'utf8'))
    .replace(/^import .*;\n/gm, '').replace(/^export /gm, '');
  let failOnce = true;
  const writes = [];
  let tmpContent = '';
  const mockFileIo = {
    OpenMode: { CREATE: 1, READ_WRITE: 2, TRUNC: 4 },
    openSync: () => ({ fd: 1 }),
    writeSync: (_fd, content) => {
      if (failOnce) {
        failOnce = false;
        throw new Error('transient disk error');
      }
      tmpContent = content;
    },
    fsyncSync: () => {},
    closeSync: () => {},
    readTextSync: () => tmpContent,
    renameSync: () => { writes.push(JSON.parse(tmpContent).drafts.map((d) => d.text)); }
  };
  const DraftStoreKlass = new Function('fileIo', 'composerDraft', 'record', 'objects', compile(draftStoreSrc) + '\nreturn DraftStore;')(
    mockFileIo, (d) => d, (v) => v, (v) => v
  );
  const store = new DraftStoreKlass('/tmp');
  const p1 = store.save([{ text: 'first-fails' }]);
  const p2 = store.save([{ text: 'second-ok' }]);
  const p3 = store.save([{ text: 'third-final' }]);
  await assert.rejects(p1, /transient disk error/);
  await Promise.all([p2, p3]);
  assert.deepEqual(writes, [['second-ok'], ['third-final']]);
});

test('commitVoiceDraft defers caretPosition after ArkUI render and cancels if draft switches before 16ms frame', async () => {
  const { parseVoiceOwnerKey } = await import('../entry/src/main/ets/protocol/Voice.ts');
  const voiceHostSlice = source.slice(
    source.indexOf('  private readVoiceDraft('),
    source.indexOf('  private async startInlineVoiceInput(')
  );
  const HostPage = new Function('MAX_SHARED_TEXT_CHARS', 'parseVoiceOwnerKey', 'draftStore', compile('return class { ' + voiceHostSlice + ' }'))(
    1000, parseVoiceOwnerKey, { async save() {} }
  );
  const carets = [];
  let currentKey = 'e\nT:t1';
  const p = Object.assign(new HostPage(), {
    alive: true, busy: false, unknown: false, prompt: 'hello world',
    composerCursor: 5, composerSelectionEnd: 5,
    draftKey: () => currentKey,
    composerController: { caretPosition: (n) => carets.push(n) },
    scheduleDraftSave: () => {}
  });
  assert.equal(p.commitVoiceDraft('e\nT:t1', 'hello 语音 world', { start: 8, end: 8 }), 'committed');
  assert.deepEqual(carets, [8]);
  assert.equal(p.pendingVoiceCaretPos, 8);
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(carets, [8, 8]);
  assert.equal(p.pendingVoiceCaretPos, -1);

  // Switching drafts before 16ms cancels deferred caret override
  carets.length = 0;
  assert.equal(p.commitVoiceDraft('e\nT:t1', 'hello 语音二 world', { start: 9, end: 9 }), 'committed');
  currentKey = 'e\nT:t2';
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(carets, [9], 'deferred caretPosition must not apply after switching drafts');
});

test('Phase 2a/2b/3 Voice UI wiring: SettingsPanel voice route, VoiceSettingsPanel fail-closed & YAGNI, ComposerVoiceBar skip/elapsed, FloatingVoicePill post_processing, and Index thin bridge', async () => {
  const voiceBarSrc = await readFile(new URL('../entry/src/main/ets/components/ComposerVoiceBar.ets', import.meta.url), 'utf8');
  const pillSrc = await readFile(new URL('../entry/src/main/ets/components/FloatingVoicePill.ets', import.meta.url), 'utf8');
  const settingsSrc = await readFile(new URL('../entry/src/main/ets/components/SettingsPanel.ets', import.meta.url), 'utf8');
  const voiceSettingsSrc = await readFile(new URL('../entry/src/main/ets/components/VoiceSettingsPanel.ets', import.meta.url), 'utf8');

  // ComposerVoiceBar isolates transcribing elapsed timer & supports post_processing skip + retry-upload label + voice-settings action
  assert.match(voiceBarSrc, /subscribeTranscribingElapsed/);
  assert.match(voiceBarSrc, /phase === 'post_processing'/);
  assert.match(voiceBarSrc, /onSkipPostProcessing/);
  assert.match(voiceBarSrc, /hasRetryBuffer \? '重试转写' : '重试'/);
  assert.match(voiceBarSrc, /errorAction === 'voice-settings'/);

  // FloatingVoicePill handles post_processing skip and voice-settings shortcut
  assert.match(pillSrc, /this\.phase === 'post_processing'/);
  assert.match(pillSrc, /onSkipPostProcessing/);
  assert.match(pillSrc, /errorAction === 'voice-settings'/);

  // SettingsPanel exposes 'voice' section and search keywords
  assert.match(settingsSrc, /else if \(this\.section === 'voice'\)/);
  assert.match(settingsSrc, /VoiceSettingsPanel\(/);
  assert.match(settingsSrc, /VOICE_SEARCH/);
  assert.match(settingsSrc, /this\.section = 'voice'/);

  // VoiceSettingsPanel fail-closes settings:write, confirms host/cloud/cleanup consent, and respects YAGNI exclusions
  assert.match(voiceSettingsSrc, /canScope\('settings:write'\) === true/);
  assert.match(voiceSettingsSrc, /AlertDialog\.show\(/);
  assert.match(voiceSettingsSrc, /cloudSpeechDisclosureText\(/);
  assert.match(voiceSettingsSrc, /setCleanupEnabled/);
  assert.doesNotMatch(voiceSettingsSrc, /speechCustomWords|removeModel|updateAcceleration|customInstructions/);

  // Index.ets stays thin: wires setEnvironmentLookup, openVoiceSettings, and skipPostProcessing without holding waveform or voice settings state
  assert.match(source, /voiceSession\.setEnvironmentLookup\(/);
  assert.match(source, /onSkipPostProcessing:\s*\(\) => voiceSession\.skipPostProcessing\(\)/);
  assert.match(source, /onOpenVoiceSettings:\s*\(\) => this\.openVoiceSettings\(\)/);
  assert.match(source, /hasRetryBuffer:\s*this\.voiceSnapshot\.hasRetryBuffer/);

  // P2-1: retry button stays visible whenever hasRetryBuffer is true (even when errorAction === 'voice-settings'),
  // FloatingVoicePill wires hasRetryBuffer & onRetry, and mic tap protects unconsumed retryBuffer
  assert.match(voiceBarSrc, /if \(this\.errorAction === 'retry' \|\| this\.hasRetryBuffer\)/);
  assert.match(pillSrc, /@Prop\s+hasRetryBuffer:\s*boolean/);
  assert.match(pillSrc, /if \(this\.hasRetryBuffer\)[\s\S]*?Text\('重试转写'\)[\s\S]*?this\.onRetry\(\)/);
  assert.match(source, /FloatingVoicePill\(\{[\s\S]*?hasRetryBuffer:\s*this\.voiceSnapshot\.hasRetryBuffer[\s\S]*?onRetry:\s*\(\) => \{\s*void voiceSession\.retry\(\);\s*\}/);
  assert.match(source, /if \(voiceSession\.hasRetainedRetryBuffer\(\)\)/);

  // P2-4: Index.update() reconciles voiceSession immediately after bindEnvironment()
  assert.match(source, /this\.bindEnvironment\(\);\s*\n\s*voiceSession\.onEnvironmentsChanged\(\);/);

  // P2-8: streaming toggle copy accurately describes native vs buffered streaming without 2-line truncation
  assert.match(voiceSettingsSrc, /控制原生流式实时字幕；缓冲流式模型仍会边录边传，断连回退整段转写/);
});

test('P2-3: VoiceSettingsPanel polling and download callbacks drop stale results after switching environment', async () => {
  const voiceSettingsSrc = await readFile(new URL('../entry/src/main/ets/components/VoiceSettingsPanel.ets', import.meta.url), 'utf8');
  const methodsSlice = voiceSettingsSrc.slice(
    voiceSettingsSrc.indexOf('  private grantTargetKey('),
    voiceSettingsSrc.indexOf('  private modelSubtitle(')
  );
  const { voiceProtocolUrl } = await import('./load-core.mjs');
  const VP = await import(voiceProtocolUrl);

  let resolvePollA;
  let resolveDownloadA;
  let pollCalls = 0;
  let intervalCb = null;
  let clearedTimer = false;
  const realSetInterval = globalThis.setInterval;
  const realClearInterval = globalThis.clearInterval;
  globalThis.setInterval = (fn) => { intervalCb = fn; return 42; };
  globalThis.clearInterval = () => { clearedTimer = true; };

  try {
    const fetchVoiceStatus = async () => ({
      supported: true, reason: '', state: 'ready', modelId: 'm-b', model: 'Model B', size: 1,
      supportsStreaming: false, supportsBufferedStreaming: false, supportsTranslation: false,
      languages: ['zh'], supportsLanguageDetection: false
    });
    const fetchVoiceModels = async (conn) => {
      pollCalls++;
      if (conn.id === 'A') {
        return new Promise((r) => { resolvePollA = r; });
      }
      return { models: [{ id: 'm-b', name: 'Model B', description: '', size: 1, languages: ['zh'], recommended: true, supportsStreaming: false, supportsLanguageDetection: false, supportsTranslation: false, active: true, state: 'installed' }] };
    };
    const downloadVoiceModel = async (conn) => {
      if (conn.id === 'A') {
        return new Promise((r) => { resolveDownloadA = r; });
      }
      return { models: [] };
    };
    const selectVoiceModel = async () => ({ models: [] });
    const cancelVoiceModelDownload = async () => ({ models: [] });

    let currentGrant = { id: 'g-a', destination: { kind: 'environment', localId: 'loc-a', environmentId: 'env-a' } };
    const voicePrefsStore = {
      getAudioGrant: () => currentGrant,
      getCleanupGrant: () => null,
      getPrefs: () => VP.defaultVoicePrefs(),
      async setAudioDestination(dest) {
        currentGrant = dest ? { id: 'g-' + dest.localId, destination: dest } : null;
        return currentGrant;
      }
    };

    const PanelKlass = new Function(
      'voicePrefsStore', 'defaultVoicePrefs', 'fetchVoiceStatus', 'fetchVoiceModels',
      'downloadVoiceModel', 'selectVoiceModel', 'cancelVoiceModelDownload',
      'VoiceAbortController', 'VoiceCancelledError', 'EnvironmentHttpError',
      'getSpeechModelDownloadOutcome', 'MODEL_POLL_INTERVAL_MS',
      compile('return class { ' + methodsSlice + ' }')
    )(
      voicePrefsStore, VP.defaultVoicePrefs, fetchVoiceStatus, fetchVoiceModels,
      downloadVoiceModel, selectVoiceModel, cancelVoiceModelDownload,
      VP.VoiceAbortController, VP.VoiceCancelledError, VP.EnvironmentHttpError,
      VP.getSpeechModelDownloadOutcome, 1500
    );

    const envA = { localId: 'loc-a', environmentId: 'env-a', label: 'Host A', enabled: true };
    const envB = { localId: 'loc-b', environmentId: 'env-b', label: 'Host B', enabled: true };
    const connA = { id: 'A', ready: true, activeEnvironmentId: () => 'env-a', supports: () => true, canScope: () => true };
    const connB = { id: 'B', ready: true, activeEnvironmentId: () => 'env-b', supports: () => true, canScope: () => true };

    const panel = Object.assign(new PanelKlass(), {
      alive: true,
      subPage: '',
      appForeground: true,
      envStateKey: '',
      accessRevision: 0,
      cleanupSwitchOn: false,
      cleanupPromptOpen: false,
      environments: [envA, envB],
      audioGrant: currentGrant,
      cleanupGrant: null,
      prefs: VP.defaultVoicePrefs(),
      notice: '',
      error: '',
      hostLoading: false,
      hostStatus: null,
      hostModels: [],
      hostError: '',
      busyModelId: '',
      downloadingModelId: '',
      hostTargetRev: 0,
      hostTargetKey: 'environment:loc-a:env-a',
      hostRequestRev: 0,
      pollTimer: -1,
      pollingInFlight: false,
      downloadAbort: undefined,
      connectionFor: (id) => (id === 'loc-a' ? connA : connB)
    });

    // Start download on Host A (also arms polling on Host A)
    const modelA = { id: 'm-a', name: 'Model A', state: 'downloadable' };
    const downloadPromiseA = panel.startHostModelDownload(modelA);
    assert.ok(intervalCb, 'polling started for Host A');
    intervalCb(); // trigger in-flight poll for Host A
    await new Promise((r) => setImmediate(r));
    assert.ok(resolvePollA && resolveDownloadA, 'both poll and download on A are in flight');

    // Switch to Host B while Host A's poll & download are still pending
    await panel.applyEnvironmentDestination(envB);
    panel.syncFromStore();
    panel.refreshSelectedHostData();
    await new Promise((r) => setImmediate(r));
    assert.equal(clearedTimer, true, 'switching environment stops Host A polling');
    assert.equal(panel.hostModels.length, 1);
    assert.equal(panel.hostModels[0].id, 'm-b');

    // Now stale Host A poll and download resolve -> MUST be dropped without polluting Host B's models or notice
    resolvePollA({ models: [{ id: 'stale-poll-a', name: 'Stale A', state: 'installed', active: true }] });
    resolveDownloadA({ models: [{ id: 'stale-dl-a', name: 'Stale DL A', state: 'installed', active: true }] });
    await downloadPromiseA;
    await new Promise((r) => setImmediate(r));

    assert.equal(panel.hostModels.length, 1);
    assert.equal(panel.hostModels[0].id, 'm-b', 'stale Host A callbacks must never overwrite Host B hostModels');
    assert.doesNotMatch(panel.notice, /Model A/);
  } finally {
    globalThis.setInterval = realSetInterval;
    globalThis.clearInterval = realClearInterval;
  }
});

test('VoiceSettingsPanel stays reactive to settings:write updates, foreground resume, and resets cleanup toggle on dialog cancel', async () => {
  const settingsSource = await readFile(new URL('../entry/src/main/ets/components/VoiceSettingsPanel.ets', import.meta.url), 'utf8');
  const settingsPanelSource = await readFile(new URL('../entry/src/main/ets/components/SettingsPanel.ets', import.meta.url), 'utf8');
  const { voiceProtocolUrl } = await import('./load-core.mjs');
  const VP = await import(voiceProtocolUrl);

  // Structural wiring: Index -> SettingsPanel -> VoiceSettingsPanel envStateKey & ForEach keys
  assert.match(source, /@State\s+voiceEnvSignature:\s*string\s*=\s*''/);
  assert.match(source, /voiceEnvSignature:\s*this\.voiceEnvSignature/);
  assert.match(source, /if\s*\(this\.page\s*===\s*'settings'\)\s*void\s*this\.refreshSessions\(\)/);
  assert.match(settingsPanelSource, /@Prop\s+voiceEnvSignature:\s*string\s*=\s*''/);
  assert.match(settingsPanelSource, /envStateKey:\s*this\.voiceEnvSignature/);
  assert.match(settingsSource, /@Prop\s+@Watch\('onEnvStateChanged'\)\s+envStateKey:\s*string\s*=\s*''/);
  assert.match(settingsSource, /@StorageLink\('t3Foreground'\)\s+@Watch\('onForegroundChanged'\)\s+appForeground:\s*boolean\s*=\s*true/);
  assert.match(settingsSource, /String\(this\.canManageSettings\(entry\)\)/);
  assert.match(settingsSource, /checked:\s*this\.cleanupSwitchOn/);

  // Behavioral test: refreshSessionAccess bumps accessRevision; cleanup Toggle cancels back to false
  const start = settingsSource.indexOf('  private grantTargetKey(');
  const end = settingsSource.indexOf('  private cleanupReadinessHint(');
  const methodsSlice = settingsSource.slice(start, end);

  let dialogConfig = null;
  let cleanupGrant = null;
  let refreshedAccessCount = 0;
  let canWrite = true;
  const AlertDialog = { show(cfg) { dialogConfig = cfg; } };
  const voicePrefsStore = {
    getAudioGrant: () => ({ id: 'g-a', destination: { kind: 'environment', localId: 'loc-a', environmentId: 'env-a' } }),
    getCleanupGrant: () => cleanupGrant,
    getPrefs: () => VP.defaultVoicePrefs(),
    async setCleanupEnabled(enabled) {
      cleanupGrant = enabled ? 'grant-cleanup' : null;
      return cleanupGrant;
    }
  };
  const PanelKlass = new Function(
    'voicePrefsStore', 'defaultVoicePrefs', 'AlertDialog', 'fetchVoiceStatus', 'fetchVoiceModels',
    'downloadVoiceModel', 'selectVoiceModel', 'cancelVoiceModelDownload',
    'VoiceAbortController', 'VoiceCancelledError', 'EnvironmentHttpError',
    'getSpeechModelDownloadOutcome', 'formatSpeechModelSize', 'MODEL_POLL_INTERVAL_MS',
    compile('return class { ' + methodsSlice + ' }')
  )(
    voicePrefsStore, VP.defaultVoicePrefs, AlertDialog,
    async () => ({ supported: true, state: 'ready', modelId: 'm1', model: 'M1' }),
    async () => ({ models: [] }),
    async () => ({ models: [] }),
    async () => ({ models: [] }),
    async () => ({ models: [] }),
    VP.VoiceAbortController, VP.VoiceCancelledError, VP.EnvironmentHttpError,
    VP.getSpeechModelDownloadOutcome, VP.formatSpeechModelSize, 1500
  );

  const envA = { localId: 'loc-a', environmentId: 'env-a', label: 'Host A', enabled: true };
  const connA = {
    ready: true,
    activeEnvironmentId: () => 'env-a',
    supports: () => true,
    canScope: (scope) => (scope === 'settings:write' ? canWrite : true),
    async refreshSessionAccess() {
      refreshedAccessCount += 1;
      canWrite = false;
    }
  };
  const panel = Object.assign(new PanelKlass(), {
    alive: true,
    subPage: '',
    appForeground: true,
    envStateKey: 'init',
    accessRevision: 0,
    cleanupSwitchOn: false,
    cleanupPromptOpen: false,
    environments: [envA],
    audioGrant: voicePrefsStore.getAudioGrant(),
    cleanupGrant: null,
    prefs: VP.defaultVoicePrefs(),
    notice: '',
    error: '',
    hostLoading: false,
    hostStatus: null,
    hostModels: [],
    hostError: '',
    busyModelId: '',
    downloadingModelId: '',
    hostTargetRev: 0,
    hostTargetKey: 'environment:loc-a:env-a',
    hostRequestRev: 0,
    pollTimer: -1,
    pollingInFlight: false,
    downloadAbort: undefined,
    stopOpenRouterSignInPolling: () => {},
    stopReadAloudCatalogFetch: () => {},
    syncReadAloudCatalogOnStateChange: () => {},
    connectionFor: () => connA
  });

  // Refreshing host data refreshes session access and bumps accessRevision so UI re-renders with revoked settings:write
  assert.equal(panel.canManageSettings(envA), true);
  panel.refreshSelectedHostData();
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(refreshedAccessCount, 1);
  assert.equal(panel.accessRevision, 1);
  assert.equal(panel.canManageSettings(envA), false);

  // Foreground resume triggers fresh session access check
  panel.appForeground = false;
  panel.onForegroundChanged();
  panel.appForeground = true;
  panel.onForegroundChanged();
  await new Promise((r) => setImmediate(r));
  assert.equal(refreshedAccessCount >= 2, true);

  // Cleanup Toggle: tapping ON opens dialog with optimistic switch=true; tapping 取消 snaps switch back to false
  panel.toggleCleanup(true);
  assert.ok(dialogConfig, 'consent dialog opened');
  assert.equal(panel.cleanupSwitchOn, true);
  dialogConfig.primaryButton.action();
  assert.equal(panel.cleanupSwitchOn, false, 'cancelling dialog must snap toggle back to OFF');
  assert.equal(panel.cleanupPromptOpen, false);

  // Backdrop cancel also snaps toggle back to false
  dialogConfig = null;
  panel.toggleCleanup(true);
  assert.equal(panel.cleanupSwitchOn, true);
  dialogConfig.cancel();
  assert.equal(panel.cleanupSwitchOn, false, 'dismissing dialog must snap toggle back to OFF');

  // Confirming dialog enables cleanup and keeps toggle ON
  dialogConfig = null;
  panel.toggleCleanup(true);
  dialogConfig.secondaryButton.action();
  await new Promise((r) => setImmediate(r));
  panel.syncFromStore();
  assert.equal(panel.cleanupGrant, 'grant-cleanup');
  assert.equal(panel.cleanupSwitchOn, true);
});
