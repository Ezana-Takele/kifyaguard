let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedCtx) {
    sharedCtx = new AudioCtx();
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

function playTone(freq: number, startOffset: number, duration: number, type: OscillatorType, gainPeak = 0.14): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function playVerifiedChime(): void {
  try {
    playTone(587.33, 0, 0.14, 'sine', 0.15); // D5
    playTone(880.0, 0.11, 0.24, 'sine', 0.16); // A5
  } catch {
    // Ignore audio errors when autoplay blocked
  }
}

export function playRejectedAlert(): void {
  try {
    playTone(220.0, 0, 0.18, 'sawtooth', 0.12);
    playTone(164.81, 0.2, 0.3, 'sawtooth', 0.12);
  } catch {
    // Ignore audio errors
  }
}

export function playPendingTone(): void {
  try {
    playTone(440.0, 0, 0.12, 'triangle', 0.1);
  } catch {
    // Ignore audio errors
  }
}
