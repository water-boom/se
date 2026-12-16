import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
} from "@nestjs/common";
import type {
  KnowledgeReviewQueryResponse,
  KnowledgeReviewResponse,
} from "@syncnote/shared";
import { CurrentUser } from "../auth/current-user.decorator";
import {
  AssignKnowledgeMaintainerDto,
  KnowledgeReviewParams,
  KnowledgeReviewQueryDto,
  RecordKnowledgeReviewDto,
} from "./knowledge-review.dto";
import { KnowledgeReviewService } from "./knowledge-review.service";

@Controller("api/v1")
export class KnowledgeReviewController {
  constructor(private readonly reviews: KnowledgeReviewService) {}

  @Get("documents/:docId/knowledge-review")
  get(
    @Param() { docId }: KnowledgeReviewParams,
    @CurrentUser("id") userId: string,
  ): Promise<KnowledgeReviewResponse> {
    return this.reviews.get(docId, userId);
  }

  @Put("documents/:docId/knowledge-review/maintainer")
  assignMaintainer(
    @Param() { docId }: KnowledgeReviewParams,
    @CurrentUser("id") userId: string,
    @Body() dto: AssignKnowledgeMaintainerDto,
  ): Promise<KnowledgeReviewResponse> {
    return this.reviews.assignMaintainer(docId, userId, dto.maintainerId);
  }

  @Post("documents/:docId/knowledge-review")
  record(
    @Param() { docId }: KnowledgeReviewParams,
    @CurrentUser("id") userId: string,
    @Body() dto: RecordKnowledgeReviewDto,
  ): Promise<KnowledgeReviewResponse> {
    return this.reviews.record(docId, userId, dto);
  }

  @Post("knowledge-reviews/query")
  @HttpCode(200)
  query(
    @CurrentUser("id") userId: string,
    @Body() dto: KnowledgeReviewQueryDto,
  ): Promise<KnowledgeReviewQueryResponse> {
    return this.reviews.query(dto.docIds, userId);
  }
}
