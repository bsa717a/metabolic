import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { SkipExerciseConfirmModal } from './SkipExerciseConfirmModal';

const SESSION_DIR = dirname(fileURLToPath(import.meta.url));

describe('SkipExerciseConfirmModal', () => {
  it('asks before skipping, with Keep going as the safe default', () => {
    const html = renderToStaticMarkup(
      <SkipExerciseConfirmModal open onKeepGoing={() => {}} onConfirm={() => {}} />
    );
    expect(html).toContain('Are you sure?');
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
    expect(page).toContain('onSkip={() => setConfirmSkip(true)}');
    expect(page).not.toContain('onSkip={prime(session.skipExercise)}');
    expect(page).toContain('session.skipExercise');
    expect(page).toContain('<SkipExerciseConfirmModal');
    const confirmAt = page.indexOf('<SkipExerciseConfirmModal');
    const skipCallAt = page.indexOf('session.skipExercise');
    expect(skipCallAt).toBeGreaterThan(confirmAt);
  });
});
