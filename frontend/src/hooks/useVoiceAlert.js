import { useCallback, useEffect, useState } from 'react';
import { describeCentsInSpanish } from '../utils/money';

const VOICE_PREF_KEY = 'cajaviva_voz_activa';

export function useVoiceAlert() {
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  const [enabled, setEnabled] = useState(() => {
    try {
      const saved = localStorage.getItem(VOICE_PREF_KEY);
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    if (!supported) return;
    // Precargar lista de voces del navegador en Android / escritorio
    window.speechSynthesis.getVoices();
  }, [supported]);

  const toggleVoice = useCallback(() => {
    setEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(VOICE_PREF_KEY, next ? '1' : '0');
      } catch {
        // Sin almacenamiento disponible
      }
      return next;
    });
  }, []);

  const speakText = useCallback(
    (text, force = false) => {
      if (!supported || (!enabled && !force) || !text) return;
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = 'es-MX';
        utterance.rate = 1.02;
        utterance.pitch = 1.0;

        const voices = window.speechSynthesis.getVoices() || [];
        const mxVoice =
          voices.find((v) => v.lang && v.lang.toLowerCase() === 'es-mx') ||
          voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('es'));
        if (mxVoice) {
          utterance.voice = mxVoice;
        }

        window.speechSynthesis.speak(utterance);
      } catch {
        // Algunos navegadores bloquean sintesis si aun no hubo interaccion previa
      }
    },
    [enabled, supported]
  );

  const announcePayment = useCallback(
    (amountCents, force = false) => {
      const phrase = describeCentsInSpanish(amountCents);
      speakText(phrase, force);
    },
    [speakText]
  );

  return {
    supported,
    enabled,
    toggleVoice,
    speakText,
    announcePayment
  };
}
