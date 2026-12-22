// NFKD handles ş ğ ü ö ç. Only the two forms of i need help.

/** Same folding as `fold()` in pipeline/src/text.py. Both are tested against test_vectors.json. */
export function fold(text: string): string {
  return text
    .replace(/[İIı]/g, 'i')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\p{M}/gu, '')
    .replace(/[^0-9a-z]+/g, ' ')
    .trim();
}
