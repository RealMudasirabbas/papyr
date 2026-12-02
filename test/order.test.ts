import { it, expect } from 'vitest';
import { moveItem } from '../src/lib/order';

it('moves a page to a new position', () => {
  const pages = ['a', 'b', 'c', 'd'];
  expect(moveItem(pages, 0, 2)).toEqual(['b', 'c', 'a', 'd']); // drag first page forward
  expect(moveItem(pages, 3, 0)).toEqual(['d', 'a', 'b', 'c']); // last page to the front
  expect(moveItem(pages, 1, 1)).toEqual(pages);
  expect(moveItem(pages, 1, 99)).toEqual(['a', 'c', 'd', 'b']); // past the end: goes last
  expect(pages).toEqual(['a', 'b', 'c', 'd']); // original untouched
});
