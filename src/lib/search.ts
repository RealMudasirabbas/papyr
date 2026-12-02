// Finding documents by name or by the text on their pages.

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ');

export type SearchHit = { matches: boolean; inName: boolean; snippet?: string };

/**
 * Does a document match the query? Every word of the query must appear, in the name or the
 * page text. When the match is in the text, returns a short snippet around the first word.
 */
export function searchDoc(name: string, text: string, query: string, radius = 40): SearchHit {
  const terms = norm(query).trim().split(' ').filter(Boolean);
  if (!terms.length) return { matches: true, inName: false };
  const n = norm(name);
  const t = norm(text);
  if (!terms.every((w) => n.includes(w) || t.includes(w))) return { matches: false, inName: false };
  const inName = terms.every((w) => n.includes(w));
  if (inName) return { matches: true, inName };
  const first = terms.find((w) => t.includes(w))!;
  const at = t.indexOf(first);
  // cut on the original text so accents/case are shown as written (same length after norm for most text)
  const flat = text.replace(/\s+/g, ' ');
  const from = Math.max(0, at - radius);
  const to = Math.min(flat.length, at + first.length + radius);
  const snippet = (from > 0 ? '…' : '') + flat.slice(from, to).trim() + (to < flat.length ? '…' : '');
  return { matches: true, inName, snippet };
}
