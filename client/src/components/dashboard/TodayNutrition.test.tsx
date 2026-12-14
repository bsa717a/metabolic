import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { TodayNutrition } from './TodayNutrition';

vi.mock('../../context/AiConsentContext', () => ({
  useAiConsent: () => ({ ensureAiConsent: async () => true })
}));

afterEach(() => vi.unstubAllGlobals());

describe('Just log today layout', () => {
  it('shows the meal chips and caption once, above the food search', () => {
    // The stored choice is a date, so answer with today's.
    const now = new Date();
    const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, '0')).join('-');
    vi.stubGlobal('window', {
      localStorage: { getItem: () => today },
      matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} })
    });

    const html = renderToStaticMarkup(
      <MemoryRouter>
        <TodayNutrition meals={[]} onChange={() => {}} />
      </MemoryRouter>
    );

    expect(html.split('aria-label="Meal to add to"')).toHaveLength(2);
    const chips = html.indexOf('aria-label="Meal to add to"');
    const caption = html.indexOf('Adding to ');
    const search = html.indexOf('aria-label="Search foods"');
    expect(chips).toBeGreaterThan(-1);
    expect(chips).toBeLessThan(caption);
    expect(caption).toBeLessThan(search);
  });
});
