-- CreateTable
CREATE TABLE "Panel" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "label" TEXT NOT NULL,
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

-- CreateTable
CREATE TABLE "Breaker" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "panelId" TEXT NOT NULL,
    CONSTRAINT "Breaker_panelId_fkey" FOREIGN KEY ("panelId") REFERENCES "Panel" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Fixture" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "breakerId" TEXT NOT NULL,
    CONSTRAINT "Fixture_breakerId_fkey" FOREIGN KEY ("breakerId") REFERENCES "Breaker" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "Panel_ownerId_idx" ON "Panel"("ownerId");

-- CreateIndex
CREATE INDEX "Panel_ownerId_updatedAt_idx" ON "Panel"("ownerId", "updatedAt");

-- CreateIndex
CREATE INDEX "Breaker_panelId_idx" ON "Breaker"("panelId");

-- CreateIndex
CREATE INDEX "Fixture_breakerId_idx" ON "Fixture"("breakerId");
