import test from 'node:test';
import assert from 'node:assert/strict';
import {r4Url,threadItemsUrl} from './load-core.mjs';
const r4=await import(r4Url);
const threadItems=await import(threadItemsUrl);

test('drafts reload only with their environment and project scope',()=>{
 const draft=r4.composerDraft({version:1,draftId:'d1',localId:'a',environmentId:'env-a',projectId:'p1',text:'hello',
  modelSelection:{instanceId:'grok',model:'grok-4.7',options:[{id:'reasoning_effort',value:'high'},{id:'fastMode',value:true}]},
  modelCustomized:true,runtimeMode:'approval-required',interactionMode:'default',
  workspace:{mode:'worktree',branch:'main',worktreePath:'',startFromOrigin:true},
  attachments:[{type:'image',id:'img_1',name:'a.png',mimeType:'image/png',sizeBytes:12}],
  context:[{version:1,kind:'mention',contextId:'m1',label:'src/a.ts',path:'src/a.ts'}],updatedAt:1});
 assert.equal(draft.localId,'a');assert.equal(draft.workspace.mode,'worktree');assert.equal(draft.attachments[0].type,'image');
 assert.equal(draft.context[0].payload.path,'src/a.ts');
 assert.deepEqual(draft.modelSelection.options,[{id:'reasoning_effort',value:'high'},{id:'fastMode',value:true}]);
 assert.equal(draft.modelCustomized,true);
 assert.throws(()=>r4.composerDraft({...draft,workspace:{...draft.workspace,mode:'remote'}}));
});

test('launch workspace preserves root, existing worktree and new worktree semantics',()=>{
 const base={version:1,draftId:'d',localId:'a',environmentId:'e',projectId:'p',text:'',modelSelection:{instanceId:'x',model:'m'},
  runtimeMode:'approval-required',interactionMode:'default',attachments:[],context:[],updatedAt:1};
 assert.deepEqual(r4.launchWorkspace({...base,workspace:{mode:'local',branch:'dev',worktreePath:'',startFromOrigin:false}}),
  {type:'root',branch:'dev'});
 assert.deepEqual(r4.launchWorkspace({...base,workspace:{mode:'local',branch:'dev',worktreePath:'/tmp/wt',startFromOrigin:false}}),
  {type:'existing_worktree',worktreePath:'/tmp/wt',branch:'dev'});
 assert.deepEqual(r4.launchWorkspace({...base,workspace:{mode:'worktree',branch:'main',worktreePath:'',startFromOrigin:true}}),
  {type:'worktree',baseRef:'main',startFromOrigin:true});
 assert.throws(()=>r4.launchWorkspace({...base,workspace:{mode:'worktree',branch:'',worktreePath:'',startFromOrigin:true}}));
});

test('attachments enforce file, image and aggregate limits while preserving exact bytes',()=>{
 const image={type:'image',id:'i1',name:'photo.png',mimeType:'image/png',sizeBytes:10};
 assert.deepEqual(r4.attachmentRecord(image),image);
 assert.throws(()=>r4.attachmentRecord({...image,mimeType:'image/bmp'}));
 assert.throws(()=>r4.attachmentRecord({...image,sizeBytes:10*1024*1024+1}));
 assert.equal(r4.attachmentLimitError([]),'');
 const many=Array.from({length:101},(_,i)=>({type:'file',id:`f${i}`,name:'a.txt',mimeType:'text/plain',sizeBytes:1}));
 assert.match(r4.attachmentLimitError(many),/100/);
});

test('composer context rejects duplicate ids, invalid paths and oversized labels',()=>{
 const mention=r4.mentionContext('src/a.ts','m1');
 assert.equal(r4.contextPayload([mention]).records[0].path,'src/a.ts');
 assert.throws(()=>r4.mentionContext('/etc/passwd','m1'));
 assert.throws(()=>r4.contextPayload([mention,mention]));
 const skill=r4.skillContext('review','s1');
 assert.equal(skill.kind,'skill');
 const terminal=r4.terminalContext('id','命令输出',0,1,'line one\nline two','t1');
 assert.equal(terminal.kind,'terminal');assert.equal(terminal.payload.lineEnd,1);
 assert.throws(()=>r4.terminalContext('id','x',2,1,'','t2'));
});

test('branch, plan, subagent and guest parsing keeps typed identities',()=>{
 assert.deepEqual(r4.branches({refs:[{name:'main',current:true,isDefault:true,worktreePath:null}]}),
  [{name:'main',isRemote:false,remoteName:'',current:true,isDefault:true,worktreePath:''}]);
 assert.equal(r4.proposedPlans([{id:'p1',type:'proposed_plan',markdown:'# Plan',streaming:false,status:'completed'}])[0].markdown,'# Plan');
 const agent=r4.subagents([{id:'a1',prompt:'Do work',status:'running',childThreadId:'t2',remoteChild:{environmentId:'e2',threadId:'t3'}}])[0];
 assert.equal(agent.childThreadId,'t2');assert.equal(agent.remoteEnvironmentId,'e2');assert.equal(agent.canStop,true);
 const share=r4.guestShare({id:'g',host:'h',createdAt:'2026-01-01T00:00:00Z',expiresAt:'2026-01-02T00:00:00Z',
  guestName:null,messages:[{id:'m',text:'hi',status:'pending',attachments:[]}]});
 assert.equal(share.guestName,'');assert.equal(share.messages[0].status,'pending');
});

test('fork and queue commands use the server execution ids',()=>{
 assert.deepEqual(r4.forkThreadCommand('c','source','target','run','  Side  ',true),{type:'thread.fork',commandId:'c',
  createdBy:'user',creationSource:'mobile',sourceThreadId:'source',targetThreadId:'target',
  sourcePoint:{type:'run',runId:'run'},title:'Side',sideChat:true});
 assert.equal(r4.forkThreadCommand('c','s','t','','',false).sourcePoint.type,'latest_stable');
 assert.equal(r4.promoteCommand('c','t','queued','active').type,'queued-message.promote-to-steer');
 assert.throws(()=>r4.promoteCommand('c','t','','active'));
});

test('activity rows expose reasoning and command output identity',()=>{
 const lines=threadItems.activityLines([{id:'r',type:'reasoning',status:'completed',text:'checking files'},
  {id:'c',type:'command_execution',status:'completed',exitCode:0,input:'ls',output:'a.txt'}]);
 assert.equal(lines[0].label,'思考过程 · completed');assert.equal(lines[0].text,'checking files');
 assert.match(lines[1].label,/exit 0/);
});

test('resume chooses the latest executed run rather than array order',()=>{
 const runs=[
  {id:'a',status:'interrupted',ordinal:2,completedAt:'2026-01-01T00:00:02Z',startedAt:'2026-01-01T00:00:00Z'},
  {id:'b',status:'starting',ordinal:3,completedAt:null,startedAt:'2026-01-01T00:00:03Z'},
  {id:'c',status:'interrupted',ordinal:5,completedAt:'2026-01-01T00:00:05Z',startedAt:'2026-01-01T00:00:04Z'},
  {id:'d',status:'queued',ordinal:9,completedAt:null,startedAt:null}
 ];
 assert.equal(r4.latestExecutedRun(runs).id,'b');
 assert.equal(r4.latestExecutedRun(runs.filter(run=>run.id!=='b')).id,'c');
 assert.equal(r4.latestExecutedRun([{id:'x',status:'cancelled',ordinal:1,completedAt:'2026-01-01T00:00:00Z',startedAt:null}]),undefined);
});

test('C5: empty manual continuation sends fallback text while explicit text, attachments, or normal start stay untouched',()=>{
 assert.equal(r4.MANUAL_CONTINUATION_FALLBACK_TEXT,'Continue where you left off.');
 assert.equal(r4.manualContinuationText('',false,'run-1'),'Continue where you left off.');
 assert.equal(r4.manualContinuationText('   ',false,'run-1'),'Continue where you left off.');
 assert.equal(r4.manualContinuationText('Keep going',false,'run-1'),'Keep going');
 assert.equal(r4.manualContinuationText('',true,'run-1'),'');
 assert.equal(r4.manualContinuationText('',false,''),'');
});

test('U1: deriveResumableRunId hides resume only when provider lacks native resume and message was delivered',()=>{
 const makeProjection=(nativeResume,delivered,extra={})=>({
  runs:[{id:'stopped',status:'interrupted',ordinal:1,startedAt:'2026-01-01T00:00:00Z',completedAt:'2026-01-01T00:01:00Z',providerThreadId:'pt-1',providerInstanceId:'pi-1'}],
  attempts:[{id:'att-1',runId:'stopped',attemptOrdinal:1,reason:'initial'}],
  providerTurns:delivered?[{runAttemptId:'att-1'}]:[],
  providerThreads:[{id:'pt-1',providerSessionId:'ps-1'}],
  providerSessions:[{id:'ps-1',providerInstanceId:'pi-1',capabilities:{turns:nativeResume===undefined?{}:{supportsNativeResume:nativeResume}}}],
  items:[],
  ...extra
 });
 // 1. provider without native resume + delivered -> hidden ('')
 assert.equal(r4.deriveResumableRunId(makeProjection(false,true)),'');
 // 2. provider without native resume + undelivered -> resumable
 assert.equal(r4.deriveResumableRunId(makeProjection(false,false)),'stopped');
 // 3. provider without native resume + steering_restart after accepted attempt -> resumable
 assert.equal(r4.deriveResumableRunId(makeProjection(false,true,{
  attempts:[
   {id:'att-1',runId:'stopped',attemptOrdinal:1,reason:'initial'},
   {id:'att-2',runId:'stopped',attemptOrdinal:2,reason:'steering_restart'}
  ]
 })),'stopped');
 // 4. provider with native resume -> resumable
 assert.equal(r4.deriveResumableRunId(makeProjection(true,true)),'stopped');
 // 5. older server without supportsNativeResume capability -> resumable
 assert.equal(r4.deriveResumableRunId(makeProjection(undefined,true)),'stopped');
 // 6. failed usage_limit respects supportsNativeResume: false + delivered
 const usageFailed={
  ...makeProjection(false,true),
  runs:[{id:'u-fail',status:'failed',ordinal:1,startedAt:'2026-01-01T00:00:00Z',completedAt:'2026-01-01T00:01:00Z',providerThreadId:'pt-1',providerInstanceId:'pi-1'}],
  attempts:[{id:'att-1',runId:'u-fail',attemptOrdinal:1,reason:'initial'}],
  items:[{id:'err-1',type:'error',runId:'u-fail',ordinal:1,failure:{class:'usage_limit'}}]
 };
 assert.equal(r4.deriveResumableRunId(usageFailed,'usage_limit'),'');
 assert.equal(r4.deriveResumableRunId({...usageFailed,providerSessions:[{id:'ps-1',capabilities:{turns:{supportsNativeResume:true}}}]},'usage_limit'),'u-fail');
});

test('subagents never mark idle or non-stoppable native subagents as stoppable',()=>{
 const rows=r4.subagents([
  {id:'idle-native',origin:'provider_native',driver:'antigravity',runId:'r1',status:'idle',childThreadId:'c1',title:'Backend Protocol & Fence Engineer'},
  {id:'idle-app',origin:'app_owned',driver:'codex',runId:'r1',status:'idle',childThreadId:'c2',title:'App Idle'},
  {id:'done-app',origin:'app_owned',driver:'codex',runId:'r1',status:'completed',childThreadId:'c3',title:'Done'},
  {id:'run-app',origin:'app_owned',driver:'codex',runId:'r1',status:'running',childThreadId:'c4',title:'Active App'},
  {id:'run-app-no-child',origin:'app_owned',driver:'codex',runId:'r1',status:'running',childThreadId:null,title:'No Child'},
  {id:'run-agy',origin:'provider_native',driver:'antigravity',runId:'r1',status:'running',childThreadId:'c5',nativeTaskRef:{strength:'strong',nativeId:'n1'},title:'Active Agy'},
  {id:'run-claude-strong',origin:'provider_native',driver:'claudeAgent',runId:'r1',status:'running',nativeTaskRef:{strength:'strong',nativeId:'n2'},title:'Active Claude'},
  {id:'run-claude-weak',origin:'provider_native',driver:'claudeAgent',runId:'r1',status:'running',nativeTaskRef:{strength:'weak',nativeId:'n3'},title:'Weak Claude'},
  {id:'wf-running',origin:'provider_native',driver:'claudeAgent',runId:'r1',status:'running',nativeTaskRef:{strength:'strong',nativeId:'wf1'},workflow:{phases:[],agents:[]},title:'Workflow'},
  {id:'wf-idle',origin:'provider_native',driver:'claudeAgent',runId:'r1',status:'idle',nativeTaskRef:{strength:'strong',nativeId:'wf2'},workflow:{phases:[],agents:[]},title:'Idle Workflow'}
 ]);
 const byId=Object.fromEntries(rows.map(row=>[row.id,row]));
 assert.equal(byId['idle-native'].canStop,false);
 assert.equal(byId['idle-app'].canStop,false);
 assert.equal(byId['done-app'].canStop,false);
 assert.equal(byId['run-app'].canStop,true);
 assert.equal(byId['run-app-no-child'].canStop,false);
 assert.equal(byId['run-agy'].canStop,false);
 assert.equal(byId['run-claude-strong'].canStop,true);
 assert.equal(byId['run-claude-weak'].canStop,false);
 assert.equal(byId['wf-running'].canStop,true);
 assert.equal(byId['wf-idle'].canStop,false);
});

test('Slice 6 #43719: branchPageInput, branchesPage, and mergeBranchPages paginate local branches past 100 and filter legacy remote refs',()=>{
 assert.deepEqual(r4.branchPageInput('/repo'),{cwd:'/repo',refKind:'local',limit:100});
 assert.deepEqual(r4.branchPageInput('/repo','feat','local',100,100),{cwd:'/repo',refKind:'local',limit:100,query:'feat',cursor:100});
 assert.deepEqual(r4.branchPageInput('/repo','','all',0,50),{cwd:'/repo',refKind:'all',limit:50,cursor:0,includeMatchingRemoteRefs:true});
 assert.deepEqual(r4.branchListInput('/repo','main'),{cwd:'/repo',query:'main',limit:50,refKind:'all',includeMatchingRemoteRefs:true});

 const legacyPage=r4.branchesPage({
  isRepo:true,
  nextCursor:100,
  totalCount:120,
  refs:[
   {name:'main',isRemote:false,current:true,isDefault:true,worktreePath:null},
   {name:'origin/main',isRemote:true,remoteName:'origin',current:false,isDefault:false,worktreePath:null}
  ]
 },true);
 assert.equal(legacyPage.isRepo,true);
 assert.equal(legacyPage.nextCursor,100);
 assert.equal(legacyPage.totalCount,120);
 assert.deepEqual(legacyPage.branches.map(b=>b.name),['main']);

 const first100=Array.from({length:100},(_,i)=>({
  name:'branch-'+String(i+1).padStart(3,'0'),isRemote:false,remoteName:'',current:i===0,isDefault:i===0,worktreePath:''
 }));
 const next20=Array.from({length:21},(_,i)=>({
  name:'branch-'+String(i+100).padStart(3,'0'),isRemote:false,remoteName:'',current:false,isDefault:false,worktreePath:i===0?'/wt/100':''
 }));
 const merged=r4.mergeBranchPages(first100,next20);
 assert.equal(merged.length,120);
 assert.equal(merged[99].name,'branch-100');
 assert.equal(merged[99].worktreePath,'/wt/100');
 assert.equal(merged[119].name,'branch-120');
});

test('Slice 6 #43378: mentionContext preserves leading, trailing, and whitespace-only relative paths while rejecting empty or absolute paths',()=>{
 assert.equal(r4.mentionContext(' leading.txt','m1').payload.path,' leading.txt');
 assert.equal(r4.mentionContext('trailing.txt ','m2').payload.path,'trailing.txt ');
 assert.equal(r4.mentionContext(' ','m3').payload.path,' ');
 assert.equal(r4.mentionContext(' leading.txt','m1').label,' leading.txt');
 assert.throws(()=>r4.mentionContext('','m4'));
 assert.throws(()=>r4.mentionContext('/abs.txt','m5'));
});
