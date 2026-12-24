-- AlterTable
ALTER TABLE "Breaker" ADD COLUMN "mappedAt" DATETIME;

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Fixture" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "breakerId" TEXT,
    "ownerId" TEXT,
    "roomId" TEXT,
    CONSTRAINT "Fixture_breakerId_fkey" FOREIGN KEY ("breakerId") REFERENCES "Breaker" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Fixture_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Fixture_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Fixture" ("breakerId", "createdAt", "id", "name", "roomId", "updatedAt") SELECT "breakerId", "createdAt", "id", "name", "roomId", "updatedAt" FROM "Fixture";
DROP TABLE "Fixture";
ALTER TABLE "new_Fixture" RENAME TO "Fixture";
CREATE INDEX "Fixture_breakerId_idx" ON "Fixture"("breakerId");
CREATE INDEX "Fixture_ownerId_idx" ON "Fixture"("ownerId");
CREATE INDEX "Fixture_roomId_idx" ON "Fixture"("roomId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

