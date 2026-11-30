-- AlterTable
ALTER TABLE "persons" ADD COLUMN     "alternate_mobile" VARCHAR(20),
ADD COLUMN     "cancel_reason" VARCHAR(255),
ADD COLUMN     "cancelled_at" TIMESTAMP(6),
ADD COLUMN     "cancelled_sale_price" DECIMAL(14,2);
