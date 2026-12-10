-- CreateIndex
CREATE INDEX IF NOT EXISTS "MealItem_mealId_idx" ON "MealItem"("mealId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "MealItem_linkedPlannedItemId_idx" ON "MealItem"("linkedPlannedItemId");
