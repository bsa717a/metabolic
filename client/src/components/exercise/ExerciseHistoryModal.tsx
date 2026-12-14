import { useEffect, useState } from 'react';
import { api } from '../../services/api';
import type { ExerciseHistory } from '../../types';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { formatLift, formatLiftDate, formatLiftOnDate } from './session/format';

export function ExerciseHistoryContent({ history }: { history: ExerciseHistory }) {
  if (!history.sessions.length) {
    return (
      <p className="text-sm text-app-text-muted">
        No weights logged yet. Your sets will show up here after your next workout.
      </p>
    );
  }

  return (
    <>
      {history.best && (
        <p className="text-sm font-semibold text-app-text">Best: {formatLiftOnDate(history.best)}</p>
      )}
      <ul className="max-h-[50dvh] divide-y divide-app-border overflow-y-auto">
        {history.sessions.map((session, index) => (
          <li key={`${session.date}-${index}`} className="flex items-baseline gap-3 py-2.5 text-sm tabular-nums">
            <span className="w-24 shrink-0 text-app-text-muted">{formatLiftDate(session.date)}</span>
            <span className="min-w-0 flex-1 font-semibold text-app-text">{formatLift(session)}</span>
            {session.sets ? (
              <span className="shrink-0 text-app-text-muted">
                {session.sets} set{session.sets === 1 ? '' : 's'}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </>
  );
}

/** The signed-in user's logged weights for one exercise. Mount it to open it. */
export function ExerciseHistoryModal({
  exerciseId,
  name,
  onClose
}: {
  exerciseId: string;
  name: string;
  onClose: () => void;
}) {
  const [history, setHistory] = useState<ExerciseHistory | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api<ExerciseHistory>(`/api/exercise-history/${encodeURIComponent(exerciseId)}?limit=10`)
      .then((result) => {
        if (!cancelled) setHistory(result);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [exerciseId]);

  return (
    <Modal open title={name} onClose={onClose}>
      <div className="space-y-4">
        {history ? (
          <ExerciseHistoryContent history={history} />
        ) : (
          <p className="text-sm text-app-text-muted">{failed ? 'Could not load your history.' : 'Loading…'}</p>
        )}
        <Button type="button" variant="secondary" className="min-h-11 w-full" onClick={onClose}>
          Done
        </Button>
      </div>
    </Modal>
  );
}
