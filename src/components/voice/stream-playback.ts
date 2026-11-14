// Progressive MP3 playback with a buffered fallback on browsers without MPEG MSE.
export async function playSpeechStream(
  response: Response,
  signal: AbortSignal,
  onPlaying: () => void,
  onEnded: () => void = () => {},
) {
  const audio = new Audio(),
    urls: string[] = []
  const cleanup = () => {
    audio.pause()
    audio.removeAttribute('src')
    audio.load()
    urls.forEach((url) => URL.revokeObjectURL(url))
  }
  signal.addEventListener('abort', cleanup, { once: true })
  audio.onplaying = onPlaying
  audio.onended = () => {
    onEnded()
    signal.removeEventListener('abort', cleanup)
    cleanup()
  }
  const type = response.headers.get('Content-Type') || 'audio/mpeg'
  if (
    type.includes('mpeg') &&
    typeof MediaSource !== 'undefined' &&
    MediaSource.isTypeSupported('audio/mpeg') &&
    response.body
  ) {
    const media = new MediaSource(),
      url = URL.createObjectURL(media)
    urls.push(url)
    audio.src = url
    await new Promise<void>((resolve, reject) => {
      media.addEventListener('sourceopen', () => resolve(), { once: true })
      signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), {
        once: true,
      })
    })
    const buffer = media.addSourceBuffer('audio/mpeg'),
      reader = response.body.getReader()
    try {
      let started = false
      while (true) {
        if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
        const { done, value } = await reader.read()
        if (done) break
        await new Promise<void>((resolve, reject) => {
          buffer.addEventListener('updateend', () => resolve(), { once: true })
          buffer.addEventListener('error', () => reject(new Error('Audio decoding failed')), {
            once: true,
          })
          buffer.appendBuffer(value as unknown as BufferSource)
        })
        if (!started) {
          started = true
          await audio.play()
        }
      }
      if (media.readyState === 'open') media.endOfStream()
    } catch (error) {
      await reader.cancel().catch(() => {})
      cleanup()
      throw error
    }
  } else {
    const blob = await response.blob()
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
    const url = URL.createObjectURL(blob)
    urls.push(url)
    audio.src = url
    try {
      await audio.play()
    } catch (error) {
      cleanup()
      throw error
    }
  }
  return cleanup
}
