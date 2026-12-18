import { useCallback, useEffect, useRef, useState } from 'react';

const preferenceKey = 'resenha:auction-sound';
const notes = {
  preview: [[0, 440, .10], [.075, 659.25, .16]],
  start: [[0, 293.66, .12], [.085, 440, .13], [.17, 587.33, .20]],
  lot: [[0, 392, .10], [.07, 523.25, .14]],
  bid: [[0, 587.33, .085], [.05, 783.99, .14]],
  tick: [[0, 392, .075, .045, 'sine']],
  finalTick: [[0, 493.88, .10, .05, 'sine']],
  paid: [[0, 392, .11], [.07, 523.25, .13], [.14, 659.25, .17]],
  random: [[0, 554.37, .09], [.075, 440, .115], [.15, 493.88, .16]],
  complete: [[0, 349.23, .17], [.11, 440, .18], [.22, 587.33, .25]],
};

// Keep the browser's unlocked context across room views and release each view's notes.
let audioContext;

function audioConstructor() {
  return globalThis.AudioContext ?? globalThis.webkitAudioContext;
}

function foreground() {
  return document.visibilityState === 'visible' && document.hasFocus();
}

function preference() {
  try {
    return localStorage.getItem(preferenceKey) === 'on';
  } catch {
    return false;
  }
}

async function unlock() {
  try {
    const Context = audioConstructor();
    if (!audioContext || audioContext.state === 'closed') audioContext = new Context();
    if (audioContext.state !== 'running') await audioContext.resume();
  } catch {
    // The browser can require another supported gesture before playing any audio.
  }
}

function play(cue, delay, voices) {
  const start = audioContext.currentTime + delay + .015;
  for (const [offset, frequency, duration, peak = .065, wave = 'triangle'] of notes[cue]) {
    const oscillator = audioContext.createOscillator();
    const envelope = audioContext.createGain();
    const time = start + offset;
    oscillator.type = wave;
    oscillator.frequency.setValueAtTime(frequency, time);
    envelope.gain.setValueAtTime(.0001, time);
    envelope.gain.exponentialRampToValueAtTime(peak, time + .01);
    envelope.gain.exponentialRampToValueAtTime(.0001, time + duration);
    oscillator.connect(envelope);
    envelope.connect(audioContext.destination);

    function release() {
      oscillator.disconnect();
      envelope.disconnect();
      voices.delete(voice);
    }

    const voice = { oscillator, release };
    voices.add(voice);
    oscillator.onended = release;
    oscillator.start(time);
    oscillator.stop(time + duration + .01);
  }
}

function silence(voices) {
  for (const { oscillator, release } of voices) {
    oscillator.onended = null;
    oscillator.stop();
    release();
  }
}

export function useAuctionSound({ room, clockOffset = 0, active = true }) {
  const available = typeof audioConstructor() === 'function';
  const [enabled, setEnabled] = useState(preference);
  const enabledRef = useRef(enabled);
  const activeRef = useRef(false);
  const voices = useRef(new Set());
  const previewRequest = useRef(0);
  const prior = useRef(null);
  const offset = useRef(clockOffset);
  const { id, status, currentId, deadlineAt } = room ?? {};

  const emit = useCallback((cue, delay = 0) => {
    if (enabledRef.current && activeRef.current && audioContext?.state === 'running' && foreground()) {
      play(cue, delay, voices.current);
    }
  }, []);

  const setPreference = useCallback((value) => {
    enabledRef.current = value;
    setEnabled(value);
    previewRequest.current += 1;
    if (!value) silence(voices.current);
  }, []);

  const toggle = useCallback(() => {
    if (!available || !activeRef.current) return;
    const next = !enabledRef.current;
    setPreference(next);
    try {
      localStorage.setItem(preferenceKey, next ? 'on' : 'off');
    } catch {
      // The setting still applies to this view when browser storage is unavailable.
    }
    if (next) {
      const request = previewRequest.current;
      void unlock().then(() => {
        if (previewRequest.current === request) emit('preview');
      });
    }
  }, [available, emit, setPreference]);

  useEffect(() => {
    activeRef.current = active && Boolean(id);
    const activeVoices = voices.current;
    return () => {
      activeRef.current = false;
      previewRequest.current += 1;
      silence(activeVoices);
    };
  }, [active, id]);

  useEffect(() => {
    if (!available || !active) return;
    const activeVoices = voices.current;
    const gestures = ['pointerdown', 'touchend', 'keydown', 'click'];
    function onGesture(event) {
      if (event.isTrusted && enabledRef.current && activeRef.current && foreground()) void unlock();
    }
    function onStorage(event) {
      if (event.key === preferenceKey) setPreference(event.newValue === 'on');
    }
    function whenHidden() {
      if (!foreground()) silence(activeVoices);
    }
    for (const event of gestures) document.addEventListener(event, onGesture, true);
    document.addEventListener('visibilitychange', whenHidden);
    window.addEventListener('blur', whenHidden);
    window.addEventListener('storage', onStorage);
    return () => {
      for (const event of gestures) document.removeEventListener(event, onGesture, true);
      document.removeEventListener('visibilitychange', whenHidden);
      window.removeEventListener('blur', whenHidden);
      window.removeEventListener('storage', onStorage);
    };
  }, [active, available, setPreference]);

  useEffect(() => {
    const previous = prior.current;
    prior.current = active ? room : null;
    if (!active || !room || !previous || previous.id !== room.id) return;

    let delay = 0;
    if (room.history.length > previous.history.length) {
      const latest = room.history.at(-1);
      if (latest.assignment === 'random' || latest.amount > 0) {
        emit(latest.assignment === 'random' ? 'random' : 'paid');
        delay = .36;
      }
    }
    if (status === 'complete' && previous.status === 'live') {
      emit('complete', delay);
    } else if (status === 'live' && previous.status === 'setup') {
      emit('start', delay);
    } else if (status === 'live' && currentId && currentId !== previous.currentId) {
      emit('lot', delay);
    } else if (status === 'live' && previous.status === 'live' && room.bid?.amount > (previous.bid?.amount ?? 0)) {
      emit('bid');
    }
  }, [active, currentId, emit, room, status]);

  useEffect(() => {
    offset.current = clockOffset;
  }, [clockOffset]);

  useEffect(() => {
    if (!active || status !== 'live' || !Number.isFinite(deadlineAt)) return;
    const secondsLeft = () => Math.ceil((deadlineAt - Date.now() - offset.current) / 1000);
    let previous = secondsLeft();
    const timer = setInterval(() => {
      const seconds = secondsLeft();
      if (seconds >= previous) return;
      previous = seconds;
      if (seconds >= 1 && seconds <= 3) emit(seconds === 1 ? 'finalTick' : 'tick');
    }, 80);
    return () => clearInterval(timer);
  }, [active, currentId, deadlineAt, emit, id, status]);

  return { enabled, available, toggle };
}
