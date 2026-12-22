import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
export const ts = createRequire(import.meta.url)((process.env.DEVECO_HOME || '/Applications/DevEco-Studio.app/Contents') + '/sdk/default/openharmony/ets/build-tools/ets-loader/node_modules/typescript');
export const compile = source => ts.transpileModule(source,
  { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText;
export const data = value => 'data:text/javascript;base64,' + Buffer.from(value).toString('base64');
const wireUrl = new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url).href;
const projectsSource = (await readFile(new URL('../entry/src/main/ets/protocol/Projects.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
export const projectsUrl = data(compile(projectsSource));
const shellWireSource = (await readFile(new URL('../entry/src/main/ets/protocol/ShellWire.ts', import.meta.url), 'utf8'));
export const shellWireUrl = data(compile(shellWireSource));
const source = (await readFile(new URL('../entry/src/main/ets/protocol/Core.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl))
  .replace("'./Projects'", JSON.stringify(projectsUrl))
  .replace("'./ShellWire'", JSON.stringify(shellWireUrl));
export const coreUrl = data(compile(source));

const composerSource = (await readFile(new URL('../entry/src/main/ets/protocol/Composer.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
export const composerUrl = data(compile(composerSource));

const r4Source = (await readFile(new URL('../entry/src/main/ets/protocol/R4.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl))
  .replace("'./Composer'", JSON.stringify(composerUrl));
export const r4Url = data(compile(r4Source));

const mentionsSource = (await readFile(new URL('../entry/src/main/ets/protocol/Mentions.ts', import.meta.url), 'utf8'))
  .replace("'./Core'", JSON.stringify(coreUrl))
  .replace("'./Projects'", JSON.stringify(projectsUrl))
  .replace("'./R4'", JSON.stringify(r4Url))
  .replace("'./Wire'", JSON.stringify(wireUrl));
export const mentionsUrl = data(compile(mentionsSource));

const htmlRenderSource = (await readFile(new URL('../entry/src/main/ets/protocol/HtmlRender.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
export const htmlRenderUrl = data(compile(htmlRenderSource));

const mcpAppSource = (await readFile(new URL('../entry/src/main/ets/protocol/McpApp.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
export const mcpAppUrl = data(compile(mcpAppSource));

const filePreviewSource = (await readFile(new URL('../entry/src/main/ets/protocol/FilePreview.ts', import.meta.url), 'utf8'));
export const filePreviewUrl = data(compile(filePreviewSource));

const markdownSource = (await readFile(new URL('../entry/src/main/ets/protocol/Markdown.ts', import.meta.url), 'utf8'));
export const markdownUrl = data(compile(markdownSource));

const threadItemsSource = (await readFile(new URL('../entry/src/main/ets/protocol/ThreadItems.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl))
  .replace("'./HtmlRender'", JSON.stringify(htmlRenderUrl))
  .replace("'./McpApp'", JSON.stringify(mcpAppUrl))
  .replace("'./Markdown'", JSON.stringify(markdownUrl));
export const threadItemsUrl = data(compile(threadItemsSource));

const markdownLinksSource = (await readFile(new URL('../entry/src/main/ets/protocol/MarkdownLinks.ts', import.meta.url), 'utf8'));
export const markdownLinksUrl = data(compile(markdownLinksSource));

const mediaTransferSource = (await readFile(new URL('../entry/src/main/ets/protocol/MediaTransfer.ts', import.meta.url), 'utf8'));
export const mediaTransferUrl = data(compile(mediaTransferSource));

const mermaidSource = (await readFile(new URL('../entry/src/main/ets/protocol/Mermaid.ts', import.meta.url), 'utf8'));
export const mermaidUrl = data(compile(mermaidSource));

const filesSource = (await readFile(new URL('../entry/src/main/ets/protocol/Files.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
export const filesUrl = data(compile(filesSource));

const r5Source = (await readFile(new URL('../entry/src/main/ets/protocol/R5.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl))
  .replace("'./FilePreview'", JSON.stringify(filePreviewUrl));
export const r5Url = data(compile(r5Source));

const floatingStatusSource = (await readFile(new URL('../entry/src/main/ets/protocol/FloatingStatus.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl))
  .replace("'./Projects'", JSON.stringify(projectsUrl))
  .replace("'./R4'", JSON.stringify(r4Url));
export const floatingStatusUrl = data(compile(floatingStatusSource));

const threadReposSource = (await readFile(new URL('../entry/src/main/ets/protocol/ThreadRepositories.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl))
  .replace("'./Projects'", JSON.stringify(projectsUrl));
export const threadRepositoriesUrl = data(compile(threadReposSource));

const linkedThreadSource = (await readFile(new URL('../entry/src/main/ets/protocol/LinkedThread.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
export const linkedThreadUrl = data(compile(linkedThreadSource));

const sideThreadSource = (await readFile(new URL('../entry/src/main/ets/protocol/SideThread.ts', import.meta.url), 'utf8'))
  .replace("'./Projects'", JSON.stringify(projectsUrl));
export const sideThreadUrl = data(compile(sideThreadSource));

const linkBatchSource = (await readFile(new URL('../entry/src/main/ets/protocol/LinkBatch.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
export const linkBatchUrl = data(compile(linkBatchSource));

const serverClockSource = (await readFile(new URL('../entry/src/main/ets/protocol/ServerClock.ts', import.meta.url), 'utf8'));
export const serverClockUrl = data(compile(serverClockSource));

const agentFeedbackSource = (await readFile(new URL('../entry/src/main/ets/protocol/AgentFeedback.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
export const agentFeedbackUrl = data(compile(agentFeedbackSource));

const powerPolicySource = (await readFile(new URL('../entry/src/main/ets/protocol/PowerPolicy.ts', import.meta.url), 'utf8'));
export const powerPolicyUrl = data(compile(powerPolicySource));

const pdfPreviewSource = (await readFile(new URL('../entry/src/main/ets/protocol/PdfPreview.ts', import.meta.url), 'utf8'));
export const pdfPreviewUrl = data(compile(pdfPreviewSource));

const issuesSource = (await readFile(new URL('../entry/src/main/ets/protocol/Issues.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
export const issuesUrl = data(compile(issuesSource));

const voiceProtocolSource = (await readFile(new URL('../entry/src/main/ets/protocol/VoiceProtocol.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
export const voiceProtocolUrl = data(compile(voiceProtocolSource));

const awarenessSource = (await readFile(new URL('../entry/src/main/ets/protocol/Awareness.ts', import.meta.url), 'utf8'));
export const awarenessUrl = data(compile(awarenessSource));

const localNotificationsSource = (await readFile(new URL('../entry/src/main/ets/protocol/LocalNotifications.ts', import.meta.url), 'utf8'))
  .replace("'./Awareness'", JSON.stringify(awarenessUrl));
export const localNotificationsUrl = data(compile(localNotificationsSource));

const pushKitSource = (await readFile(new URL('../entry/src/main/ets/protocol/PushKit.ts', import.meta.url), 'utf8'))
  .replace("'./LocalNotifications'", JSON.stringify(localNotificationsUrl));
export const pushKitUrl = data(compile(pushKitSource));

const capabilitiesSource = (await readFile(new URL('../entry/src/main/ets/protocol/Capabilities.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
export const capabilitiesUrl = data(compile(capabilitiesSource));

const rpcPermissionsSource = (await readFile(new URL('../entry/src/main/ets/protocol/RpcPermissions.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl))
  .replace("'./Capabilities'", JSON.stringify(capabilitiesUrl));
export const rpcPermissionsUrl = data(compile(rpcPermissionsSource));

const threadDeltaSource = (await readFile(new URL('../entry/src/main/ets/protocol/ThreadDelta.ts', import.meta.url), 'utf8'));
export const threadDeltaUrl = data(compile(threadDeltaSource));

const routeHealthSource = (await readFile(new URL('../entry/src/main/ets/protocol/RouteHealth.ts', import.meta.url), 'utf8'));
export const routeHealthUrl = data(compile(routeHealthSource));

const threadListPerfSource = (await readFile(new URL('../entry/src/main/ets/protocol/ThreadListPerf.ts', import.meta.url), 'utf8'));
export const threadListPerfUrl = data(compile(threadListPerfSource));

const serverConfigWireSource = (await readFile(new URL('../entry/src/main/ets/protocol/ServerConfigWire.ts', import.meta.url), 'utf8'));
export const serverConfigWireUrl = data(compile(serverConfigWireSource));

const hostPressureSource = (await readFile(new URL('../entry/src/main/ets/protocol/HostPressure.ts', import.meta.url), 'utf8'));
export const hostPressureUrl = data(compile(hostPressureSource));

const relayHostRequestsSource = (await readFile(new URL('../entry/src/main/ets/protocol/RelayHostRequests.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
export const relayHostRequestsUrl = data(compile(relayHostRequestsSource));

const threadHandoffSource = (await readFile(new URL('../entry/src/main/ets/protocol/ThreadHandoff.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
export const threadHandoffUrl = data(compile(threadHandoffSource));

const agentToolsSource = (await readFile(new URL('../entry/src/main/ets/protocol/AgentTools.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
export const agentToolsUrl = data(compile(agentToolsSource));

const mcpGatewaySource = (await readFile(new URL('../entry/src/main/ets/protocol/McpGateway.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
export const mcpGatewayUrl = data(compile(mcpGatewaySource));

const pastedSecretsSource = (await readFile(new URL('../entry/src/main/ets/protocol/PastedSecrets.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
export const pastedSecretsUrl = data(compile(pastedSecretsSource));

const readAloudSource = (await readFile(new URL('../entry/src/main/ets/protocol/ReadAloud.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
export const readAloudUrl = data(compile(readAloudSource));

const previewSource = (await readFile(new URL('../entry/src/main/ets/protocol/Preview.ts', import.meta.url), 'utf8'));
export const previewUrl = data(compile(previewSource));

const devicePreviewSource = (await readFile(new URL('../entry/src/main/ets/protocol/DevicePreview.ts', import.meta.url), 'utf8'));
export const devicePreviewUrl = data(compile(devicePreviewSource));

const promptSuggestionSource = (await readFile(new URL('../entry/src/main/ets/protocol/PromptSuggestion.ts', import.meta.url), 'utf8'));
export const promptSuggestionUrl = data(compile(promptSuggestionSource));

const threadGroupsSource = (await readFile(new URL('../entry/src/main/ets/protocol/ThreadGroups.ts', import.meta.url), 'utf8'));
export const threadGroupsUrl = data(compile(threadGroupsSource));

const scheduledTasksSource = (await readFile(new URL('../entry/src/main/ets/protocol/ScheduledTasks.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
export const scheduledTasksUrl = data(compile(scheduledTasksSource));

const sourceControlSettingsSource = (await readFile(new URL('../entry/src/main/ets/protocol/SourceControlSettings.ts', import.meta.url), 'utf8'))
  .replace("'./Wire'", JSON.stringify(wireUrl));
export const sourceControlSettingsUrl = data(compile(sourceControlSettingsSource));
