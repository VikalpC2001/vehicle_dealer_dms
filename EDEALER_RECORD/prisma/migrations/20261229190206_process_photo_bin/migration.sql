-- CreateTable
CREATE TABLE "process_upload_photo_bin" (
    "process_upload_photo_id" UUID NOT NULL,
    "process_id" UUID NOT NULL,
    "category" VARCHAR(255) NOT NULL,
    "image_name" VARCHAR(255) NOT NULL,
    "kind" "ProcessPhotoKind" NOT NULL,
    "person_id" UUID,
    "original_created_at" TIMESTAMP(6) NOT NULL,
    "deleted_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "process_upload_photo_bin_pkey" PRIMARY KEY ("process_upload_photo_id")
);

-- CreateIndex
CREATE INDEX "process_upload_photo_bin_process_id_deleted_at_idx" ON "process_upload_photo_bin"("process_id", "deleted_at");

-- CreateIndex
CREATE INDEX "process_upload_photo_bin_deleted_at_idx" ON "process_upload_photo_bin"("deleted_at");

-- CreateIndex
CREATE INDEX "process_upload_photo_bin_image_name_idx" ON "process_upload_photo_bin"("image_name");

-- CreateIndex
CREATE INDEX "process_upload_photo_bin_person_id_idx" ON "process_upload_photo_bin"("person_id");

-- AddForeignKey
ALTER TABLE "process_upload_photo_bin" ADD CONSTRAINT "process_upload_photo_bin_process_id_fkey" FOREIGN KEY ("process_id") REFERENCES "vehicle_process"("processId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "process_upload_photo_bin" ADD CONSTRAINT "process_upload_photo_bin_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons"("personId") ON DELETE SET NULL ON UPDATE CASCADE;
