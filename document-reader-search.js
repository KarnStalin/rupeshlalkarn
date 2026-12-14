/* In-memory text matching for the private reader. Nothing is sent to a search service. */
export const normalizeText = value => String(value).normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
export function buildTextIndex(items) {
  let text = ''; const segments = [];
  items.forEach((item, itemIndex) => {
    if (typeof item.str !== 'string') return;
    const display = item.str.normalize('NFKC').replace(/\s+/gu, ' ').trim();
    const value = normalizeText(display); if (!value) return;
    if (text) text += ' ';
    const start = text.length; text += value;
    segments.push({ start, end: text.length, itemIndex, display });
  });
  return { text, segments };
}
export function findOccurrences(text, query, limit = 2000) {
  const needle = normalizeText(query); if (!needle) return [];
  const matches = []; let from = 0;
  while (matches.length < limit) {
    const start = text.indexOf(needle, from); if (start < 0) break;
    matches.push({ start, end: start + needle.length }); from = start + needle.length;
  }
  return matches;
}
