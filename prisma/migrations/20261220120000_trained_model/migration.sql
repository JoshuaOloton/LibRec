-- LightFM model storage (DECISIONS 2026-12-20)
-- CreateTable
CREATE TABLE "trained_models" (
    "model_id" SERIAL NOT NULL,
    "kind" TEXT NOT NULL,
    "setting" JSONB NOT NULL,
    "params" JSONB NOT NULL,
    "trained_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trained_models_pkey" PRIMARY KEY ("model_id")
);

-- CreateIndex
CREATE INDEX "trained_models_kind_trained_at_idx" ON "trained_models"("kind", "trained_at");
