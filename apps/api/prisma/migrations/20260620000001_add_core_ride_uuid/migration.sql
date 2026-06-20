-- AlterTable: C-BE-05 — UUID do Core para rastreio de desfechos tardios
ALTER TABLE "rides" ADD COLUMN "coreRideUuid" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "rides_coreRideUuid_key" ON "rides"("coreRideUuid");
