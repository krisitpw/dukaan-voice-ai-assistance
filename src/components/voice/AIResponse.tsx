import { Icon } from '../shop/ShopIcon'

const waiting = {
  hi: 'आपका जवाब यहाँ दिखाई देगा।',
  hinglish: 'Aapka jawab yahan dikhega.',
  en: 'The assistant response will appear here.',
} as const

export default function AIResponse({
  response,
  language,
  simple = false,
}: {
  response?: string
  language: keyof typeof waiting
  simple?: boolean
}) {
  return (
    <section className="voice-ai-response" aria-live="polite">
      <div className="voice-ai-response-heading">
        <Icon name="spark" size={17} />
        <span>{simple ? 'दुकान साथी का जवाब' : 'AI Response'}</span>
      </div>
      <p>{response || waiting[language]}</p>
    </section>
  )
}
