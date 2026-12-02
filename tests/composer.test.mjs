import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {composerUrl} from './load-core.mjs';
import {ThreadState} from '../entry/src/main/ets/protocol/Wire.ts';
const {
  launchTask, validateTaskSettings, optionControls, supportedModes, queuedRuns, queueCommand, modelOptionsSummary,
  shouldExpandComposer, resolveCompactEditorGeometry, layoutExpandedModelControl,
  composerAttachmentKind, composerAttachmentExtensionBadge, formatAttachmentSize, composerContextChipLabel,
  parseProviderRuntimeModeLimits, runtimeModeLimitReasonText, runtimeModeChoices,
  sameModelSelection, queuedEditModelSelection
}=await import(composerUrl);
const config={providers:[{instanceId:'codex',driver:'codex',installed:true,enabled:true,models:[{slug:'m',capabilities:{optionDescriptors:[{id:'reasoningEffort',label:'Reasoning',type:'select',options:[{id:'high',label:'High'}]},{id:'fast',label:'Fast',type:'boolean'}]}}],supportedRuntimeModes:['approval-required','full-access']}],settings:{}};
const settings={modelSelection:{instanceId:'codex',model:'m',options:[{id:'reasoningEffort',value:'high'},{id:'fast',value:false}]},runtimeMode:'approval-required',interactionMode:'default'};
test('first send builds one launch with initial message and no client thread.create',()=>{
 const input=launchTask('c','t','m','project','first task',validateTaskSettings(config,'project',settings));
 assert.equal(input.threadId,'t');assert.equal(input.initialMessage.messageId,'m');assert.equal(input.initialMessage.text,'first task');assert.equal(input.workspaceStrategy.type,'root');assert.deepEqual(input.modelSelection,settings.modelSelection);assert.equal(input.creationSource,'mobile');assert.equal(input.bootstrap,undefined);
 assert.throws(()=>launchTask('c','t','m','p',' ',settings));
});
test('model controls, options and organization/project restrictions are validated before sending',()=>{
 assert.equal(optionControls(config,settings.modelSelection).length,2);
 assert.deepEqual(supportedModes(config,settings.modelSelection),['approval-required','full-access']);
 for(const options of [[{id:'reasoningEffort',value:'invalid'}],[{id:'fast',value:'false'}],[{id:'fast',value:true},{id:'fast',value:false}],[{id:'unknown',value:true}]])assert.throws(()=>validateTaskSettings(config,'p',{...settings,modelSelection:{...settings.modelSelection,options}}));
 for(const c of [
 {...config,managedPolicy:{limits:{providers:{allowedDrivers:['other']}}}},
 {...config,settings:{projectSettingsOverrides:{p:{providerInstances:{codex:{enabled:false}}}}}},
 {...config,providers:[{...config.providers[0],installed:false}]},
 ])assert.throws(()=>validateTaskSettings(c,'p',settings));
 const managed={...config,managedPolicy:{limits:{maxRuntimeMode:'approval-required'}}};
 assert.deepEqual(supportedModes(managed,settings.modelSelection),['approval-required']);
 assert.throws(()=>validateTaskSettings(managed,'p',{...settings,runtimeMode:'full-access'}));
});
test('queue state is reconstructed from snapshots and run events without replaying sends',()=>{
 const state=new ThreadState('t');
 state.apply({kind:'snapshot',snapshotSequence:2,projection:{thread:{id:'t'},messages:[{id:'m',threadId:'t',role:'user',text:'queued',streaming:false}],runs:[{id:'run',status:'queued',userMessageId:'m',queuePosition:1,queueHeld:true}]}});
 assert.deepEqual(queuedRuns(state.runs,state.messageRecords),[{id:'run',messageId:'m',text:'queued',position:1,held:true,attachmentNames:[]}]);
 state.apply({kind:'event',sequence:3,event:{threadId:'t',type:'run.updated',payload:{id:'run',status:'running',userMessageId:'m'}}});
 assert.equal(queuedRuns(state.runs,state.messageRecords).length,0);
 state.apply({kind:'event',sequence:2,event:{threadId:'t',type:'run.updated',payload:{id:'run',status:'queued',userMessageId:'m'}}});
 assert.equal(queuedRuns(state.runs,state.messageRecords).length,0);
});
test('a newly created queued run appears before its first status update',()=>{
 const state=new ThreadState('t');
 state.apply({kind:'snapshot',snapshotSequence:1,projection:{thread:{id:'t'},messages:[{id:'m',threadId:'t',role:'user',text:'queued',streaming:false}],runs:[],turnItems:[]}});
 state.apply({kind:'event',sequence:2,event:{threadId:'t',type:'run.created',payload:{id:'run2',status:'queued',userMessageId:'m',queuePosition:0}}});
 assert.equal(queuedRuns(state.runs,state.messageRecords).length,1);
 assert.equal(queuedRuns(state.runs,state.messageRecords)[0].id,'run2');
});
test('queued edits preserve existing attachments and precise order/resume semantics',()=>{
 assert.deepEqual(queueCommand('c','t','edit','r',null,'updated'),{type:'queued-run.edit',commandId:'c',threadId:'t',runId:'r',text:'updated'});
 assert.equal(queueCommand('c','t','reorder','r',null).beforeRunId,null);
 assert.equal(queueCommand('c','t','resume','').type,'queue.resume');
 assert.throws(()=>queueCommand('c','t','reorder','r','r'));
 assert.throws(()=>queueCommand('c','t','edit','r',null,' '));
});

test('modelOptionsSummary formats reasoning effort, defaults, speed traits, and fallbacks cleanly',()=>{
 const cfg={providers:[
  {instanceId:'antigravity',driver:'antigravity',models:[
   {slug:'gemini-4-neon',capabilities:{optionDescriptors:[
    {id:'thought_level',label:'Reasoning',type:'select',role:'reasoning',options:[
     {id:'high',label:'High',isDefault:true},{id:'xhigh',label:'Extra'}
    ]}
   ]}}
  ]},
  {instanceId:'codex',driver:'codex',models:[
   {slug:'gpt-6',capabilities:{optionDescriptors:[
    {id:'reasoningEffort',label:'Reasoning',type:'select',role:'reasoning',options:[
     {id:'medium',label:'Medium',isDefault:true},{id:'high',label:'High'}
    ]},
    {id:'fastMode',label:'Fast',type:'boolean'}
   ]}}
  ]}
 ]};
 assert.equal(modelOptionsSummary(cfg,{instanceId:'antigravity',model:'gemini-4-neon',options:[{id:'thought_level',value:'xhigh'}]}),'Extra');
 assert.equal(modelOptionsSummary(cfg,{instanceId:'antigravity',model:'gemini-4-neon'}),'High');
 assert.equal(modelOptionsSummary(cfg,{instanceId:'antigravity',model:'gemini-4-neon'},{instanceId:'antigravity',model:'gemini-4-neon',options:[{id:'thought_level',value:'xhigh'}]}),'Extra');
 assert.equal(modelOptionsSummary(cfg,{instanceId:'codex',model:'gpt-6',options:[{id:'reasoningEffort',value:'high'},{id:'fastMode',value:true}]}),'High Fast');
 assert.equal(modelOptionsSummary({},{instanceId:'antigravity',model:'gemini-4-neon',options:[{id:'thought_level',value:'xhigh'}]}),'Extra');
 assert.equal(modelOptionsSummary(cfg,{instanceId:'',model:''}),'');
});

test('shouldExpandComposer stays single-line until newline, wrap, or overflow and prevents oscillation',()=>{
 assert.equal(shouldExpandComposer({text:'',previewText:'',compactTextWidthVp:180,singleLineTextWidthVp:0,measuredLineCount:2,currentlyExpanded:true}),false);
 assert.equal(shouldExpandComposer({text:'hello',previewText:'',compactTextWidthVp:180,singleLineTextWidthVp:42,measuredLineCount:1,currentlyExpanded:false}),false);
 assert.equal(shouldExpandComposer({text:'\n',previewText:'',compactTextWidthVp:180,singleLineTextWidthVp:0,measuredLineCount:1,currentlyExpanded:false}),true);
 assert.equal(shouldExpandComposer({text:'line 1\nline 2',previewText:'',compactTextWidthVp:180,singleLineTextWidthVp:60,measuredLineCount:1,currentlyExpanded:false}),true);
 assert.equal(shouldExpandComposer({text:'wrapped',previewText:'',compactTextWidthVp:180,singleLineTextWidthVp:140,measuredLineCount:2,currentlyExpanded:false}),true);
 // Single line wider than compact slot expands immediately, and stays expanded even when widened layout reports 1 line
 assert.equal(shouldExpandComposer({text:'long single line text',previewText:'',compactTextWidthVp:180,singleLineTextWidthVp:188,measuredLineCount:1,currentlyExpanded:false}),true);
 assert.equal(shouldExpandComposer({text:'long single line text',previewText:'',compactTextWidthVp:180,singleLineTextWidthVp:188,measuredLineCount:1,currentlyExpanded:true}),true);
 // Hysteresis band keeps it stable at compactWidth - 3, then collapses once comfortably shorter
 assert.equal(shouldExpandComposer({text:'boundary',previewText:'',compactTextWidthVp:180,singleLineTextWidthVp:177,measuredLineCount:1,currentlyExpanded:true}),true);
 assert.equal(shouldExpandComposer({text:'shorter',previewText:'',compactTextWidthVp:180,singleLineTextWidthVp:170,measuredLineCount:1,currentlyExpanded:true}),false);
 // Active IME preview text crossing compact width expands smoothly
 assert.equal(shouldExpandComposer({text:'测试',previewText:'一长段拼音预览',compactTextWidthVp:120,singleLineTextWidthVp:135,measuredLineCount:1,currentlyExpanded:false}),true);
});

test('resolveCompactEditorGeometry prefers measured slot and handles badge and zero-width fallbacks',()=>{
 assert.deepEqual(
  resolveCompactEditorGeometry({rowWidthVp:360,measuredSlotLeftVp:48,measuredSlotWidthVp:216,hasSendModeBadge:false}),
  {leftVp:48,widthVp:216,textWidthVp:200}
 );
 const fallbackPlain=resolveCompactEditorGeometry({rowWidthVp:360,measuredSlotLeftVp:0,measuredSlotWidthVp:0,hasSendModeBadge:false});
 const fallbackBadge=resolveCompactEditorGeometry({rowWidthVp:360,measuredSlotLeftVp:0,measuredSlotWidthVp:0,hasSendModeBadge:true});
 const fallbackExtraRight=resolveCompactEditorGeometry({rowWidthVp:360,measuredSlotLeftVp:0,measuredSlotWidthVp:0,hasSendModeBadge:false,hasExtraRightAction:true});
 assert.equal(fallbackPlain.leftVp,48);
 assert.ok(fallbackBadge.leftVp>fallbackPlain.leftVp);
 assert.ok(fallbackBadge.widthVp<fallbackPlain.widthVp);
 assert.ok(fallbackExtraRight.widthVp<fallbackPlain.widthVp);
 assert.equal(resolveCompactEditorGeometry({rowWidthVp:360,measuredSlotLeftVp:48,measuredSlotWidthVp:216,hasSendModeBadge:false,hasExtraRightAction:true}).widthVp,216);
 assert.equal(resolveCompactEditorGeometry({rowWidthVp:0,measuredSlotLeftVp:0,measuredSlotWidthVp:0,hasSendModeBadge:false}).widthVp,140);
});

test('layoutExpandedModelControl never overflows slot for long model names, long summaries, or narrow widths',()=>{
 // Short model + short summary both fit with no truncation
 const shortFit=layoutExpandedModelControl(240,52,34,true);
 assert.equal(shortFit.iconOnly,false);
 assert.equal(shortFit.showSummary,true);
 assert.ok(shortFit.maxLabelWidthVp>=54);
 assert.ok(shortFit.maxSummaryWidthVp>=36);
 assert.ok(shortFit.maxLabelWidthVp+shortFit.maxSummaryWidthVp+60<=240);

 // Very long model name (e.g. DeepSeek V4.1 Flash 1017 Preview) + short summary (High): summary preserved, label truncated inside slot
 const longModel=layoutExpandedModelControl(220,260,32,true);
 assert.equal(longModel.iconOnly,false);
 assert.equal(longModel.showSummary,true);
 assert.equal(longModel.maxSummaryWidthVp,34);
 assert.equal(longModel.maxLabelWidthVp,220-60-34);
 assert.ok(longModel.maxLabelWidthVp+longModel.maxSummaryWidthVp+60<=220);

 // Long model + long summary: both bounded cleanly
 const bothLong=layoutExpandedModelControl(220,260,150,true);
 assert.equal(bothLong.showSummary,true);
 assert.ok(bothLong.maxLabelWidthVp>=24 && bothLong.maxSummaryWidthVp>=24);
 assert.ok(bothLong.maxLabelWidthVp+bothLong.maxSummaryWidthVp+60<=220);

 // Short model + long summary: summary gets remaining width
 const shortModelLongSummary=layoutExpandedModelControl(220,48,140,true);
 assert.equal(shortModelLongSummary.maxLabelWidthVp,50);
 assert.equal(shortModelLongSummary.maxSummaryWidthVp,220-60-50);

 // Narrow slot drops summary before clipping model name; ultra-narrow drops to icon-only
 const narrow=layoutExpandedModelControl(110,160,32,true);
 assert.equal(narrow.iconOnly,false);
 assert.equal(narrow.showSummary,false);
 assert.equal(narrow.maxLabelWidthVp,110-55);
 assert.equal(layoutExpandedModelControl(48,160,32,true).iconOnly,true);

 // Exhaustive sweep invariant: never exceeds slot budget
 for(const slot of [40,56,90,132,180,220,300,420]){
  for(const lw of [0,30,90,260]){
   for(const sw of [0,25,80,180]){
    for(const hasSum of [false,true]){
     const out=layoutExpandedModelControl(slot,lw,sw,hasSum);
     assert.ok(out.maxButtonWidthVp<=slot,`slot=${slot} maxButtonWidthVp=${out.maxButtonWidthVp}`);
     if(!out.iconOnly){
      const chrome=out.showSummary?60:55;
      assert.ok(out.maxLabelWidthVp+out.maxSummaryWidthVp+chrome<=slot,
       `overflow slot=${slot} lw=${lw} sw=${sw} hasSum=${hasSum}: ${JSON.stringify(out)}`);
     }
    }
   }
  }
 }
});

test('composer attachment preview helpers classify media types, badges, sizes, and context labels cleanly',()=>{
 assert.equal(composerAttachmentKind('image','a.jpg','image/jpeg'),'image');
 assert.equal(composerAttachmentKind('file','Screenshot.PNG','application/octet-stream'),'image');
 assert.equal(composerAttachmentKind('file','demo.mp4','video/mp4'),'video');
 assert.equal(composerAttachmentKind('file','report.pdf','application/pdf'),'file');

 assert.equal(composerAttachmentExtensionBadge('report.pdf','application/pdf'),'PDF');
 assert.equal(composerAttachmentExtensionBadge('config.json','application/json'),'JSON');
 assert.equal(composerAttachmentExtensionBadge('archive.tar.gz','application/gzip'),'GZ');
 assert.equal(composerAttachmentExtensionBadge('README','text/plain'),'TXT');
 assert.equal(composerAttachmentExtensionBadge('blob','application/octet-stream'),'FILE');

 assert.equal(formatAttachmentSize(0),'');
 assert.equal(formatAttachmentSize(512),'512 B');
 assert.equal(formatAttachmentSize(1536),'1.5 KB');
 assert.equal(formatAttachmentSize(256*1024),'256 KB');
 assert.equal(formatAttachmentSize(2.5*1024*1024),'2.5 MB');

 assert.equal(composerContextChipLabel('mention','src/app.ts'),'@src/app.ts');
 assert.equal(composerContextChipLabel('skill','review'),'skill:review');
 assert.equal(composerContextChipLabel('terminal','npm test'),'终端 · npm test');
 assert.equal(composerContextChipLabel('thread','修复登录闪退'),'会话 · 修复登录闪退');
 assert.equal(composerContextChipLabel('environment','ca02'),'环境 · ca02');
});

test('#43162: provider runtime mode limits parse cleanly, yield to managed policy, and allow preserving existing disabled mode', async () => {
 assert.deepEqual(
  parseProviderRuntimeModeLimits([
   { mode: 'auto', reason: 'project-settings' },
   { mode: 'auto', reason: 'user-settings' },
   { mode: 'unknown-mode', reason: 'settings' },
   { mode: 'full-access', reason: 'future-reason' },
   null
  ]),
  [{ mode: 'auto', reason: 'project-settings' }]
 );
 assert.deepEqual(
  parseProviderRuntimeModeLimits({ limits: [{ mode: 'auto', reason: 'managed-settings' }] }),
  [{ mode: 'auto', reason: 'managed-settings' }]
 );
 assert.equal(runtimeModeLimitReasonText('managed-settings'), '你所在组织的 Claude 设置关闭了自动模式。');
 assert.equal(runtimeModeLimitReasonText('user-settings'), '你的 Claude 设置关闭了自动模式。');
 assert.equal(runtimeModeLimitReasonText('project-settings'), '此项目的 Claude 设置关闭了自动模式。');
 assert.equal(runtimeModeLimitReasonText('settings'), 'Claude 的设置关闭了自动模式。');

 const claudeCfg = {
  providers: [{
   instanceId: 'claude',
   driver: 'claudeAgent',
   installed: true,
   enabled: true,
   models: [{ slug: 'sonnet', capabilities: { optionDescriptors: [] } }],
   supportedRuntimeModes: ['approval-required', 'auto-accept-edits', 'auto', 'full-access']
  }],
  settings: {}
 };
 const claudeSel = { instanceId: 'claude', model: 'sonnet' };
 const limits = [{ mode: 'auto', reason: 'project-settings' }];

 const choices = runtimeModeChoices(claudeCfg, claudeSel, limits, 'approval-required');
 assert.deepEqual(
  choices.map(c => [c.mode, c.selectable, c.disabledReason]),
  [
   ['approval-required', true, ''],
   ['auto-accept-edits', true, ''],
   ['auto', false, '此项目的 Claude 设置关闭了自动模式。'],
   ['full-access', true, '']
  ]
 );

 // Managed policy maxRuntimeMode takes precedence over provider limits.
 const managedClaude = { ...claudeCfg, managedPolicy: { organizationName: 'Acme', limits: { maxRuntimeMode: 'auto-accept-edits' } } };
 const managedChoices = runtimeModeChoices(managedClaude, claudeSel, limits, 'approval-required');
 const autoChoice = managedChoices.find(c => c.mode === 'auto');
 assert.equal(autoChoice.selectable, false);
 assert.match(autoChoice.disabledReason, /Acme/);
 assert.doesNotMatch(autoChoice.disabledReason, /Claude/);

 // Selecting a mode disabled by limits is rejected, while keeping previousRuntimeMode='auto' is allowed.
 assert.throws(
  () => validateTaskSettings(claudeCfg, 'p', { modelSelection: claudeSel, runtimeMode: 'auto', interactionMode: 'default' }, limits, 'approval-required'),
  /此项目的 Claude 设置关闭了自动模式/
 );
 assert.doesNotThrow(
  () => validateTaskSettings(claudeCfg, 'p', { modelSelection: claudeSel, runtimeMode: 'auto', interactionMode: 'default' }, limits, 'auto')
 );
 assert.throws(
  () => validateTaskSettings(managedClaude, 'p', { modelSelection: claudeSel, runtimeMode: 'auto', interactionMode: 'default' }, limits, 'auto'),
  /组织策略/
 );

 const panelSource = await readFile(new URL('../entry/src/main/ets/components/TaskSettingsPanel.ets', import.meta.url), 'utf8');
 assert.match(panelSource, /@Prop runtimeModeLimits: ProviderRuntimeModeLimit\[\]/);
 assert.match(panelSource, /onProviderInstanceChange:/);
 assert.match(panelSource, /runtimeModeChoices\(/);
});

test('#41814: queuedRuns preserves modelSelection & followsThreadSelection and queuedEditModelSelection only sends changes', async () => {
 const runs = [
  {
   id: 'r1', status: 'queued', userMessageId: 'm1', queuePosition: 0, queueHeld: false,
   modelSelection: { instanceId: 'codex', model: 'm', options: [{ id: 'reasoningEffort', value: 'high' }] }
  },
  { id: 'r2', status: 'queued', userMessageId: 'm2', queuePosition: 1, queueHeld: false }
 ];
 const messages = [
  { id: 'm1', text: 'pinned prompt' },
  { id: 'm2', text: 'follows thread', followsThreadSelection: true }
 ];
 const parsed = queuedRuns(runs, messages);
 assert.deepEqual(parsed[0].modelSelection, { instanceId: 'codex', model: 'm', options: [{ id: 'reasoningEffort', value: 'high' }] });
 assert.equal(parsed[0].followsThreadSelection, undefined);
 assert.equal(parsed[1].modelSelection, undefined);
 assert.equal(parsed[1].followsThreadSelection, true);

 assert.equal(
  sameModelSelection(
   { instanceId: 'codex', model: 'm', options: [{ id: 'a', value: '1' }, { id: 'b', value: true }] },
   { instanceId: 'codex', model: 'm', options: [{ id: 'b', value: true }, { id: 'a', value: '1' }] }
  ),
  true
 );
 assert.equal(
  sameModelSelection(
   { instanceId: 'codex', model: 'm', options: [{ id: 'a', value: '1' }] },
   { instanceId: 'codex', model: 'm', options: [{ id: 'a', value: '2' }] }
  ),
  false
 );

 // Unchanged model/options -> undefined (preserves original on old & new servers)
 assert.equal(queuedEditModelSelection(parsed[0], undefined), undefined);
 assert.equal(
  queuedEditModelSelection(parsed[0], { instanceId: 'codex', model: 'm', options: [{ id: 'reasoningEffort', value: 'high' }] }),
  undefined
 );
 // Changed option -> returns new modelSelection
 const changed = queuedEditModelSelection(parsed[0], { instanceId: 'codex', model: 'm', options: [{ id: 'reasoningEffort', value: 'medium' }] });
 assert.deepEqual(changed, { instanceId: 'codex', model: 'm', options: [{ id: 'reasoningEffort', value: 'medium' }] });
 // followsThreadSelection: undefined keeps following, explicit selection unpins
 assert.equal(queuedEditModelSelection(parsed[1], undefined), undefined);
 assert.deepEqual(queuedEditModelSelection(parsed[1], { instanceId: 'codex', model: 'm' }), { instanceId: 'codex', model: 'm' });

 // queueCommand includes modelSelection only when provided
 assert.deepEqual(
  queueCommand('c', 't', 'edit', 'r1', null, 'edited', undefined),
  { type: 'queued-run.edit', commandId: 'c', threadId: 't', runId: 'r1', text: 'edited' }
 );
 assert.deepEqual(
  queueCommand('c', 't', 'edit', 'r1', null, 'edited', changed),
  { type: 'queued-run.edit', commandId: 'c', threadId: 't', runId: 'r1', text: 'edited', modelSelection: changed }
 );

 const queuePanel = await readFile(new URL('../entry/src/main/ets/components/QueuePanel.ets', import.meta.url), 'utf8');
 assert.match(queuePanel, /queuedEditModelSelection\(/);
 assert.match(queuePanel, /跟随会话模型/);
 assert.match(queuePanel, /editingModelSelection/);
});
