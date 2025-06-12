/*
  Warnings:

  - Added the required column `amperage` to the `Breaker` table without a default value. This is not possible if the table is not empty.
  - Added the required column `position` to the `Breaker` table without a default value. This is not possible if the table is not empty.

*/
-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Breaker" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "position" INTEGER NOT NULL,
    "amperage" INTEGER NOT NULL,
    "label" TEXT,
    "isOccupied" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "panelId" TEXT NOT NULL,
    CONSTRAINT "Breaker_panelId_fkey" FOREIGN KEY ("panelId") REFERENCES "Panel" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Breaker" ("createdAt", "id", "panelId", "updatedAt") SELECT "createdAt", "id", "panelId", "updatedAt" FROM "Breaker";
DROP TABLE "Breaker";
ALTER TABLE "new_Breaker" RENAME TO "Breaker";
CREATE INDEX "Breaker_panelId_idx" ON "Breaker"("panelId");
CREATE UNIQUE INDEX "Breaker_panelId_position_key" ON "Breaker"("panelId", "position");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
