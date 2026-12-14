-- Custom exercise order for one weekday of a user's routine. Null keeps the default order.
ALTER TABLE "ExerciseRoutineDay" ADD COLUMN "exerciseOrder" JSONB;
