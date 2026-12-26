import { Module } from "@nestjs/common";
import { KnowledgeReviewController } from "./knowledge-review.controller";
import { KnowledgeReviewService } from "./knowledge-review.service";

@Module({
  controllers: [KnowledgeReviewController],
  providers: [KnowledgeReviewService],
})
export class KnowledgeReviewModule {}
