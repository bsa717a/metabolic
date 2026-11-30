import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { SkipExerciseConfirmModal } from './SkipExerciseConfirmModal';
import { skipPromptStillCurrent, type SkipPrompt } from './skipPrompt';

const SESSION_DIR = dirname(fileURLToPath(import.meta.url));

describe('SkipExerciseConfirmModal', () => {
  it('asks before skipping, with Keep going as the safe default', () => {
    const html = renderToStaticMarkup(
      <SkipExerciseConfirmModal open onKeepGoing={() => {}} onConfirm={() => {}} />
    );
    expect(html).toMatch(/<h2[^>]*text-app-text[^>]*>Are you sure\?<\/h2>/);
    expect(html).toContain('Keep going');
    expect(html).toContain('Skip exercise');
    const keepAt = html.indexOf('Keep going');
    const skipAt = html.indexOf('Skip exercise');
    expect(keepAt).toBeGreaterThan(-1);
    expect(skipAt).toBeGreaterThan(keepAt);
    expect(html).toContain('autofocus');
  });

  it('stays closed until Skip is tapped', () => {
    const html = renderToStaticMarkup(
      <SkipExerciseConfirmModal open={false} onKeepGoing={() => {}} onConfirm={() => {}} />
    );
    expect(html).toBe('');
  });

  it('only calls skip after the confirm control, not from the exercise button', () => {
    const page = readFileSync(join(SESSION_DIR, '../../../pages/WorkoutSessionPage.tsx'), 'utf8');
    expect(page).toContain('setConfirmSkip({');
    expect(page).not.toContain('onSkip={prime(session.skipExercise)}');
    expect(page).toContain('if (prompt && skipStillCurrent) prime(() => session.skipExercise(prompt))()');
    expect(page).toContain('skipPromptStillCurrent');
    const hook = readFileSync(join(SESSION_DIR, '../../../hooks/useWorkoutSession.ts'), 'utf8');
    expect(hook).toContain('skipPromptStillCurrent');
    expect(hook).toContain("type: 'SKIP_EXERCISE'");
  });

  it('drops a stale confirm once the timed set advances', () => {
    const prompt: SkipPrompt = { id: 'plank', set: 1, phaseStartedAtMs: 1000 };
    const same = { phase: 'exercise', id: 'plank', set: 1, phaseStartedAtMs: 1000 };
    expect(skipPromptStillCurrent(prompt, same)).toBe(true);
    expect(skipPromptStillCurrent(prompt, null)).toBe(false);
    expect(
      skipPromptStillCurrent(prompt, { phase: 'rest', id: 'next', set: 1, phaseStartedAtMs: 2000 })
    ).toBe(false);
    expect(
      skipPromptStillCurrent(prompt, { phase: 'exercise', id: 'next', set: 1, phaseStartedAtMs: 2000 })
    ).toBe(false);
    expect(
      skipPromptStillCurrent(prompt, { phase: 'exercise', id: 'plank', set: 2, phaseStartedAtMs: 3000 })
    ).toBe(false);
  });
});
