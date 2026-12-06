// Read from the decoder's bounded pre-volume PCM history. Each audio graph
// owns its cursor; ordinary media playback never copies samples for capture.
export function captureReader(getSound) {
  let history, position = 0;
  return (rate, frames) => {
    const sound = getSound();
    const chunks = sound?.history;
    if (!chunks?.length) { history = undefined; return null; }
    const {channels, sampleRate} = sound.decoder;
    if (history !== chunks || position < chunks[0].start || position > sound.position) {
      history = chunks;
      position = Math.max(chunks[0].start, Math.min(sound.position,
        Math.floor((sound.playedTime ?? chunks[0].start / sampleRate) * sampleRate)));
    }
    if (position >= sound.position) return null;
    const output = new Float32Array(Math.min(channels, 2) * frames);
    let index = 0;
    for (let i = 0; i < frames && position < sound.position; i++, position += sampleRate / rate) {
      while (index + 1 < chunks.length && chunks[index + 1].start <= position) index++;
      const chunk = chunks[index], offset = (Math.floor(position) - chunk.start) * channels;
      for (let channel = 0; channel < Math.min(2, channels); channel++)
        output[channel * frames + i] = chunk.samples[offset + channel] ?? 0;
    }
    return output;
  };
}
