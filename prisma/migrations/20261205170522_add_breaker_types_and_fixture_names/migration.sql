-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Breaker" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "position" INTEGER NOT NULL,
    "amperage" INTEGER NOT NULL,
    "label" TEXT,
    "isOccupied" BOOLEAN NOT NULL DEFAULT false,
    "type" TEXT NOT NULL DEFAULT 'SINGLE_POLE',
    "poles" INTEGER NOT NULL DEFAULT 1,
    "positionEnd" INTEGER,
    "subPosition" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "panelId" TEXT NOT NULL,
    "subpanelId" TEXT,
    CONSTRAINT "Breaker_panelId_fkey" FOREIGN KEY ("panelId") REFERENCES "Panel" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Breaker_subpanelId_fkey" FOREIGN KEY ("subpanelId") REFERENCES "Panel" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Breaker" ("amperage", "createdAt", "id", "isOccupied", "label", "panelId", "position", "updatedAt") SELECT "amperage", "createdAt", "id", "isOccupied", "label", "panelId", "position", "updatedAt" FROM "Breaker";
DROP TABLE "Breaker";
ALTER TABLE "new_Breaker" RENAME TO "Breaker";
CREATE UNIQUE INDEX "Breaker_subpanelId_key" ON "Breaker"("subpanelId");
CREATE INDEX "Breaker_panelId_idx" ON "Breaker"("panelId");
CREATE UNIQUE INDEX "Breaker_panelId_position_subPosition_key" ON "Breaker"("panelId", "position", "subPosition");
CREATE TABLE "new_Fixture" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "breakerId" TEXT NOT NULL,
    CONSTRAINT "Fixture_breakerId_fkey" FOREIGN KEY ("breakerId") REFERENCES "Breaker" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Fixture" ("breakerId", "createdAt", "id", "updatedAt") SELECT "breakerId", "createdAt", "id", "updatedAt" FROM "Fixture";
DROP TABLE "Fixture";
ALTER TABLE "new_Fixture" RENAME TO "Fixture";
CREATE INDEX "Fixture_breakerId_idx" ON "Fixture"("breakerId");
CREATE TABLE "new_Panel" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "label" TEXT NOT NULL,
    "location" TEXT NOT NULL DEFAULT '',
    "orientation" TEXT NOT NULL,
    "rows" INTEGER NOT NULL,
    "breakerCount" INTEGER NOT NULL,
    "layout" TEXT NOT NULL,
    "panelAmperage" INTEGER NOT NULL,
    "defaultBreakerSize" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "ownerId" TEXT NOT NULL,
    CONSTRAINT "Panel_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Panel" ("breakerCount", "createdAt", "defaultBreakerSize", "id", "label", "layout", "orientation", "ownerId", "panelAmperage", "rows", "updatedAt") SELECT "breakerCount", "createdAt", "defaultBreakerSize", "id", "label", "layout", "orientation", "ownerId", "panelAmperage", "rows", "updatedAt" FROM "Panel";
DROP TABLE "Panel";
ALTER TABLE "new_Panel" RENAME TO "Panel";
CREATE INDEX "Panel_ownerId_idx" ON "Panel"("ownerId");
CREATE INDEX "Panel_ownerId_updatedAt_idx" ON "Panel"("ownerId", "updatedAt");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
