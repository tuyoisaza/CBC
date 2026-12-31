-- Sandbox receipts are not fiscal records. Never update an order or a real CFDI.
CREATE TABLE "CfdiTestRun" (
  "quoteId" TEXT NOT NULL PRIMARY KEY,
  "actorId" TEXT NOT NULL,
  "fingerprint" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "providerId" TEXT UNIQUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
