/** Client-only control handoff: the existing bottom navigation operates the live screen. */
export type VoiceNavControls = {
  disabled: boolean
  active: boolean
  muted: boolean
  label: string
  primary: () => void
}
