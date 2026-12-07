-- CreateTable
CREATE TABLE "RiotAccount" (
    "puuid" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "riotId" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RiotAccount_pkey" PRIMARY KEY ("puuid")
);

-- CreateIndex
CREATE INDEX "RiotAccount_userId_idx" ON "RiotAccount"("userId");

-- AddForeignKey
ALTER TABLE "RiotAccount" ADD CONSTRAINT "RiotAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "RunPlayer" ADD COLUMN     "altPuuids" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- Reprend les comptes Riot déjà associés.
INSERT INTO "RiotAccount" ("puuid", "userId", "riotId", "region")
SELECT "riotPuuid", "id", "riotId", "riotRegion" FROM "User" WHERE "riotPuuid" IS NOT NULL;
