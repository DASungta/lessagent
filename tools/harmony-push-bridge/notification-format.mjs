import { alertCopyForKind } from '../../entry/src/main/ets/protocol/Awareness.ts';

export const CONTENT_MODES = ['minimal', 'structured', 'rich'];
export const DEFAULT_CONTENT_MODE = 'structured';

const MAX_TITLE_CHARS = 48;
const MAX_BODY_CHARS = 140;
const MAX_INBOX_LINE_CHARS = 120;

export function normalizeContentMode(raw) {
  if (typeof raw !== 'string') return DEFAULT_CONTENT_MODE;
  const clean = raw.trim().toLowerCase();
  if (clean === 'minimal' || clean === 'structured' || clean === 'rich') return clean;
  return DEFAULT_CONTENT_MODE;
}

export function truncateText(raw, maxChars) {
  const clean = String(raw || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const chars = [...clean];
  if (chars.length <= maxChars) return clean;
  return chars.slice(0, Math.max(1, maxChars - 1)).join('').trimEnd() + '…';
}

export function sanitizeNotificationSnippet(raw, maxChars = 88) {
  if (typeof raw !== 'string' || !raw.trim()) return '';
  let text = raw;
  // Redact PEM blocks and common credential/token patterns before any push relay sees the snippet.
  text = text.replace(/-----BEGIN [A-Z0-9 ]+-----[\s\S]*?-----END [A-Z0-9 ]+-----/g, '[已脱敏凭据]');
  text = text.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}\b/gi, 'Bearer [已脱敏]');
  text = text.replace(/\b(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9]{16,}|xox[baprs]-[A-Za-z0-9-]{12,}|AIza[0-9A-Za-z_-]{20,}|AKIA[0-9A-Z]{16})\b/g, '[已脱敏密钥]');
  text = text.replace(/([?&](?:token|key|secret|password|passwd|code|wsTicket|auth|signature|X-Amz-Signature)=)[^&\s#)]+/gi, '$1[已脱敏]');
  // Strip noisy Markdown formatting while keeping readable content.
  text = text.replace(/```[a-zA-Z0-9_-]*\n?([\s\S]*?)```/g, (_, inner) => ' ' + String(inner || '').trim() + ' ');
  text = text.replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1');
  text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
  text = text.replace(/`([^`]+)`/g, '$1');
  text = text.replace(/^\s{0,3}(?:#{1,6}|>|-|\*|\d+\.)\s+/gm, '');
  text = text.replace(/[*_~]{1,3}([^*_~]+)[*_~]{1,3}/g, '$1');
  return truncateText(text, maxChars);
}

export function labelForApprovalSubkind(pendingRequestKind) {
  const k = typeof pendingRequestKind === 'string' ? pendingRequestKind.trim().toLowerCase() : '';
  if (k === 'command') return '命令审批';
  if (k === 'file-change') return '修改审批';
  if (k === 'file-read') return '读取审批';
  if (k === 'mcp-elicitation') return 'MCP 审批';
  if (k === 'permission') return '权限审批';
  if (k === 'dynamic_tool_call') return '工具审批';
  if (k === 'secret') return '凭据请求';
  return '等待审批';
}

function asObject(value) {
  return value !== null && value !== undefined && typeof value === 'object' && !Array.isArray(value)
    ? value
    : null;
}

function asString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

export function extractRichSummaryFromThreadSnapshot(rawSnapshot, kind, requestId = '') {
  const outer = asObject(rawSnapshot);
  if (!outer) return '';
  const snap = asObject(outer.snapshot) || outer;
  const items = Array.isArray(snap.items) ? snap.items : [];
  const runtimeRequests = Array.isArray(snap.runtimeRequests) ? snap.runtimeRequests : [];
  const pendingReqIds = new Set(
    runtimeRequests
      .filter((r) => asObject(r) && r.status === 'pending' && typeof r.id === 'string')
      .map((r) => r.id)
  );

  if (kind === 'approval') {
    let best = null;
    for (let i = items.length - 1; i >= 0; i -= 1) {
      const item = asObject(items[i]);
      if (!item) continue;
      if (item.type === 'approval_request') {
        const idMatch = requestId && item.requestId === requestId;
        const isPending = typeof item.requestId === 'string' && pendingReqIds.has(item.requestId);
        if (idMatch) { best = item; break; }
        if (!best && (isPending || pendingReqIds.size === 0)) best = item;
      } else if (item.type === 'secret_request') {
        const idMatch = requestId && item.requestId === requestId;
        const isPending = typeof item.requestId === 'string' && pendingReqIds.has(item.requestId);
        if (idMatch || (!best && isPending)) {
          const label = asString(item.label) || asString(item.reason);
          if (label) return `需要输入凭据：${label}`;
        }
      }
    }
    if (best) {
      const prompt = asString(best.prompt);
      const reason = asString(best.reason);
      const command = asString(best.command);
      const combined = prompt || command || reason;
      if (combined) return combined;
    }
  }

  if (kind === 'input') {
    let best = null;
    for (let i = items.length - 1; i >= 0; i -= 1) {
      const item = asObject(items[i]);
      if (!item || item.type !== 'user_input_request') continue;
      const idMatch = requestId && item.requestId === requestId;
      const isPending = typeof item.requestId === 'string' && pendingReqIds.has(item.requestId);
      if (idMatch) { best = item; break; }
      if (!best && (isPending || pendingReqIds.size === 0)) best = item;
    }
    if (best && Array.isArray(best.questions) && best.questions.length > 0) {
      const q = asObject(best.questions[0]);
      if (q) {
        const header = asString(q.header);
        const question = asString(q.question);
        if (header && question && header !== question) return `${header}：${question}`;
        if (question || header) return question || header;
      }
    }
  }

  if (kind === 'failed') {
    const runs = Array.isArray(snap.runs) ? snap.runs : [];
    for (let i = runs.length - 1; i >= 0; i -= 1) {
      const run = asObject(runs[i]);
      const err = asString(run?.errorMessage) || asString(run?.error);
      if (err) return err;
    }
    for (let i = items.length - 1; i >= 0; i -= 1) {
      const item = asObject(items[i]);
      if (!item) continue;
      if (item.type === 'error' || item.kind === 'error') {
        const msg = asString(item.message) || asString(item.text) || asString(item.label);
        if (msg) return msg;
      }
    }
  }

  // Fallback for completed / failed / input / approval: latest visible assistant message text.
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const item = asObject(items[i]);
    if (!item) continue;
    const isAssistant = item.role === 'assistant' || item.type === 'assistant_message';
    if (!isAssistant) continue;
    const text = asString(item.text) || asString(item.content);
    if (text) return text;
  }
  return '';
}

export function formatNotificationPayload(input) {
  const mode = normalizeContentMode(input?.mode);
  const kind = ['approval', 'input', 'completed', 'failed'].includes(input?.kind)
    ? input.kind
    : 'completed';
  const envLabel = truncateText(input?.environmentLabel || '', 24);

  if (mode === 'minimal') {
    const basic = alertCopyForKind(kind, envLabel);
    return { title: basic.title, body: basic.body };
  }

  const project = truncateText(input?.projectTitle || '', 24) || '简码';
  const thread = truncateText(input?.threadTitle || '', 44) || '未命名会话';
  const branch = truncateText(input?.branch || '', 24);
  const model = truncateText(input?.modelTitle || '', 28);
  const hasPlan = input?.hasActionableProposedPlan === true;
  const approvalLabel = labelForApprovalSubkind(input?.pendingRequestKind);

  let statusTag = '任务完成';
  let statusDetail = '任务已完成';
  let summaryLabel = '摘要';
  if (kind === 'approval') {
    statusTag = approvalLabel;
    statusDetail = '等待审批确认';
    summaryLabel = '请求';
  } else if (kind === 'input') {
    statusTag = '等待回复';
    statusDetail = '等待你的输入';
    summaryLabel = '提问';
  } else if (kind === 'completed') {
    statusTag = hasPlan ? '方案待确认' : '任务完成';
    statusDetail = hasPlan ? '已生成待确认方案' : '执行已完成';
    summaryLabel = '摘要';
  } else {
    statusTag = '任务失败';
    statusDetail = '执行异常中断';
    summaryLabel = '错误';
  }

  const title = truncateText(`${statusTag} · ${project}`, MAX_TITLE_CHARS);
  const envPart = envLabel ? `${envLabel}${branch ? ` (${branch})` : ''}` : (branch || '默认环境');
  const envPrefix = envLabel ? `[${envLabel}] ` : '';

  const richSnippet = mode === 'rich' ? sanitizeNotificationSnippet(input?.richSummary || '', 88) : '';

  if (mode === 'rich' && richSnippet) {
    const body = truncateText(`${envPrefix}${thread}：${richSnippet}`, MAX_BODY_CHARS);
    const line1 = truncateText(`会话：${thread}`, MAX_INBOX_LINE_CHARS);
    const line2 = truncateText(`${summaryLabel}：${richSnippet}`, MAX_INBOX_LINE_CHARS);
    const line3 = truncateText(`环境：${envPart}${model ? ` · ${model}` : ''}`, MAX_INBOX_LINE_CHARS);
    return {
      title,
      body,
      style: 3,
      inboxContent: [line1, line2, line3]
    };
  }

  // Structured (Tier A) — also graceful fallback when rich mode has no extractable snippet.
  const body = truncateText(`${envPrefix}${thread} · ${statusDetail}`, MAX_BODY_CHARS);
  const line1 = truncateText(`会话：${thread}`, MAX_INBOX_LINE_CHARS);
  const line2 = truncateText(`环境：${envPart}`, MAX_INBOX_LINE_CHARS);
  const line3 = truncateText(`状态：${statusDetail}${model ? ` · ${model}` : ''}`, MAX_INBOX_LINE_CHARS);
  return {
    title,
    body,
    style: 3,
    inboxContent: [line1, line2, line3]
  };
}
