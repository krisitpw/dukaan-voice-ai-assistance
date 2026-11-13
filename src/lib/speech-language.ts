/** Deepgram uses language codes rather than Indian locales for Hindi. */
export function deepgramLanguage(language: string): string {
  if (language === 'hinglish') return 'multi'
  return language.toLowerCase() === 'hi-in' ? 'hi' : language
}
export function voiceLanguages(preference: string) {
  return {
    recognition: preference === 'en' ? 'en-IN' : preference === 'hi' ? 'hi-IN' : 'hinglish',
    playback: preference === 'en' ? 'en-IN' : 'hi-IN',
  }
}
