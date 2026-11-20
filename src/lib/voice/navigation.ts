export const voiceScreens = [
  'home',
  'bills',
  'voice',
  'stock',
  'customers',
  'expenses',
  'reports',
  'settings',
  'bill-detail',
  'invoice',
] as const
export type VoiceScreen = (typeof voiceScreens)[number]
export type VoiceNavigation = { screen: VoiceScreen; id?: string; requestId: string }
