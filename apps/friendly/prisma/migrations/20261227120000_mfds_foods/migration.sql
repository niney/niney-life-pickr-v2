-- CreateTable
CREATE TABLE "mfds_foods" (
    "foodCd" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "nameNorm" TEXT NOT NULL,
    "baseNorm" TEXT NOT NULL,
    "dbClass" TEXT NOT NULL,
    "repName" TEXT,
    "category" TEXT,
    "maker" TEXT,
    "basisUnit" TEXT NOT NULL,
    "kcal" REAL NOT NULL,
    "carbG" REAL,
    "proteinG" REAL,
    "fatG" REAL,
    "sugarG" REAL,
    "sodiumMg" REAL,
    "packAmount" REAL,
    "refAmount" REAL,
    "refText" TEXT,
    "reportNo" TEXT,
    "updatedOn" TEXT,
    "loadRun" TEXT NOT NULL
);

-- CreateIndex
CREATE INDEX "mfds_foods_nameNorm_idx" ON "mfds_foods"("nameNorm");

-- CreateIndex
CREATE INDEX "mfds_foods_baseNorm_idx" ON "mfds_foods"("baseNorm");

