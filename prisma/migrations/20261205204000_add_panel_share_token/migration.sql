-- AlterTable
ALTER TABLE "Panel" ADD COLUMN "shareToken" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Panel_shareToken_key" ON "Panel"("shareToken");
