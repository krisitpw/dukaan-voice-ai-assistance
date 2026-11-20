/** Small explicit grocery aliases help Hindi transcripts match an English catalog. */
const aliases: Record<string, string> = {
  chini: 'sugar',
  cheeni: 'sugar',
  चीनी: 'sugar',
  shakkar: 'sugar',
  शक्कर: 'sugar',
  chawal: 'rice',
  चावल: 'rice',
  atta: 'flour',
  aata: 'flour',
  आटा: 'flour',
  doodh: 'milk',
  dudh: 'milk',
  दूध: 'milk',
  tel: 'oil',
  तेल: 'oil',
  namak: 'salt',
  नमक: 'salt',
  daal: 'dal',
  दाल: 'dal',
}
export function productKey(value: string) {
  return value
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .map((word) => aliases[word] || word)
    .join(' ')
}
