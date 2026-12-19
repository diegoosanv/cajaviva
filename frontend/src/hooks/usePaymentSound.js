import { useCallback, useEffect, useState } from 'react';

const SOUND_PREF_KEY = 'cajaviva_sonido_activo';
const LEGACY_VOICE_PREF_KEY = 'cajaviva_voz_activa';

let sharedAudioContext = null;

function getAudioContextClass() {
  if (typeof window === 'undefined') return null;
  return window.AudioContext || window.webkitAudioContext || null;
}

function getOrCreateAudioContext() {
  const AudioCtx = getAudioContextClass();
  if (!AudioCtx) return null;
  if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
    sharedAudioContext = new AudioCtx();
  }
  return sharedAudioContext;
}

/**
 * Desbloquea AudioContext en iOS Safari / Android Chrome durante la primera
 * interaccion del cajero para que el timbre suene de forma fiable cuando llegue
 * la confirmacion SSE del webhook segundos despues.
 */
function unlockAudioContext() {
  const ctx = getOrCreateAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const silentBuffer = ctx.createBuffer(1, 1, 22050);
    const source = ctx.createBufferSource();
    source.buffer = silentBuffer;
    source.connect(ctx.destination);
    source.start(0);
  } catch {
    // Algunos navegadores restringen audio hasta un gesto explicito
  }
}

/**
 * Sintetiza una nota de campana cristalina (firma sonora CajaViva):
 * - Fundamental sinusoidal limpia (cuerpo calido)
 * - Capa triangular suave (calidez organica tipo marimba/kalimba)
 * - 2do armonico breve (destello brillante que corta bien en bocinas moviles)
 */
function scheduleCrystalTone(
  ctx,
  destination,
  { freq, startAt, duration, peakGain, warmth = 0.14, shimmer = 0.13 }
) {
  const attack = 0.009;
  const endAt = startAt + duration;

  const oscMain = ctx.createOscillator();
  const gainMain = ctx.createGain();
  oscMain.type = 'sine';
  oscMain.frequency.setValueAtTime(freq, startAt);

  gainMain.gain.setValueAtTime(0.0001, startAt);
  gainMain.gain.linearRampToValueAtTime(peakGain, startAt + attack);
  gainMain.gain.exponentialRampToValueAtTime(0.0001, endAt);

  oscMain.connect(gainMain);
  gainMain.connect(destination);
  oscMain.start(startAt);
  oscMain.stop(endAt + 0.03);
  oscMain.onended = () => {
    try {
      oscMain.disconnect();
      gainMain.disconnect();
    } catch {
      // Ya desconectado
    }
  };

  if (warmth > 0) {
    const oscWarm = ctx.createOscillator();
    const gainWarm = ctx.createGain();
    oscWarm.type = 'triangle';
    oscWarm.frequency.setValueAtTime(freq, startAt);

    const warmEnd = startAt + Math.min(duration * 0.55, 0.24);
    gainWarm.gain.setValueAtTime(0.0001, startAt);
    gainWarm.gain.linearRampToValueAtTime(peakGain * warmth, startAt + attack);
    gainWarm.gain.exponentialRampToValueAtTime(0.0001, warmEnd);

    oscWarm.connect(gainWarm);
    gainWarm.connect(destination);
    oscWarm.start(startAt);
    oscWarm.stop(warmEnd + 0.03);
    oscWarm.onended = () => {
      try {
        oscWarm.disconnect();
        gainWarm.disconnect();
      } catch {
        // Ya desconectado
      }
    };
  }

  if (shimmer > 0) {
    const oscShimmer = ctx.createOscillator();
    const gainShimmer = ctx.createGain();
    oscShimmer.type = 'sine';
    oscShimmer.frequency.setValueAtTime(freq * 2, startAt);

    const shimmerEnd = startAt + Math.min(duration * 0.42, 0.22);
    gainShimmer.gain.setValueAtTime(0.0001, startAt);
    gainShimmer.gain.linearRampToValueAtTime(peakGain * shimmer, startAt + 0.006);
    gainShimmer.gain.exponentialRampToValueAtTime(0.0001, shimmerEnd);

    oscShimmer.connect(gainShimmer);
    gainShimmer.connect(destination);
    oscShimmer.start(startAt);
    oscShimmer.stop(shimmerEnd + 0.03);
    oscShimmer.onended = () => {
      try {
        oscShimmer.disconnect();
        gainShimmer.disconnect();
      } catch {
        // Ya desconectado
      }
    };
  }
}

/**
 * Reproduce la firma sonora de CajaViva:
 * - 'full': motivo ascendente de 3 tiempos en Mi Mayor (E5 -> B5 -> acorde luminoso G#5 + E6),
 *   optimizado para el rango medio-brillante de bocinas de celular y tablet (659 Hz - 2637 Hz).
 * - 'partial': doble campana ascendente (E5 -> B5) al acreditarse una parte en Split-Bill.
 */
async function triggerSignatureChime(variant = 'full') {
  const ctx = getOrCreateAudioContext();
  if (!ctx) return;

  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.68, ctx.currentTime);

    const warmthFilter = ctx.createBiquadFilter();
    warmthFilter.type = 'lowpass';
    warmthFilter.frequency.setValueAtTime(4200, ctx.currentTime);
    warmthFilter.Q.setValueAtTime(0.6, ctx.currentTime);

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.setValueAtTime(-10, ctx.currentTime);
    limiter.knee.setValueAtTime(12, ctx.currentTime);
    limiter.ratio.setValueAtTime(6, ctx.currentTime);
    limiter.attack.setValueAtTime(0.003, ctx.currentTime);
    limiter.release.setValueAtTime(0.15, ctx.currentTime);

    warmthFilter.connect(limiter);
    limiter.connect(masterGain);
    masterGain.connect(ctx.destination);

    const t0 = ctx.currentTime + 0.015;

    if (variant === 'partial') {
      scheduleCrystalTone(ctx, warmthFilter, {
        freq: 659.25, // E5
        startAt: t0,
        duration: 0.24,
        peakGain: 0.34,
        warmth: 0.16,
        shimmer: 0.12
      });
      scheduleCrystalTone(ctx, warmthFilter, {
        freq: 987.77, // B5
        startAt: t0 + 0.095,
        duration: 0.44,
        peakGain: 0.4,
        warmth: 0.12,
        shimmer: 0.14
      });
    } else {
      scheduleCrystalTone(ctx, warmthFilter, {
        freq: 659.25, // E5
        startAt: t0,
        duration: 0.24,
        peakGain: 0.34,
        warmth: 0.16,
        shimmer: 0.12
      });
      scheduleCrystalTone(ctx, warmthFilter, {
        freq: 987.77, // B5
        startAt: t0 + 0.095,
        duration: 0.3,
        peakGain: 0.38,
        warmth: 0.14,
        shimmer: 0.14
      });
      scheduleCrystalTone(ctx, warmthFilter, {
        freq: 1318.51, // E6 (campana protagonista)
        startAt: t0 + 0.19,
        duration: 0.78,
        peakGain: 0.42,
        warmth: 0.1,
        shimmer: 0.15
      });
      scheduleCrystalTone(ctx, warmthFilter, {
        freq: 830.61, // G#5 (tercera mayor: sensacion luminosa de confirmacion)
        startAt: t0 + 0.19,
        duration: 0.68,
        peakGain: 0.22,
        warmth: 0.14,
        shimmer: 0.06
      });
      scheduleCrystalTone(ctx, warmthFilter, {
        freq: 659.25, // E5 (base armonica suave)
        startAt: t0 + 0.2,
        duration: 0.62,
        peakGain: 0.14,
        warmth: 0.1,
        shimmer: 0
      });
    }

    setTimeout(() => {
      try {
        warmthFilter.disconnect();
        limiter.disconnect();
        masterGain.disconnect();
      } catch {
        // Ya desconectados
      }
    }, 1250);

    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(variant === 'partial' ? [28, 40] : [35, 45, 75]);
      } catch {
        // Ignorar si el navegador restringe vibracion
      }
    }
  } catch {
    // Algunos navegadores bloquean audio si aun no hubo interaccion previa
  }
}

export function usePaymentSound() {
  const supported = Boolean(getAudioContextClass());

  const [enabled, setEnabled] = useState(() => {
    try {
      const saved =
        localStorage.getItem(SOUND_PREF_KEY) ?? localStorage.getItem(LEGACY_VOICE_PREF_KEY);
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    if (!supported) return undefined;
    const handleFirstGesture = () => {
      unlockAudioContext();
    };
    window.addEventListener('pointerdown', handleFirstGesture, { once: true, passive: true });
    window.addEventListener('keydown', handleFirstGesture, { once: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', handleFirstGesture);
      window.removeEventListener('keydown', handleFirstGesture);
    };
  }, [supported]);

  const toggleSound = useCallback(() => {
    unlockAudioContext();
    setEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SOUND_PREF_KEY, next ? '1' : '0');
      } catch {
        // Sin almacenamiento disponible
      }
      return next;
    });
  }, []);

  const playPaymentSound = useCallback(
    (variant = 'full', force = false) => {
      if (!supported || (!enabled && !force)) return;
      triggerSignatureChime(variant);
    },
    [enabled, supported]
  );

  const playTestSound = useCallback(
    (variant = 'full') => {
      if (!supported) return;
      unlockAudioContext();
      triggerSignatureChime(variant);
    },
    [supported]
  );

  return {
    supported,
    enabled,
    toggleSound,
    playPaymentSound,
    playTestSound
  };
}
