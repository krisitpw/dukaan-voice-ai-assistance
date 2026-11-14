import { RecordingSilenceGate } from '@/lib/voice-recording'
export async function browserRecorder(
  onAudio: (audio: Blob) => void,
  onLevel: (rms: number) => void,
  onError: (message: string) => void,
) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  })
  let recorder: MediaRecorder,
    context: AudioContext | undefined,
    frame = 0,
    finished = false,
    cancelled = false,
    timer: ReturnType<typeof setTimeout>
  try {
    const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg'].find((value) =>
      MediaRecorder.isTypeSupported(value),
    )
    recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream)
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop())
    throw error
  }
  const chunks: Blob[] = [],
    began = performance.now(),
    gate = new RecordingSilenceGate(began)
  const cleanup = () => {
    clearTimeout(timer)
    cancelAnimationFrame(frame)
    stream.getTracks().forEach((track) => track.stop())
    void context?.close()
  }
  const stop = (cancel = false) => {
    if (finished) return
    finished = true
    cancelled = cancel
    cancelAnimationFrame(frame)
    clearTimeout(timer)
    if (recorder.state !== 'inactive') recorder.stop()
    else cleanup()
  }
  recorder.ondataavailable = (event) => {
    if (event.data.size) chunks.push(event.data)
  }
  recorder.onstop = () => {
    cleanup()
    if (!cancelled) onAudio(new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }))
  }
  recorder.onerror = () => {
    stop(true)
    onError('Recording failed. Check microphone permission and retry.')
  }
  try {
    recorder.start(250)
  } catch (error) {
    cleanup()
    throw error
  }
  timer = setTimeout(() => stop(), 29000)
  try {
    context = new AudioContext()
    await context.resume()
    const analyser = context.createAnalyser()
    analyser.fftSize = 1024
    context.createMediaStreamSource(stream).connect(analyser)
    const buffer = new Float32Array(analyser.fftSize)
    const tick = () => {
      if (finished) return
      analyser.getFloatTimeDomainData(buffer)
      const rms = Math.sqrt(buffer.reduce((sum, value) => sum + value * value, 0) / buffer.length)
      onLevel(rms)
      const decision = gate.observe(rms, performance.now())
      if (decision === 'finish') return stop()
      if (decision === 'no_speech') {
        stop(true)
        onError('No speech detected. Tap the microphone to try again.')
        return
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
  } catch {
    /* Manual stop and independent maximum timer remain available. */
  }
  return { stop: () => stop(), cancel: () => stop(true) }
}
