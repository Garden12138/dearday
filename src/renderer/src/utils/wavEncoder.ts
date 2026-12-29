/**
 * Pure-frontend Web Audio resampler & 16kHz mono 16-bit PCM WAV encoder.
 * Ensures recordings work seamlessly across Aliyun Bailian Qwen-Omni,
 * Google Gemini, and OpenAI Audio / Whisper endpoints.
 */
function encodePcm16MonoWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const numChannels = 1;
  const bitsPerSample = 16;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const dataSize = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // AudioFormat = PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Uint8Array(buffer);
}

export async function encodeBlobToWav16k(
  blob: Blob,
  targetSampleRate = 16000
): Promise<{ bytes: Uint8Array; mimeType: string }> {
  const arrayBuffer = await blob.arrayBuffer();
  const AudioCtx = window.AudioContext;
  if (!AudioCtx) {
    return {
      bytes: new Uint8Array(arrayBuffer),
      mimeType: blob.type || "audio/webm",
    };
  }

  const decodeCtx = new AudioCtx();
  try {
    const decoded = await decodeCtx.decodeAudioData(arrayBuffer.slice(0));
    const frameCount = Math.max(
      1,
      Math.ceil(decoded.duration * targetSampleRate)
    );
    const offline = new OfflineAudioContext(1, frameCount, targetSampleRate);

    // Mix down multi-channel audio cleanly into mono before resampling
    const monoBuffer = offline.createBuffer(
      1,
      decoded.length,
      decoded.sampleRate
    );
    const monoData = monoBuffer.getChannelData(0);
    const channelCount = decoded.numberOfChannels;
    if (channelCount === 1) {
      monoData.set(decoded.getChannelData(0));
    } else {
      for (let ch = 0; ch < channelCount; ch++) {
        const chData = decoded.getChannelData(ch);
        for (let i = 0; i < decoded.length; i++) {
          monoData[i] += chData[i] / channelCount;
        }
      }
    }

    const source = offline.createBufferSource();
    source.buffer = monoBuffer;
    source.connect(offline.destination);
    source.start(0);

    const rendered = await offline.startRendering();
    const pcm = rendered.getChannelData(0);
    return {
      bytes: encodePcm16MonoWav(pcm, targetSampleRate),
      mimeType: "audio/wav",
    };
  } finally {
    await decodeCtx.close().catch(() => {});
  }
}
