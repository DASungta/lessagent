import { speechRecognizer } from '@kit.CoreSpeechKit';
import { VoiceEngineAdapter, VoiceFrames, VoiceInputErrorCode, VoiceState, VoiceTranscript } from '../protocol/Voice';
import { VoiceCapture } from './VoiceCapture';

const VOICE_START_TIMEOUT_MS: number = 10000;
const VOICE_SOFT_LIMIT_MS: number = 59500;
const VOICE_FINISH_TIMEOUT_MS: number = 10000;
const VOICE_BACKGROUND_FINISH_TIMEOUT_MS: number = 2500;

export class VoiceInput implements VoiceEngineAdapter {
  private engine: speechRecognizer.SpeechRecognitionEngine | undefined = undefined;
  private capture: VoiceCapture = new VoiceCapture();
  private generation: number = 0;
  private session: string = '';
  private phase: string = 'idle';
  private frames: VoiceFrames = new VoiceFrames();
  private transcript: VoiceTranscript = new VoiceTranscript();
  private timer: number = -1;
  private update: (state: VoiceState) => void = () => {};
  private onAudioLevel: ((decibels: number) => void) | undefined = undefined;
  private userFinishing: boolean = false;
  private limitStopping: boolean = false;
  private backgroundFinishing: boolean = false;
  private engineStarted: boolean = false;
  private usedLongMode: boolean = false;
  private usedStartExtraParams: boolean = false;

  latestDecibels(): number {
    return this.capture.latestDecibels();
  }

  private emit(
    phase: string,
    message: string = '',
    autoStopped: boolean = false,
    errorCode?: VoiceInputErrorCode
  ): void {
    this.phase = phase;
    const state: VoiceState = { phase, text: this.transcript.text, message };
    if (autoStopped) state.autoStopped = true;
    if (errorCode) state.errorCode = errorCode;
    this.update(state);
  }

  private async createRecognitionEngine(): Promise<speechRecognizer.SpeechRecognitionEngine> {
    const longExtra: Record<string, Object> = { 'recognizerMode': 'long' };
    try {
      const engine = await speechRecognizer.createEngine({ language: 'zh-CN', online: 1, extraParams: longExtra });
      this.usedLongMode = true;
      return engine;
    } catch (_) {
      this.usedLongMode = false;
      return await speechRecognizer.createEngine({ language: 'zh-CN', online: 1 });
    }
  }

  private startEngineListening(
    engine: speechRecognizer.SpeechRecognitionEngine,
    session: string,
    withExtraParams: boolean
  ): void {
    const audioInfo: speechRecognizer.AudioInfo = {
      audioType: 'pcm',
      sampleRate: 16000,
      soundChannel: 1,
      sampleBit: 16
    };
    if (withExtraParams) {
      const startExtra: Record<string, Object> = {
        'recognitionMode': 1,
        'vadBegin': 10000,
        'vadEnd': 5000,
        'maxAudioDuration': 60000
      };
      this.usedStartExtraParams = true;
      try {
        engine.startListening({ sessionId: session, audioInfo, extraParams: startExtra });
        return;
      } catch (_) {
        this.usedStartExtraParams = false;
      }
    }
    this.usedStartExtraParams = false;
    engine.startListening({ sessionId: session, audioInfo });
  }

  private isTerminalOrEnding(): boolean {
    return this.phase === 'ending' || this.phase === 'idle' || this.phase === 'error';
  }

  async start(update: (state: VoiceState) => void, onAudioLevel?: (decibels: number) => void): Promise<void> {
    const generation = ++this.generation;
    await this.release();
    if (generation !== this.generation) return;
    this.update = update;
    this.onAudioLevel = onAudioLevel;
    this.transcript = new VoiceTranscript();
    this.frames.clear();
    this.userFinishing = false;
    this.limitStopping = false;
    this.backgroundFinishing = false;
    this.engineStarted = false;
    this.usedLongMode = false;
    this.usedStartExtraParams = false;
    this.session = 'voice-' + Date.now() + '-' + generation;
    const session = this.session;
    this.emit('preparing', '正在准备设备端识别…');
    try {
      const engine = await this.createRecognitionEngine();
      if (generation !== this.generation) {
        try { engine.shutdown(); } catch (_) {}
        return;
      }
      this.engine = engine;
      const captureToken = await this.capture.prepare({
        onData: (chunk: Uint8Array, decibels: number): void => {
          if (generation !== this.generation || (this.phase !== 'recording' && this.phase !== 'finishing')) return;
          if (this.onAudioLevel) this.onAudioLevel(decibels);
          try {
            for (const frame of this.frames.push(chunk)) {
              engine.writeAudio(session, frame);
            }
          } catch (_) {
            void this.fail(generation, '语音数据处理失败，请重新录入', 'transcription-failed');
          }
        },
        onInterrupt: (): void => {
          if (generation === this.generation && !this.isTerminalOrEnding()) {
            void this.fail(generation, '麦克风被其他应用中断，请重新录入', 'interrupted');
          }
        }
      });
      if (generation !== this.generation) {
        await this.capture.release(captureToken).catch(() => {});
        try { engine.cancel(session); } catch (_) {}
        try { engine.shutdown(); } catch (_) {}
        return;
      }
      engine.setListener({
        onStart: (id: string, _message: string): void => {
          if (generation !== this.generation || id !== session || this.isTerminalOrEnding()) return;
          this.engineStarted = true;
          this.clearTimer();
          this.emit('recording', '正在聆听，最长 60 秒');
          this.timer = setTimeout(() => {
            if (generation !== this.generation || this.phase !== 'recording') return;
            this.limitStopping = true;
            void this.finish(false);
          }, VOICE_SOFT_LIMIT_MS) as number;
          void this.capture.start(captureToken).catch(() => {
            void this.fail(generation, '无法启动麦克风，请检查权限或占用', 'microphone-failed');
          });
        },
        onEvent: (_id: string, _code: number, _message: string): void => {},
        onResult: (id: string, result: speechRecognizer.SpeechRecognitionResult): void => {
          if (generation !== this.generation || id !== session || this.isTerminalOrEnding()) return;
          this.transcript.accept(result.result, result.isFinal);
          this.emit(this.phase);
          if (result.isLast) {
            const earlyStop = !this.userFinishing && !this.limitStopping && !this.backgroundFinishing;
            void this.complete(generation, earlyStop);
          }
        },
        onComplete: (id: string, _message: string): void => {
          if (generation !== this.generation || id !== session || this.isTerminalOrEnding()) return;
          const earlyStop = !this.userFinishing && !this.limitStopping && !this.backgroundFinishing;
          void this.complete(generation, earlyStop);
        },
        onError: (id: string, code: number, _message: string): void => {
          if (generation !== this.generation || id !== session || this.isTerminalOrEnding()) return;
          if (!this.engineStarted && this.usedStartExtraParams && code === 401) {
            try {
              this.startEngineListening(engine, session, false);
              return;
            } catch (_) {}
          }
          if (this.backgroundFinishing && this.transcript.text.trim().length > 0) {
            void this.complete(generation, false);
            return;
          }
          void this.fail(generation, '设备端识别失败（' + code + '），请重试或键盘输入', 'transcription-failed');
        }
      });
      this.timer = setTimeout(() => {
        void this.fail(generation, '设备端语音服务未响应，请重试', 'start-failed');
      }, VOICE_START_TIMEOUT_MS) as number;
      this.startEngineListening(engine, session, true);
    } catch (_) {
      await this.fail(generation, '设备端中文识别不可用，请检查系统语音能力后重试。不会改用云端识别。', 'unavailable');
    }
  }

  async finish(forBackground: boolean = false): Promise<void> {
    if (this.phase !== 'recording' || !this.engine) return;
    const generation = this.generation;
    if (forBackground) this.backgroundFinishing = true;
    else if (!this.limitStopping) this.userFinishing = true;
    this.emit('finishing', forBackground ? '正在切至后台并整理已识别文字…' : '正在完成识别…');
    this.clearTimer();
    try {
      await this.capture.release();
      if (generation !== this.generation || !this.engine) return;
      const frame = this.frames.finish();
      if (frame) this.engine.writeAudio(this.session, frame);
      const timeoutMs = forBackground ? VOICE_BACKGROUND_FINISH_TIMEOUT_MS : VOICE_FINISH_TIMEOUT_MS;
      this.timer = setTimeout(() => {
        if (forBackground && this.transcript.text.trim().length > 0) {
          void this.complete(generation, false);
          return;
        }
        if (forBackground) {
          void this.abortSilently(generation);
          return;
        }
        void this.fail(generation, '识别结果等待超时，请重新录入', 'finish-failed');
      }, timeoutMs) as number;
      this.engine.finish(this.session);
    } catch (_) {
      if (forBackground && this.transcript.text.trim().length > 0) {
        await this.complete(generation, false);
        return;
      }
      await this.fail(generation, '完成识别失败，请重新录入', 'finish-failed');
    }
  }

  private async complete(generation: number, autoStopped: boolean): Promise<void> {
    if (generation !== this.generation) return;
    this.phase = 'ending';
    const ending = ++this.generation;
    await this.release();
    if (ending !== this.generation) return;
    const hasText = this.transcript.text.trim().length > 0;
    let message = '没有识别到语音，请重试';
    if (hasText) {
      if (autoStopped) {
        message = (this.usedLongMode && this.usedStartExtraParams)
          ? '系统检测停顿已自动结束录音'
          : '语音识别已自动结束';
      } else if (this.limitStopping) message = '已达到单次 60 秒录音上限，已自动结束';
      else if (this.backgroundFinishing) message = '已切至后台并保留已识别文字';
      else message = '请检查文字后加入草稿';
    }
    this.emit('ready', message, hasText && (autoStopped || this.limitStopping || this.backgroundFinishing));
  }

  private async abortSilently(generation: number): Promise<void> {
    if (generation !== this.generation) return;
    this.phase = 'ending';
    const ending = ++this.generation;
    this.transcript = new VoiceTranscript();
    await this.release();
    if (ending === this.generation) this.emit('idle', '');
  }

  private async fail(
    generation: number,
    message: string,
    errorCode: VoiceInputErrorCode = 'transcription-failed'
  ): Promise<void> {
    if (generation !== this.generation) return;
    this.phase = 'ending';
    const ending = ++this.generation;
    this.transcript = new VoiceTranscript();
    await this.release();
    if (ending === this.generation) this.emit('error', message, false, errorCode);
  }

  async cancel(): Promise<void> {
    ++this.generation;
    this.transcript = new VoiceTranscript();
    this.phase = 'idle';
    await this.release();
  }

  private clearTimer(): void {
    if (this.timer >= 0) clearTimeout(this.timer);
    this.timer = -1;
  }

  private async release(): Promise<void> {
    this.clearTimer();
    this.frames.clear();
    const engine = this.engine;
    this.engine = undefined;
    try { engine?.cancel(this.session); } catch (_) {}
    try { engine?.shutdown(); } catch (_) {}
    try {
      await this.capture.release();
    } catch (_) {
      this.emit('error', '麦克风资源释放失败，请退出应用检查系统麦克风指示', false, 'microphone-failed');
    }
  }
}
