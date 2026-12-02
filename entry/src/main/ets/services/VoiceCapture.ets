import { audio } from '@kit.AudioKit';
import { computePcm16Decibels, VOICE_NOISE_FLOOR_DECIBELS } from '../protocol/Voice';

export interface VoiceCaptureCallbacks {
  onData: (chunk: Uint8Array, decibels: number) => void;
  onInterrupt: () => void;
}

export interface VoiceCaptureAdapter {
  prepare(callbacks: VoiceCaptureCallbacks): Promise<number>;
  start(token?: number): Promise<void>;
  stop(token?: number): Promise<void>;
  release(token?: number): Promise<void>;
  latestDecibels(): number;
}

export class VoiceCapture implements VoiceCaptureAdapter {
  private capturer: audio.AudioCapturer | undefined = undefined;
  private generation: number = 0;
  private running: boolean = false;
  private lastDecibels: number = VOICE_NOISE_FLOOR_DECIBELS;
  private usedVoiceRecognitionSource: boolean = false;
  private callbacks: VoiceCaptureCallbacks | undefined = undefined;

  latestDecibels(): number {
    return this.running ? this.lastDecibels : VOICE_NOISE_FLOOR_DECIBELS;
  }

  private createStreamInfo(): audio.AudioStreamInfo {
    return {
      samplingRate: audio.AudioSamplingRate.SAMPLE_RATE_16000,
      channels: audio.AudioChannel.CHANNEL_1,
      sampleFormat: audio.AudioSampleFormat.SAMPLE_FORMAT_S16LE,
      encodingType: audio.AudioEncodingType.ENCODING_TYPE_RAW
    };
  }

  private async createCapturer(preferVoiceRecognition: boolean): Promise<audio.AudioCapturer> {
    const streamInfo = this.createStreamInfo();
    const voiceRecSource = audio.SourceType.SOURCE_TYPE_VOICE_RECOGNITION;
    if (preferVoiceRecognition && voiceRecSource !== undefined) {
      try {
        const capturer = await audio.createAudioCapturer({
          streamInfo,
          capturerInfo: { source: voiceRecSource, capturerFlags: 0 }
        });
        this.usedVoiceRecognitionSource = true;
        return capturer;
      } catch (_) {
        // Fallback to standard microphone source on devices rejecting VOICE_RECOGNITION.
      }
    }
    this.usedVoiceRecognitionSource = false;
    return await audio.createAudioCapturer({
      streamInfo,
      capturerInfo: { source: audio.SourceType.SOURCE_TYPE_MIC, capturerFlags: 0 }
    });
  }

  private isStoppingInterrupt(event: audio.InterruptEvent): boolean {
    if (event.eventType !== audio.InterruptType.INTERRUPT_TYPE_BEGIN) return false;
    const hint = event.hintType;
    if (hint === undefined || hint === null) return true;
    if (hint === audio.InterruptHint.INTERRUPT_HINT_DUCK ||
      hint === audio.InterruptHint.INTERRUPT_HINT_UNDUCK ||
      hint === audio.InterruptHint.INTERRUPT_HINT_RESUME ||
      hint === audio.InterruptHint.INTERRUPT_HINT_NONE) {
      return false;
    }
    return true;
  }

  private bindCapturerEvents(
    capturer: audio.AudioCapturer,
    generation: number,
    callbacks: VoiceCaptureCallbacks
  ): void {
    capturer.on('readData', (buffer: ArrayBuffer): void => {
      if (generation !== this.generation || !this.running) return;
      const chunk = new Uint8Array(buffer);
      const decibels = computePcm16Decibels(chunk);
      this.lastDecibels = decibels;
      callbacks.onData(chunk, decibels);
    });
    capturer.on('audioInterrupt', (event: audio.InterruptEvent): void => {
      if (generation === this.generation && this.isStoppingInterrupt(event)) {
        callbacks.onInterrupt();
      }
    });
  }

  async prepare(callbacks: VoiceCaptureCallbacks): Promise<number> {
    const generation = ++this.generation;
    await this.releaseInternal();
    if (generation !== this.generation) return generation;
    this.lastDecibels = VOICE_NOISE_FLOOR_DECIBELS;
    this.callbacks = callbacks;
    const capturer = await this.createCapturer(true);
    if (generation !== this.generation) {
      try { await capturer.release(); } catch (_) {}
      return generation;
    }
    this.capturer = capturer;
    this.bindCapturerEvents(capturer, generation, callbacks);
    return generation;
  }

  async start(token?: number): Promise<void> {
    if (token !== undefined && token !== this.generation) return;
    const generation = this.generation;
    const capturer = this.capturer;
    if (!capturer) throw new Error('麦克风未就绪');
    this.running = true;
    try {
      await capturer.start();
    } catch (error) {
      if (this.usedVoiceRecognitionSource && generation === this.generation && this.callbacks) {
        const callbacks = this.callbacks;
        try { capturer.off('readData'); } catch (_) {}
        try { capturer.off('audioInterrupt'); } catch (_) {}
        try { await capturer.release(); } catch (_) {}
        if (generation !== this.generation) {
          return;
        }
        this.capturer = undefined;
        try {
          const fallback = await this.createCapturer(false);
          if (generation !== this.generation) {
            try { await fallback.release(); } catch (_) {}
            return;
          }
          this.capturer = fallback;
          this.bindCapturerEvents(fallback, generation, callbacks);
          await fallback.start();
          return;
        } catch (fallbackError) {
          if (generation === this.generation) {
            this.running = false;
          }
          throw (fallbackError instanceof Error ? fallbackError : new Error('无法启动麦克风'));
        }
      }
      if (generation === this.generation) {
        this.running = false;
      }
      throw (error instanceof Error ? error : new Error('无法启动麦克风'));
    }
  }

  async stop(token?: number): Promise<void> {
    if (token !== undefined && token !== this.generation) return;
    this.running = false;
    this.lastDecibels = VOICE_NOISE_FLOOR_DECIBELS;
    const capturer = this.capturer;
    if (!capturer) return;
    try { capturer.off('readData'); } catch (_) {}
    try { await capturer.stop(); } catch (_) {}
  }

  async release(token?: number): Promise<void> {
    if (token !== undefined && token !== this.generation) return;
    ++this.generation;
    await this.releaseInternal();
  }

  private async releaseInternal(): Promise<void> {
    this.running = false;
    this.lastDecibels = VOICE_NOISE_FLOOR_DECIBELS;
    this.usedVoiceRecognitionSource = false;
    this.callbacks = undefined;
    const capturer = this.capturer;
    this.capturer = undefined;
    if (!capturer) return;
    try { capturer.off('readData'); } catch (_) {}
    try { capturer.off('audioInterrupt'); } catch (_) {}
    try { await capturer.stop(); } catch (_) {}
    await capturer.release();
  }
}
