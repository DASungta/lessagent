import { readFile } from 'node:fs/promises';
import { compile, data, projectsUrl, threadGroupsUrl, threadListPerfUrl } from './load-core.mjs';

export async function loadThreadListClass() {
  const threadRowUrl = data(compile(
    (await readFile(new URL('../entry/src/main/ets/protocol/ThreadRow.ts', import.meta.url), 'utf8'))
      .replace("'./ThreadGroups'", JSON.stringify(threadGroupsUrl))
  ));
  const raw = await readFile(new URL('../entry/src/main/ets/components/ThreadList.ets', import.meta.url), 'utf8');
  // Non-UI methods are interleaved with builders. Keep the production imports,
  // field initializers and event handlers, including methods below the first builder.
  const body = raw.split('  build()')[0].replace(/^  @Builder\n[^]*?^  \}$/gm, '') + '}';
  const js = body
    .replace("import { LengthMetrics } from '@kit.ArkUI';", '')
    .replace("import { EnvironmentEntry } from '../protocol/Environment';", '')
    .replace(/^import\s+[^\n]*?from\s+['"](?:\.\/|\.\.\/common\/Theme)[^'"]*['"];\n/gm, '')
    .replace("'../protocol/Projects'", JSON.stringify(projectsUrl))
    .replace("'../protocol/ThreadRow'", JSON.stringify(threadRowUrl))
    .replace("'../protocol/ThreadGroups'", JSON.stringify(threadGroupsUrl))
    .replace("'../protocol/ThreadListPerf'", JSON.stringify(threadListPerfUrl))
    .replace(/@Prop\s+@Watch\([^)]*\)\s+/g, '')
    .replace(/@(?:Prop|State)\s+/g, '')
    .replace(/new Scroller\(\)/g, '{}')
    .replace(/new TextInputController\(\)/g, '{}')
    .replace(/:\s*Scroller\b/g, ': any')
    .replace(/:\s*TextInputController\b/g, ': any')
    .replace(/:\s*KeyEvent\b/g, ': any')
    .replace(/:\s*Resource\b/g, ': any')
    .replace(/:\s*ResourceColor\b/g, ': any')
    .replace(/\$r\(([^)]+)\)/g, '$1')
    .replace('@Component\nexport struct ThreadList', 'export class ThreadList');
  return (await import(data(compile(js)))).ThreadList;
}
