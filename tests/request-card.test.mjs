import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compile,coreUrl} from './load-core.mjs';
const {inputAnswers,redactUrlForStatus,secretRequestErrorMessage,secretValuesFromMap}=await import(coreUrl);
const source=await readFile(new URL('../entry/src/main/ets/components/RequestCard.ets',import.meta.url),'utf8');
const clearMethod=source.slice(source.indexOf('  private clearPrivateInput('),source.indexOf('  @Prop card:'));
const helper=source.slice(source.indexOf('  private finalAnswers('),source.indexOf('  private async submit('));
const method=source.slice(source.indexOf('  private async submit('),source.indexOf('  build()'));
const Card=new Function('inputAnswers','redactUrlForStatus','secretRequestErrorMessage','secretValuesFromMap',
  compile('return class { '+clearMethod+helper+method+' }'))(inputAnswers,redactUrlForStatus,secretRequestErrorMessage,secretValuesFromMap);
test('required input validation preserves other choices and permits correcting the response',async()=>{
 for(const missing of ['', '   ', [], ['  ']]){
  let calls=0;
  const card=Object.assign(new Card(),{card:{kind:'input',requestId:'request',questions:[{id:'first',required:true},{id:'second',required:true}]},secretValue:'',answers:new Map([['first','keep me'],['second',missing]]),customAnswers:new Map(),busy:false,submitted:false,connection:{async respond(){calls++}}});
  await card.submit('');assert.equal(calls,0);assert.equal(card.answers.get('first'),'keep me');assert.equal(card.submitted,false);assert.equal(card.busy,false);
  card.answers.set('second','corrected');await card.submit('');assert.equal(calls,1);assert.equal(card.submitted,true);assert.equal(card.answers.size,0);
 }
});
test('a custom answer wins over multi-select values and is submitted as text',async()=>{
 let submitted;
 const card=Object.assign(new Card(),{card:{kind:'input',requestId:'request',questions:[{id:'q',required:true,multi:true,options:['A'],values:['a']}]},secretValue:'',answers:new Map([['q',['a']]]),customAnswers:new Map([['q','written answer']]),busy:false,submitted:false,connection:{async respond(_request,_decision,answers){submitted=answers;}}});
 await card.submit('');
 assert.deepEqual(submitted,{q:'written answer'});
});
test('input question options render as multi-line selectable cards without single-line Button truncation',()=>{
 assert.ok(source.includes('questionDisplays(this.card.questions)'));
 assert.ok(source.includes('ForEach(display.question.optionItems'));
 assert.ok(source.includes('Text(opt.label)'));
 assert.ok(!source.includes('ForEach(q.options'));
 assert.ok(!source.includes("Button((this.selected(q"));
});
test('multi-field secret cards require all fields, submit values, forbid reference, clear on background, and show plural file note',async()=>{
 const fields=[
  {name:'email',label:'Email',placeholder:'name@example.com',secret:false},
  {name:'password',label:'Password',placeholder:'',secret:true}
 ];
 let sentValues;
 let declined=false;
 let refCalls=0;
 const card=Object.assign(new Card(),{
  foreground:true,
  card:{id:'sec-1',kind:'secret',secretDelivery:'file',secretReference:false,secretFields:fields,questions:[]},
  secretValue:'',secretValues:new Map([['email',' a@example.com ']]),secretVisible:false,fieldVisible:new Map([['password',true]]),
  answers:new Map(),customAnswers:new Map(),busy:false,submitted:false,referenceMode:true,referenceProvider:'vault',referencePath:'op://x',
  connection:{
   async secretValues(_id,values){sentValues=values;},
   async secret(_id,_val,decline){declined=decline;},
   async secretReference(){refCalls++;}
  }
 });
 assert.equal(card.allSecretFieldsFilled(),false);
 assert.match(card.secretDeliveryNote(),/保存在私密文件中/);
 card.setSecretFieldText('password',' top-secret ');
 assert.equal(card.allSecretFieldsFilled(),true);
 await card.submit('');
 assert.equal(refCalls,0);
 assert.deepEqual(sentValues,{email:' a@example.com ',password:' top-secret '});
 assert.equal(card.submitted,true);
 assert.equal(card.secretValues.size,0);
 assert.equal(card.fieldVisible.size,0);

 // Backgrounding clears both single and multi-field values and resets password visibility
 card.submitted=false;
 card.secretValue='single';
 card.secretVisible=true;
 card.setSecretFieldText('email','x@y.com');
 card.setFieldVisible('password',true);
 card.foreground=false;
 card.clearPrivateInput();
 assert.equal(card.secretValue,'');
 assert.equal(card.secretVisible,false);
 assert.equal(card.secretValues.size,0);
 assert.equal(card.fieldVisible.size,0);

 // Decline works even when referenceMode was toggled
 await card.submit('decline');
 assert.equal(declined,true);

 // fields_mismatch failure maps to the expected Chinese message
 const failing=Object.assign(new Card(),{
  card:{id:'sec-2',kind:'secret',secretDelivery:'',secretReference:false,secretFields:fields,questions:[]},
  secretValue:'',secretValues:new Map([['email','a@b'],['password','p']]),secretVisible:false,fieldVisible:new Map(),
  answers:new Map(),customAnswers:new Map(),busy:false,submitted:false,referenceMode:false,
  connection:{async secretValues(){throw {errorTag:'SecretRequestError',errorReason:'fields_mismatch'};}}
 });
 await failing.submit('');
 assert.equal(failing.submitted,false);
 assert.equal(failing.status,'此请求需要的字段与当前版本不一致，请更新应用后重试');

 // Single-value card and secret fields both expose password show/hide toggle
 assert.ok(source.includes('.showPasswordIcon(true)'));
 assert.ok(source.includes('.showPassword(this.secretVisible)'));
 assert.ok(source.includes('.showPassword(this.isFieldVisible(field.name))'));
 assert.ok(source.includes('.type(InputType.Normal)'));
});

test('secret reference mode is fail-closed without permission or on runtime downgrade and preserves user input', async () => {
 for (const scenario of [
  { canUseSecretReferences: false, canScope: () => true },
  { canUseSecretReferences: true, canScope: () => false },
  { canUseSecretReferences: true, canScope: () => undefined }
 ]) {
  let refCalls = 0;
  const card = Object.assign(new Card(), {
   card: { id: 'sec-ref-1', kind: 'secret', secretReference: true, secretFields: [], questions: [] },
   canUseSecretReferences: scenario.canUseSecretReferences,
   secretValue: 'typed-direct-secret',
   secretValues: new Map(),
   secretVisible: false,
   fieldVisible: new Map(),
   answers: new Map(),
   customAnswers: new Map(),
   busy: false,
   submitted: false,
   referenceMode: true,
   referenceProvider: '1password',
   referencePath: 'op://vault/item/field',
   connection: {
    config: { secretRequestReferences: true },
    canScope: scenario.canScope,
    async secretReference() { refCalls++; }
   }
  });
  assert.equal(card.secretReferenceAllowed(), false);
  await card.submit('');
  assert.equal(refCalls, 0);
  assert.equal(card.referenceMode, false);
  assert.equal(card.submitted, false);
  assert.equal(card.busy, false);
  assert.equal(card.status, '当前连接没有管理秘密引用的权限，请直接输入敏感值');
  assert.equal(card.secretValue, 'typed-direct-secret');
  assert.equal(card.referenceProvider, '1password');
  assert.equal(card.referencePath, 'op://vault/item/field');
 }

 // Watch handler exits referenceMode on permission revocation without wiping input
 const watched = Object.assign(new Card(), {
  card: { id: 'sec-ref-watch', kind: 'secret', secretReference: true, secretFields: [], questions: [] },
  canUseSecretReferences: true,
  secretValue: 'keep-secret',
  referenceMode: true,
  referenceProvider: 'vault',
  referencePath: 'op://v/i/f',
  connection: {
   config: { secretRequestReferences: true },
   canScope: (scope) => scope === 'providers:manage'
  }
 });
 assert.equal(watched.secretReferenceAllowed(), true);
 watched.canUseSecretReferences = false;
 watched.onSecretReferencePermissionChanged();
 assert.equal(watched.referenceMode, false);
 assert.equal(watched.secretValue, 'keep-secret');
 assert.equal(watched.referenceProvider, 'vault');
 assert.equal(watched.referencePath, 'op://v/i/f');
});

test('secret reference submits when permitted, surfaces server EnvironmentAuthorizationError, and preserves input on failure', async () => {
 let captured = null;
 const denied = Object.assign(new Card(), {
  card: { id: 'sec-ref-2', kind: 'secret', secretReference: true, secretFields: [], questions: [] },
  canUseSecretReferences: true,
  secretValue: 'fallback-value',
  secretValues: new Map(),
  secretVisible: false,
  fieldVisible: new Map(),
  answers: new Map(),
  customAnswers: new Map(),
  busy: false,
  submitted: false,
  referenceMode: true,
  referenceProvider: '1password',
  referencePath: 'op://team/api/token',
  connection: {
   config: { secretRequestReferences: true },
   canScope: (scope) => scope === 'providers:manage',
   async secretReference(id, provider, refPath) {
    captured = { id, provider, refPath };
    throw { errorTag: 'EnvironmentAuthorizationError', errorMessage: 'Missing required scope providers:manage' };
   }
  }
 });
 assert.equal(denied.secretReferenceAllowed(), true);
 await denied.submit('');
 assert.deepEqual(captured, { id: 'sec-ref-2', provider: '1password', refPath: 'op://team/api/token' });
 assert.equal(denied.submitted, false);
 assert.equal(denied.busy, false);
 assert.equal(denied.status, 'Missing required scope providers:manage');
 assert.equal(denied.referenceProvider, '1password');
 assert.equal(denied.referencePath, 'op://team/api/token');
 assert.equal(denied.secretValue, 'fallback-value');

 // Succeeding submission marks submitted
 const ok = Object.assign(new Card(), {
  card: { id: 'sec-ref-3', kind: 'secret', secretReference: true, secretFields: [], questions: [] },
  canUseSecretReferences: true,
  secretValue: 'stale',
  secretValues: new Map(),
  secretVisible: true,
  fieldVisible: new Map(),
  answers: new Map(),
  customAnswers: new Map(),
  busy: false,
  submitted: false,
  referenceMode: true,
  referenceProvider: '1password',
  referencePath: 'op://team/api/token',
  connection: {
   config: { secretRequestReferences: true },
   canScope: (scope) => scope === 'providers:manage',
   async secretReference() {}
  }
 });
 await ok.submit('');
 assert.equal(ok.submitted, true);
 assert.equal(ok.secretValue, '');
 assert.equal(ok.secretVisible, false);
});

test('openSecretUrl failure redacts path, query, and fragment tokens from status', async () => {
 const card = Object.assign(new Card(), {
  card: { id: 'sec-url', kind: 'secret', secretUrl: 'https://auth.example.com/oauth?code=SECRET_CODE#token=SECRET_FRAG', questions: [] },
  status: '',
  getUIContext() {
   return {
    getHostContext() {
     return {
      async startAbility() { throw new Error('browser unavailable'); }
     };
    }
   };
  }
 });
 await card.openSecretUrl();
 assert.equal(card.status, '无法打开请求页面（https://auth.example.com）');
 assert.ok(!card.status.includes('SECRET_CODE'));
 assert.ok(!card.status.includes('SECRET_FRAG'));
 assert.ok(!card.status.includes('/oauth'));
});

test('RequestCard.ets enforces anti-spoofing approval rendering, pushHooks rows, permission gate, and redacted URL status', () => {
 assert.ok(source.includes("@Prop @Watch('onSecretReferencePermissionChanged') canUseSecretReferences: boolean = false;"));
 assert.ok(source.includes('approvalTextParts('));
 assert.ok(source.includes('pushHooksApprovalRows(this.card.pushHooks)'));
 assert.ok(source.includes('PUSH_HOOKS_APPROVAL_QUESTION'));
 assert.ok(source.includes('redactUrlForStatus(this.card.secretUrl)'));
 assert.ok(!source.includes("'无法打开请求页面：' + this.card.secretUrl"));

 // Ensure approval branch never renders raw Text(this.card.label) or raw Text(this.card.detail)
 const buildBody = source.slice(source.indexOf('  build()'));
 const approvalHeaderStart = buildBody.indexOf("      } else if (this.card.kind === 'approval') {");
 const secretHeaderStart = buildBody.indexOf('\n      } else {\n', approvalHeaderStart);
 assert.ok(approvalHeaderStart > 0 && secretHeaderStart > approvalHeaderStart);
 const approvalHeaderSlice = buildBody.slice(approvalHeaderStart, secretHeaderStart);
 assert.ok(!approvalHeaderSlice.includes('Text(this.card.label)'));
 assert.ok(approvalHeaderSlice.includes('PUSH_HOOKS_APPROVAL_QUESTION'));
 assert.ok(approvalHeaderSlice.includes('approvalTextParts('));

 const approvalBodyStart = buildBody.indexOf("      } else if (this.card.kind === 'approval') {", secretHeaderStart);
 const inputBodyStart = buildBody.indexOf('\n      } else {\n', approvalBodyStart);
 assert.ok(approvalBodyStart > 0 && inputBodyStart > approvalBodyStart);
 const approvalBodySlice = buildBody.slice(approvalBodyStart, inputBodyStart);
 assert.ok(!approvalBodySlice.includes('Text(this.card.label)'));
 assert.ok(!approvalBodySlice.includes('Text(this.card.detail)'));
 assert.ok(approvalBodySlice.includes('approvalDetailBlock(approvalTextParts(this.card.detail))'));
 assert.ok(approvalBodySlice.includes('pushHooksApprovalRows(this.card.pushHooks)'));
});

test('approvalOptions render multi-line label and warning via approvalTextParts without single-line AppButton truncation and submit raw decision', async () => {
 const buildBody = source.slice(source.indexOf('  build()'));
 const optStart = buildBody.indexOf('if (this.card.approvalOptions.length)');
 const optEnd = buildBody.indexOf('        } else {', optStart);
 assert.ok(optStart > 0 && optEnd > optStart);
 const optSlice = buildBody.slice(optStart, optEnd);

 assert.ok(!optSlice.includes('AppButton('), 'approvalOptions must not use single-line ellipsized AppButton');
 assert.ok(optSlice.includes('approvalTextParts(option.label).parts'));
 assert.ok(optSlice.includes('if (option.warning)'));
 assert.ok(optSlice.includes('approvalTextParts(option.warning).parts'));
 assert.ok(optSlice.includes('void this.submit(option.decision)'));

 const sentDecisions = [];
 for (const rawDecision of ['accept', 'acceptForSession', 'allow_once_custom', 'decline']) {
  const card = Object.assign(new Card(), {
   card: {
    id: 'apr-' + rawDecision,
    kind: 'approval',
    requestId: 'req-' + rawDecision,
    enabled: true,
    responseType: 'live',
    questions: [],
    approvalOptions: [{ decision: rawDecision, label: 'Option ' + rawDecision, warning: 'Caution' }]
   },
   secretValue: '',
   answers: new Map(),
   customAnswers: new Map(),
   busy: false,
   submitted: false,
   connection: {
    async respond(requestId, decision) {
     sentDecisions.push({ requestId, decision });
    }
   }
  });
  await card.submit(rawDecision);
  assert.equal(card.submitted, true);
 }
 assert.deepEqual(sentDecisions, [
  { requestId: 'req-accept', decision: 'accept' },
  { requestId: 'req-acceptForSession', decision: 'acceptForSession' },
  { requestId: 'req-allow_once_custom', decision: 'allow_once_custom' },
  { requestId: 'req-decline', decision: 'decline' }
 ]);
});
