import { useCallback, useEffect, useRef, useState } from "react";

/**
 * The ultrasonic link, both ends of it.
 *
 * The teacher's laptop plays the 6-digit session code as a sequence of tones
 * just above what people can hear (18-20 kHz). Each digit gets its own
 * frequency, which is frequency-shift keying. A louder sync tone marks the
 * start of each repeat so the listener knows where the code begins.
 *
 * The student's phone runs an FFT on the microphone, watches for those exact
 * frequencies, and reassembles the digits. Because ultrasound does not carry
 * through walls, hearing the code is itself the proof of being in the room.
 */

const CHARSET = "0123456789";
const BASE_FREQ = 18100; // digit 0; each following digit sits STEP Hz higher
const STEP = 30;
const SYNC_FREQ = 19500; // "a code starts here"
const SYMBOL_MS = 250; // how long one tone is held
const GAP_MS = 350; // silence between repeats
export const CODE_LENGTH = 6;

const frequencyFor = (digit) => {
  const index = CHARSET.indexOf(digit);
  return index >= 0 ? BASE_FREQ + index * STEP : BASE_FREQ;
};

function createAudioContext() {
  const Ctor = window.AudioContext || window.webkitAudioContext;
  return Ctor ? new Ctor() : null;
}

// ---------------------------------------------------------------- broadcast

const LEVEL = 0.95;
/** Web Audio gain ramps misbehave at exactly zero, so "silent" is near-zero. */
const SILENCE = 0.0001;
const SCHEDULE_AHEAD_SECONDS = 6;

/**
 * Plays `code` on a loop for as long as this hook is mounted and enabled.
 *
 * Tones are queued against the audio clock several seconds ahead rather than
 * played with setTimeout, so they stay sample-accurate even if the browser's
 * main thread is busy.
 */
export function useUltrasonicBroadcast(code, enabled = true) {
  useEffect(() => {
    if (!enabled || !code) return undefined;

    const context = createAudioContext();
    if (!context) return undefined;
    if (context.state === "suspended") context.resume().catch(() => {});

    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = SYNC_FREQ;
    gain.gain.value = SILENCE;
    oscillator.connect(gain).connect(context.destination);
    oscillator.start();

    /** Queues one sync tone plus one tone per digit, and reports when it ends. */
    const scheduleCycle = (startAt) => {
      oscillator.frequency.setValueAtTime(SYNC_FREQ, startAt);
      gain.gain.setValueAtTime(LEVEL, startAt);

      let at = startAt + SYMBOL_MS / 1000;
      for (const digit of code) {
        oscillator.frequency.setValueAtTime(frequencyFor(digit), at);
        at += SYMBOL_MS / 1000;
      }

      gain.gain.setValueAtTime(SILENCE, at);
      return at + GAP_MS / 1000;
    };

    let nextStart = context.currentTime + 0.05;
    const topUp = () => {
      const horizon = context.currentTime + SCHEDULE_AHEAD_SECONDS;
      while (nextStart < horizon) nextStart = scheduleCycle(nextStart);
    };

    topUp();
    const timer = setInterval(topUp, 2000);

    return () => {
      clearInterval(timer);
      const now = context.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(gain.gain.value, now);
      gain.gain.linearRampToValueAtTime(SILENCE, now + 0.05);
      try {
        oscillator.stop(now + 0.06);
      } catch {
        /* already stopped */
      }
      context.close().catch(() => {});
    };
  }, [code, enabled]);
}

// ------------------------------------------------------------------- listen

const FFT_SIZE = 8192;
const POLL_MS = 25; // how often we look at the spectrum
const UI_FLUSH_MS = 60; // how often that reaches React
const TOLERANCE_HZ = 12; // how far off a tone can be and still count
const POWER_THRESHOLD_DB = -85; // quieter than this is not a tone
const MIN_PROMINENCE_DB = 6; // and it must stand out from the noise floor
const STABLE_POLLS = 3; // consecutive reads before we trust a tone
const BUFFER_MAX = 12;

const BAR_COUNT = 28;
const IDLE_BARS = Object.freeze(Array.from({ length: BAR_COUNT }, () => ({ height: 4, hot: false })));
const IDLE_VIEW = Object.freeze({ listening: false, phase: "idle", digits: [], bars: IDLE_BARS });

/**
 * Loudest frequency in a range.
 *
 * The FFT splits the spectrum into bins roughly 6 Hz wide, and digits sit 30 Hz
 * apart, so the centre of the loudest bin is already well within the tolerance
 * below. There is no need to interpolate between bins.
 */
function peakBetween(spectrum, binWidth, minHz, maxHz) {
  const low = Math.max(0, Math.floor(minHz / binWidth));
  const high = Math.min(spectrum.length - 1, Math.ceil(maxHz / binWidth));

  let bestBin = low;
  for (let i = low; i <= high; i += 1) {
    if (spectrum[i] > spectrum[bestBin]) bestBin = i;
  }

  return { freq: bestBin * binWidth, power: spectrum[bestBin] };
}

function averagePower(spectrum, binWidth, minHz, maxHz) {
  const low = Math.max(0, Math.floor(minHz / binWidth));
  const high = Math.min(spectrum.length - 1, Math.ceil(maxHz / binWidth));

  let sum = 0;
  let count = 0;
  for (let i = low; i <= high; i += 1) {
    if (Number.isFinite(spectrum[i])) {
      sum += spectrum[i];
      count += 1;
    }
  }
  return count ? sum / count : -120;
}

/** Turns a measured frequency back into a sync marker, a digit, or nothing. */
function classify(freq) {
  if (Math.abs(freq - SYNC_FREQ) < 20) return { type: "sync", char: null, index: -1 };

  const index = Math.round((freq - BASE_FREQ) / STEP);
  const isDigit =
    index >= 0 && index < CHARSET.length && Math.abs(freq - (BASE_FREQ + index * STEP)) < TOLERANCE_HZ;

  return isDigit ? { type: "data", char: CHARSET[index], index } : { type: "noise", char: null, index: -1 };
}

/** The 17.5-20.5 kHz slice of the spectrum, as bar heights for the UI. */
function computeBars(spectrum, binWidth) {
  const startBin = Math.floor(17500 / binWidth);
  const binsPerBar = Math.max(1, Math.floor((Math.ceil(20500 / binWidth) - startBin) / BAR_COUNT));

  return Array.from({ length: BAR_COUNT }, (_, i) => {
    let peak = -100;
    for (let b = 0; b < binsPerBar; b += 1) {
      const bin = startBin + i * binsPerBar + b;
      if (bin < spectrum.length && spectrum[bin] > peak) peak = spectrum[bin];
    }
    return { height: Math.max(4, Math.min(60, (peak + 100) * 0.85)), hot: peak > POWER_THRESHOLD_DB };
  });
}

const lastSyncIndex = (buffer) => buffer.findLastIndex((symbol) => symbol.type === "sync");
const digitsAfter = (buffer, from) =>
  buffer.slice(from + 1).filter((symbol) => symbol.type === "data").map((symbol) => symbol.char);

/**
 * Listens for the teacher's broadcast and calls `onCode` once with the decoded
 * digits. `start()` resolves to `{ started, error }` instead of throwing, so a
 * denied microphone can be shown as a toast rather than crashing the page.
 */
export function useUltrasonicListener({ onCode }) {
  const [view, setView] = useState(IDLE_VIEW);
  const runtimeRef = useRef(null);

  // The detector runs 40x a second; writing that straight to state would
  // re-render the page constantly, so it writes here and React reads it
  // on a slower timer.
  const snapshotRef = useRef({ phase: "idle", digits: [], bars: IDLE_BARS });

  const onCodeRef = useRef(onCode);
  useEffect(() => {
    onCodeRef.current = onCode;
  }, [onCode]);

  const teardown = useCallback(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    runtimeRef.current = null;

    clearInterval(runtime.detectTimer);
    clearInterval(runtime.flushTimer);
    runtime.stream?.getTracks().forEach((track) => track.stop());
    runtime.context?.close().catch(() => {});
  }, []);

  const stop = useCallback(() => {
    teardown();
    snapshotRef.current = { phase: "idle", digits: [], bars: IDLE_BARS };
    setView(IDLE_VIEW);
  }, [teardown]);

  useEffect(() => teardown, [teardown]);

  const start = useCallback(async () => {
    stop();

    if (!window.isSecureContext) return { started: false, error: "Microphone requires HTTPS" };
    if (!navigator.mediaDevices?.getUserMedia) return { started: false, error: "Microphone API not available" };

    const context = createAudioContext();
    if (!context) return { started: false, error: "Web Audio API not available" };

    let stream;
    try {
      if (context.state === "suspended") await context.resume();
      // All three would "clean up" the signal by removing exactly what we want.
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
    } catch {
      context.close().catch(() => {});
      return { started: false, error: "Microphone access denied" };
    }

    const analyser = context.createAnalyser();
    analyser.fftSize = FFT_SIZE;
    analyser.smoothingTimeConstant = 0.03;
    context.createMediaStreamSource(stream).connect(analyser);

    const spectrum = new Float32Array(analyser.frequencyBinCount);
    const binWidth = context.sampleRate / FFT_SIZE;

    let buffer = []; // symbols confirmed so far, oldest first
    let pending = null; // tone currently being held
    let stable = 0; // how many polls have agreed on it
    let done = false;

    /** A tone counts only after it holds steady, which filters out stray noise. */
    const commitPending = () => {
      if (stable >= STABLE_POLLS && pending && pending.type !== "noise") {
        buffer.push(pending);
        if (buffer.length > BUFFER_MAX) buffer.shift();
      }
      pending = null;
      stable = 0;
    };

    const detectTimer = setInterval(() => {
      if (done) return;
      analyser.getFloatFrequencyData(spectrum);

      const digitPeak = peakBetween(spectrum, binWidth, 18000, 20000);
      const syncPeak = peakBetween(spectrum, binWidth, 19400, 19600);
      const peak = syncPeak.power > digitPeak.power ? syncPeak : digitPeak;

      const noise = averagePower(spectrum, binWidth, 17000, 21000);
      const strong = peak.power > POWER_THRESHOLD_DB && peak.power - noise >= MIN_PROMINENCE_DB;
      const heard = strong ? classify(peak.freq) : { type: "noise", char: null, index: -1 };

      if (heard.type === "noise") {
        commitPending();
      } else if (pending && heard.type === pending.type && heard.index === pending.index) {
        stable += 1;
      } else {
        commitPending();
        pending = heard;
        stable = 1;
      }

      // A full code is a sync marker with six digits behind it.
      const syncAt = lastSyncIndex(buffer);
      const digits = syncAt < 0 ? [] : digitsAfter(buffer, syncAt);
      if (stable >= STABLE_POLLS && heard.type === "data" && syncAt >= 0) digits.push(heard.char);

      const complete = digits.length >= CODE_LENGTH;
      snapshotRef.current = {
        bars: computeBars(spectrum, binWidth),
        digits: digits.slice(0, CODE_LENGTH),
        phase: complete ? "complete" : digits.length ? "decoding" : syncAt >= 0 ? "scanning" : "idle",
      };

      if (complete) {
        done = true;
        onCodeRef.current?.(digits.slice(0, CODE_LENGTH).join(""));
      }
    }, POLL_MS);

    const flushTimer = setInterval(() => setView((current) => ({ ...current, ...snapshotRef.current })), UI_FLUSH_MS);

    runtimeRef.current = { context, stream, detectTimer, flushTimer };
    setView({ ...IDLE_VIEW, listening: true });
    return { started: true, error: null };
  }, [stop]);

  return { ...view, start, stop };
}
