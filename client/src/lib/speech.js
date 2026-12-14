// Voice for the assistant through the browser's own Web Speech API: no library and no server of ours.
// Speech recognition is done by the browser's speech service (Chrome sends the audio to Google), which the
// chat says while listening. Reading aloud uses the device's own voices; many devices have no Bangla voice.

const Recognition = typeof window === 'undefined' ? null : window.SpeechRecognition || window.webkitSpeechRecognition || null;

export const canListen = Boolean(Recognition);
export const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;

// Chat language (auto, en, bn, banglish) and the app language → a BCP 47 tag. Banglish is spoken Bangla.
export function speechLang(chatLanguage, appLanguage) {
  const bangla = chatLanguage === 'bn' || chatLanguage === 'banglish' || (chatLanguage === 'auto' && appLanguage === 'bn');
  return bangla ? 'bn-BD' : 'en-US';
}

// Starts one recognition; calls onText with the final transcript. Returns a function that stops it.
export function listen({ lang, onText, onEnd, onError }) {
  const recognition = new Recognition();
  recognition.lang = lang;
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;
  recognition.onresult = (event) => {
    const text = Array.from(event.results).map(result => result[0].transcript).join(' ').trim();
    if (text) onText(text);
  };
  recognition.onerror = event => onError?.(event.error);
  recognition.onend = () => onEnd?.();
  recognition.start();
  return () => recognition.abort();
}

function voiceFor(lang) {
  const prefix = lang.slice(0, 2).toLowerCase();
  return window.speechSynthesis.getVoices().find(voice => voice.lang.replace('_', '-').toLowerCase().startsWith(prefix)) ?? null;
}

// Reads text aloud. Returns false when the device has no voice for the language, so the caller can say so
// instead of reading Bangla with an English voice.
export function speak(text, lang) {
  if (!canSpeak) return false;
  const voice = voiceFor(lang);
  if (!voice) return false;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.voice = voice;
  utterance.lang = voice.lang;
  window.speechSynthesis.speak(utterance);
  return true;
}

export function stopSpeaking() {
  if (canSpeak) window.speechSynthesis.cancel();
}
