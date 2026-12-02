import { describe, it, expect } from 'vitest';
import { searchDoc } from '../src/lib/search';

const text = 'ACME Traders\nInvoice no. 2041\n\nDate: 3 March 2026\nTotal amount due: 1,250.00 PKR\nThank you for your business';

describe('search inside scans', () => {
  it('finds a document by words on its pages, with a snippet', () => {
    const hit = searchDoc('Scan 2026-03-03', text, 'total amount');
    expect(hit.matches).toBe(true);
    expect(hit.inName).toBe(false);
    expect(hit.snippet).toContain('Total amount due: 1,250.00');
    expect(hit.snippet!.length).toBeLessThan(120);
  });

  it('every word must appear (in the name or the text)', () => {
    expect(searchDoc('March receipts', text, 'receipts invoice').matches).toBe(true);
    expect(searchDoc('March receipts', text, 'receipts passport').matches).toBe(false);
  });

  it('ignores case, accents and extra spaces', () => {
    expect(searchDoc('Café bill', '', '  CAFE   bill ').matches).toBe(true);
    expect(searchDoc('x', 'Thank   you', 'thank you').matches).toBe(true);
  });

  it('a name match needs no snippet; an empty query matches everything', () => {
    expect(searchDoc('Invoice 2041', text, 'invoice')).toEqual({ matches: true, inName: true });
    expect(searchDoc('anything', '', '   ').matches).toBe(true);
  });
});
