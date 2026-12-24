-- CreateTable
CREATE TABLE "PanelPhoto" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "caption" TEXT NOT NULL DEFAULT '',
    "objectKey" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "panelId" TEXT,
    "breakerId" TEXT,
    CONSTRAINT "PanelPhoto_panelId_fkey" FOREIGN KEY ("panelId") REFERENCES "Panel" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PanelPhoto_breakerId_fkey" FOREIGN KEY ("breakerId") REFERENCES "Breaker" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- Added in place rather than by rebuilding the tables, which would drop
-- "Panel" and "Breaker" while other tables' rows cascade from them.
ALTER TABLE "Panel" ADD COLUMN "notes" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Panel" ADD COLUMN "shareDetails" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Breaker" ADD COLUMN "notes" TEXT NOT NULL DEFAULT '';

-- CreateIndex
CREATE UNIQUE INDEX "PanelPhoto_objectKey_key" ON "PanelPhoto"("objectKey");

-- CreateIndex
CREATE INDEX "PanelPhoto_panelId_idx" ON "PanelPhoto"("panelId");

-- CreateIndex
CREATE INDEX "PanelPhoto_breakerId_idx" ON "PanelPhoto"("breakerId");
