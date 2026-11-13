export class RecordingSilenceGate {
  private heard = false
  private lastSound: number
  constructor(private began: number) {
    this.lastSound = began
  }
  observe(rms: number, now: number): 'continue' | 'finish' | 'no_speech' {
    if (rms > 0.018) {
      this.heard = true
      this.lastSound = now
    }
    if (now - this.began >= 45000) return 'finish'
    if (this.heard && now - this.lastSound >= 1600) return 'finish'
    if (!this.heard && now - this.began >= 9000) return 'no_speech'
    return 'continue'
  }
}
