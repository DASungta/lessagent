import { ChatAttachment, ChatMessage } from '../protocol/Wire';

export type MessageListUpdateKind = 'noop' | 'update' | 'append' | 'prepend' | 'reload';

export interface MessageSourceUpdateDelta {
  kind: MessageListUpdateKind;
  prependedCount: number;
  appendedCount: number;
  addedIndices: number[];
  changedIndices: number[];
}

export function sameStringList(a: string[] | undefined, b: string[] | undefined): boolean {
  if (a === b) return true;
  const lenA = a === undefined ? 0 : a.length;
  const lenB = b === undefined ? 0 : b.length;
  if (lenA !== lenB) return false;
  if (lenA === 0) return true;
  const left = a as string[];
  const right = b as string[];
  for (let i = 0; i < lenA; i += 1) {
    if (left[i] !== right[i]) return false;
  }
  return true;
}

function sameAttachments(a: ChatAttachment[] | undefined, b: ChatAttachment[] | undefined): boolean {
  if (a === b) return true;
  const lenA = a === undefined ? 0 : a.length;
  const lenB = b === undefined ? 0 : b.length;
  if (lenA !== lenB) return false;
  if (lenA === 0) return true;
  const left = a as ChatAttachment[];
  const right = b as ChatAttachment[];
  for (let i = 0; i < lenA; i += 1) {
    const l = left[i];
    const r = right[i];
    if (l === r) continue;
    if (l.id !== r.id || l.type !== r.type || l.name !== r.name ||
      l.mimeType !== r.mimeType || l.sizeBytes !== r.sizeBytes ||
      l.fullSizeBytes !== r.fullSizeBytes) {
      return false;
    }
  }
  return true;
}

function hasMessageRowChanged(prev: ChatMessage, next: ChatMessage): boolean {
  if (prev === next) return false;
  return prev.role !== next.role ||
    prev.text !== next.text ||
    prev.streaming !== next.streaming ||
    prev.timestamp !== next.timestamp ||
    prev.runId !== next.runId ||
    !sameStringList(prev.attachmentNames, next.attachmentNames) ||
    !sameAttachments(prev.attachments, next.attachments);
}

export function classifyMessageListUpdate(prev: ChatMessage[], next: ChatMessage[]): MessageSourceUpdateDelta {
  if (prev.length === 0 && next.length === 0) {
    return { kind: 'noop', prependedCount: 0, appendedCount: 0, addedIndices: [], changedIndices: [] };
  }
  if (prev.length === 0 || next.length < prev.length) {
    return { kind: 'reload', prependedCount: 0, appendedCount: 0, addedIndices: [], changedIndices: [] };
  }

  let prefixAligned = true;
  for (let i = 0; i < prev.length; i += 1) {
    if (prev[i].id !== next[i].id) {
      prefixAligned = false;
      break;
    }
  }
  if (prefixAligned) {
    const changedIndices: number[] = [];
    for (let i = 0; i < prev.length; i += 1) {
      if (hasMessageRowChanged(prev[i], next[i])) {
        changedIndices.push(i);
      }
    }
    const addedIndices: number[] = [];
    for (let i = prev.length; i < next.length; i += 1) {
      addedIndices.push(i);
    }
    const appendedCount = next.length - prev.length;
    const kind: MessageListUpdateKind = appendedCount > 0
      ? 'append'
      : (changedIndices.length > 0 ? 'update' : 'noop');
    return { kind, prependedCount: 0, appendedCount, addedIndices, changedIndices };
  }

  const shift = next.length - prev.length;
  if (shift > 0 && prev[0].id.length > 0 && prev[0].id === next[shift].id) {
    let suffixAligned = true;
    for (let i = 1; i < prev.length; i += 1) {
      if (prev[i].id !== next[i + shift].id) {
        suffixAligned = false;
        break;
      }
    }
    if (suffixAligned) {
      const addedIndices: number[] = [];
      for (let i = 0; i < shift; i += 1) {
        addedIndices.push(i);
      }
      const changedIndices: number[] = [];
      for (let i = 0; i < prev.length; i += 1) {
        if (hasMessageRowChanged(prev[i], next[i + shift])) {
          changedIndices.push(i + shift);
        }
      }
      return {
        kind: 'prepend',
        prependedCount: shift,
        appendedCount: 0,
        addedIndices,
        changedIndices
      };
    }
  }

  return { kind: 'reload', prependedCount: 0, appendedCount: 0, addedIndices: [], changedIndices: [] };
}

export class MessageSource implements IDataSource {
  private rows: ChatMessage[] = [];
  private listeners: DataChangeListener[] = [];
  lastPrependedCount: number = 0;
  lastUpdateDelta: MessageSourceUpdateDelta = {
    kind: 'noop',
    prependedCount: 0,
    appendedCount: 0,
    addedIndices: [],
    changedIndices: []
  };

  totalCount(): number { return this.rows.length; }
  getData(index: number): ChatMessage { return this.rows[index]; }
  registerDataChangeListener(listener: DataChangeListener): void { this.listeners.push(listener); }
  unregisterDataChangeListener(listener: DataChangeListener): void {
    this.listeners = this.listeners.filter((value: DataChangeListener) => value !== listener);
  }

  update(rows: ChatMessage[]): void {
    this.updateWithDelta(rows);
  }

  updateWithDelta(rows: ChatMessage[]): MessageSourceUpdateDelta {
    const previous = this.rows;
    const next = rows.slice();
    const delta = classifyMessageListUpdate(previous, next);
    this.rows = next;
    this.lastPrependedCount = delta.prependedCount;
    this.lastUpdateDelta = delta;

    if (delta.kind === 'noop') {
      return delta;
    }
    if (delta.kind === 'reload') {
      for (let l = 0; l < this.listeners.length; l += 1) {
        this.listeners[l].onDataReloaded();
      }
      return delta;
    }
    if (delta.kind === 'prepend') {
      for (let i = 0; i < delta.addedIndices.length; i += 1) {
        const index = delta.addedIndices[i];
        for (let l = 0; l < this.listeners.length; l += 1) {
          this.listeners[l].onDataAdd(index);
        }
      }
      for (let i = 0; i < delta.changedIndices.length; i += 1) {
        const index = delta.changedIndices[i];
        for (let l = 0; l < this.listeners.length; l += 1) {
          this.listeners[l].onDataChange(index);
        }
      }
      return delta;
    }
    for (let i = 0; i < delta.changedIndices.length; i += 1) {
      const index = delta.changedIndices[i];
      for (let l = 0; l < this.listeners.length; l += 1) {
        this.listeners[l].onDataChange(index);
      }
    }
    for (let i = 0; i < delta.addedIndices.length; i += 1) {
      const index = delta.addedIndices[i];
      for (let l = 0; l < this.listeners.length; l += 1) {
        this.listeners[l].onDataAdd(index);
      }
    }
    return delta;
  }
}
