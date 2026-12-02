import { describe, expect, it } from 'vitest';
import { formatLoggedPortion } from './loggedPortion';

describe('formatLoggedPortion', () => {
  it('puts the last portion and calories on one line', () => {
    expect(formatLoggedPortion(1.5, 'cup', 180.4)).toBe('1.5 cup · 180 kcal');
  });

  it('drops an empty unit', () => {
    expect(formatLoggedPortion(2, '  ', 140)).toBe('2 · 140 kcal');
  });
});
