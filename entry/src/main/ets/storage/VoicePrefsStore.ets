import { fileIo } from '@kit.CoreFileKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { util } from '@kit.ArkTS';
import {
  defaultVoiceGrantFile,
  defaultVoicePrefs,
  parseVoiceDestination,
  parseVoiceGrantFile,
  parseVoicePrefs,
  VoiceDestination,
  VoiceGrant,
  VoiceGrantFile,
  VoiceGrantProvider,
  VoicePrefs,
  VoicePrefsPatch
} from '../protocol/VoiceProtocol';

// Atomic store matching DraftStore: temp file + fsync + read-back verification + rename + serialized write queue.
// Keeps voice-grant.json strictly separate from voice-prefs.json so preference writes can never restore a revoked grant.
export class VoicePrefsStore implements VoiceGrantProvider {
  private grantPath: string;
  private prefsPath: string;
  private grantState: VoiceGrantFile = defaultVoiceGrantFile();
  private prefsState: VoicePrefs = defaultVoicePrefs();
  private grantTail: Promise<void> = Promise.resolve();
  private grantSaving: boolean = false;
  private prefsTail: Promise<void> = Promise.resolve();
  private prefsSaving: boolean = false;
  private listeners: Set<() => void> = new Set();

  constructor(filesDir: string) {
    this.grantPath = filesDir + '/voice-grant.json';
    this.prefsPath = filesDir + '/voice-prefs.json';
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return (): void => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    for (const listener of this.listeners) {
      try { listener(); } catch (_) {}
    }
  }

  getAudioGrant(): VoiceGrant | null {
    return this.grantState.audioGrant;
  }

  getCleanupGrant(): string | null {
    return this.grantState.cleanupGrant;
  }

  getPrefs(): VoicePrefs {
    return {
      schemaVersion: this.prefsState.schemaVersion,
      streamingEnabled: this.prefsState.streamingEnabled,
      speechLanguage: this.prefsState.speechLanguage,
      speechRemoveFillerWords: this.prefsState.speechRemoveFillerWords,
      speechSilenceFiltering: this.prefsState.speechSilenceFiltering
    };
  }

  load(): void {
    this.grantState = this.readGrantSync();
    this.prefsState = this.readPrefsSync();
    this.emit();
  }

  async setAudioDestination(destination: VoiceDestination | null): Promise<VoiceGrant | null> {
    const validated = destination === null ? null : parseVoiceDestination(destination as Object);
    if (destination !== null && validated === null) {
      throw new Error('语音转写目标无效');
    }
    const nextGrant: VoiceGrant | null = validated === null
      ? null
      : { id: util.generateRandomUUID(), destination: validated };
    // Never leave the previous destination armed while saving a change.
    const nextFile: VoiceGrantFile = {
      schemaVersion: 1,
      audioGrant: nextGrant,
      cleanupGrant: this.grantState.cleanupGrant
    };
    this.grantState = nextFile;
    this.emit();
    try {
      await this.enqueueGrantSave(nextFile);
    } catch (error) {
      // Fail closed for the active session on write failure: disarm audio grant and clear stale disk grant.
      if (this.grantState === nextFile) {
        const disarmed: VoiceGrantFile = {
          schemaVersion: 1,
          audioGrant: null,
          cleanupGrant: this.grantState.cleanupGrant
        };
        this.grantState = disarmed;
        this.emit();
        await this.cleanupDiskGrantBestEffort(disarmed);
      }
      throw (error instanceof Error ? error : new Error('语音授权保存失败'));
    }
    return nextGrant;
  }

  async setCleanupEnabled(enabled: boolean): Promise<string | null> {
    const nextCleanup: string | null = enabled ? util.generateRandomUUID() : null;
    const nextFile: VoiceGrantFile = {
      schemaVersion: 1,
      audioGrant: this.grantState.audioGrant,
      cleanupGrant: nextCleanup
    };
    this.grantState = nextFile;
    this.emit();
    try {
      await this.enqueueGrantSave(nextFile);
    } catch (error) {
      if (this.grantState === nextFile) {
        const disarmed: VoiceGrantFile = {
          schemaVersion: 1,
          audioGrant: this.grantState.audioGrant,
          cleanupGrant: null
        };
        this.grantState = disarmed;
        this.emit();
        await this.cleanupDiskGrantBestEffort(disarmed);
      }
      throw (error instanceof Error ? error : new Error('语音润色授权保存失败'));
    }
    return nextCleanup;
  }

  async updatePrefs(patch: VoicePrefsPatch): Promise<VoicePrefs> {
    const current = this.prefsState;
    const candidateInput: VoicePrefs = {
      schemaVersion: 1,
      streamingEnabled: patch.streamingEnabled !== undefined ? patch.streamingEnabled : current.streamingEnabled,
      speechLanguage: patch.speechLanguage !== undefined ? patch.speechLanguage : current.speechLanguage,
      speechRemoveFillerWords: patch.speechRemoveFillerWords !== undefined
        ? patch.speechRemoveFillerWords
        : current.speechRemoveFillerWords,
      speechSilenceFiltering: patch.speechSilenceFiltering !== undefined
        ? patch.speechSilenceFiltering
        : current.speechSilenceFiltering
    };
    const candidate: VoicePrefs = parseVoicePrefs(candidateInput as Object);
    this.prefsState = candidate;
    this.emit();
    try {
      await this.enqueuePrefsSave(candidate);
    } catch (error) {
      this.prefsState = current;
      this.emit();
      throw (error instanceof Error ? error : new Error('语音偏好保存失败'));
    }
    return this.getPrefs();
  }

  private readGrantSync(): VoiceGrantFile {
    try {
      const parsed = JSON.parse(fileIo.readTextSync(this.grantPath)) as Object;
      return parseVoiceGrantFile(parsed);
    } catch (error) {
      if ((error as BusinessError).code === 13900002) return defaultVoiceGrantFile();
      return defaultVoiceGrantFile();
    }
  }

  private readPrefsSync(): VoicePrefs {
    try {
      const parsed = JSON.parse(fileIo.readTextSync(this.prefsPath)) as Object;
      return parseVoicePrefs(parsed);
    } catch (error) {
      if ((error as BusinessError).code === 13900002) return defaultVoicePrefs();
      return defaultVoicePrefs();
    }
  }

  private enqueueGrantSave(file: VoiceGrantFile): Promise<void> {
    const snapshot = JSON.stringify(parseVoiceGrantFile(file as Object));
    const run = async (): Promise<void> => {
      this.writeAtomicSync(this.grantPath, snapshot, '语音授权回读校验失败');
    };
    const next = this.grantSaving ? this.grantTail.then(run) : run();
    this.grantSaving = true;
    const settled = next.then(
      () => {
        if (this.grantTail === settled) this.grantSaving = false;
      },
      () => {
        if (this.grantTail === settled) this.grantSaving = false;
      }
    );
    this.grantTail = settled;
    return next;
  }

  private cleanupDiskGrantBestEffort(disarmed: VoiceGrantFile): Promise<void> {
    const snapshot = JSON.stringify(parseVoiceGrantFile(disarmed as Object));
    const run = async (): Promise<void> => {
      if (this.grantState !== disarmed) return;
      try {
        this.writeAtomicSync(this.grantPath, snapshot, '语音授权清理回读校验失败');
        return;
      } catch (_) {}
      try { fileIo.unlinkSync(this.grantPath + '.tmp'); } catch (_) {}
      try { fileIo.unlinkSync(this.grantPath); } catch (_) {}
    };
    const next = this.grantSaving ? this.grantTail.then(run) : run();
    this.grantSaving = true;
    const settled = next.then(
      () => {
        if (this.grantTail === settled) this.grantSaving = false;
      },
      () => {
        if (this.grantTail === settled) this.grantSaving = false;
      }
    );
    this.grantTail = settled;
    return settled;
  }

  private enqueuePrefsSave(prefs: VoicePrefs): Promise<void> {
    const snapshot = JSON.stringify(parseVoicePrefs(prefs as Object));
    const run = async (): Promise<void> => {
      this.writeAtomicSync(this.prefsPath, snapshot, '语音偏好回读校验失败');
    };
    const next = this.prefsSaving ? this.prefsTail.then(run) : run();
    this.prefsSaving = true;
    const settled = next.then(
      () => {
        if (this.prefsTail === settled) this.prefsSaving = false;
      },
      () => {
        if (this.prefsTail === settled) this.prefsSaving = false;
      }
    );
    this.prefsTail = settled;
    return next;
  }

  private writeAtomicSync(targetPath: string, content: string, verifyError: string): void {
    const temporary = targetPath + '.tmp';
    const fd = fileIo.openSync(
      temporary,
      fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC
    );
    try {
      fileIo.writeSync(fd.fd, content);
      fileIo.fsyncSync(fd.fd);
    } finally {
      fileIo.closeSync(fd);
    }
    if (fileIo.readTextSync(temporary) !== content) {
      throw new Error(verifyError);
    }
    fileIo.renameSync(temporary, targetPath);
  }
}

export let voicePrefsStore: VoicePrefsStore | undefined = undefined;

export function prepareVoicePrefs(filesDir: string): VoicePrefsStore {
  const store = new VoicePrefsStore(filesDir);
  store.load();
  voicePrefsStore = store;
  return store;
}
