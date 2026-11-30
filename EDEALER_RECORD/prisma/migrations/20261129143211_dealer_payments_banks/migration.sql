-- CreateEnum
CREATE TYPE "SalePaymentMode" AS ENUM ('FULL', 'PARTIAL', 'FINANCE');

-- CreateEnum
CREATE TYPE "PaymentParty" AS ENUM ('SELLER', 'BUYER', 'BANK');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'OTHER');

-- AlterTable
ALTER TABLE "vehicle_process" ADD COLUMN     "finance_bank_id" UUID,
ADD COLUMN     "finance_loan_amount" DECIMAL(14,2),
ADD COLUMN     "purchase_pending_note" VARCHAR(255),
ADD COLUMN     "sale_due_date" DATE,
ADD COLUMN     "sale_payment_mode" "SalePaymentMode";

-- CreateTable
CREATE TABLE "dealer_bank" (
    "bank_id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "dealer_id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "branch" VARCHAR(150),
    "contact_name" VARCHAR(150),
    "contact_number" VARCHAR(20),
    "note" VARCHAR(500),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(6) NOT NULL,

    CONSTRAINT "dealer_bank_pkey" PRIMARY KEY ("bank_id")
);

-- CreateTable
CREATE TABLE "bank_settlement" (
    "settlement_id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "dealer_id" UUID NOT NULL,
    "bank_id" UUID NOT NULL,
    "paid_on" DATE NOT NULL,
    "method" "PaymentMethod",
    "reference" VARCHAR(100),
    "note" VARCHAR(500),
    "created_by_user_id" UUID,
    "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voided_at" TIMESTAMP(6),
    "voided_by_user_id" UUID,
    "void_reason" VARCHAR(255),

    CONSTRAINT "bank_settlement_pkey" PRIMARY KEY ("settlement_id")
);

-- CreateTable
CREATE TABLE "process_payment" (
    "payment_id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "process_id" UUID NOT NULL,
    "dealer_id" UUID NOT NULL,
    "party" "PaymentParty" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "paid_on" DATE NOT NULL,
    "method" "PaymentMethod",
    "note" VARCHAR(500),
    "settlement_id" UUID,
    "created_by_user_id" UUID,
    "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voided_at" TIMESTAMP(6),
    "voided_by_user_id" UUID,
    "void_reason" VARCHAR(255),

    CONSTRAINT "process_payment_pkey" PRIMARY KEY ("payment_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "dealer_bank_dealer_id_name_key" ON "dealer_bank"("dealer_id", "name");

-- CreateIndex
CREATE INDEX "bank_settlement_bank_id_paid_on_idx" ON "bank_settlement"("bank_id", "paid_on");

-- CreateIndex
CREATE INDEX "bank_settlement_dealer_id_idx" ON "bank_settlement"("dealer_id");

-- CreateIndex
CREATE INDEX "process_payment_process_id_idx" ON "process_payment"("process_id");

-- CreateIndex
CREATE INDEX "process_payment_dealer_id_party_idx" ON "process_payment"("dealer_id", "party");

-- CreateIndex
CREATE INDEX "process_payment_settlement_id_idx" ON "process_payment"("settlement_id");

-- CreateIndex
CREATE INDEX "vehicle_process_finance_bank_id_idx" ON "vehicle_process"("finance_bank_id");

-- AddForeignKey
ALTER TABLE "vehicle_process" ADD CONSTRAINT "vehicle_process_finance_bank_id_fkey" FOREIGN KEY ("finance_bank_id") REFERENCES "dealer_bank"("bank_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealer_bank" ADD CONSTRAINT "dealer_bank_dealer_id_fkey" FOREIGN KEY ("dealer_id") REFERENCES "dealers"("dealerId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_settlement" ADD CONSTRAINT "bank_settlement_dealer_id_fkey" FOREIGN KEY ("dealer_id") REFERENCES "dealers"("dealerId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_settlement" ADD CONSTRAINT "bank_settlement_bank_id_fkey" FOREIGN KEY ("bank_id") REFERENCES "dealer_bank"("bank_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "process_payment" ADD CONSTRAINT "process_payment_process_id_fkey" FOREIGN KEY ("process_id") REFERENCES "vehicle_process"("processId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "process_payment" ADD CONSTRAINT "process_payment_settlement_id_fkey" FOREIGN KEY ("settlement_id") REFERENCES "bank_settlement"("settlement_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Money sanity at the database level (the API validates the same rules first).
ALTER TABLE "process_payment" ADD CONSTRAINT "process_payment_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "vehicle_process" ADD CONSTRAINT "vehicle_process_finance_loan_amount_positive" CHECK ("finance_loan_amount" IS NULL OR "finance_loan_amount" > 0);
