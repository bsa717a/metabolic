import { Button } from '../../ui/Button';
import { Modal } from '../../ui/Modal';

export function SkipExerciseConfirmModal({
  open,
  onKeepGoing,
  onConfirm
}: {
  open: boolean;
  onKeepGoing: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal open={open} title="Are you sure?" onClose={onKeepGoing}>
      <div className="space-y-4">
        <p className="text-sm text-app-text">
          Skipping marks this exercise skipped and moves on. Completed sets stay saved.
        </p>
        <div className="flex flex-col gap-3">
          <Button type="button" autoFocus onClick={onKeepGoing}>
            Keep going
          </Button>
          <Button type="button" variant="secondary" onClick={onConfirm}>
            Skip exercise
          </Button>
        </div>
      </div>
    </Modal>
  );
}
