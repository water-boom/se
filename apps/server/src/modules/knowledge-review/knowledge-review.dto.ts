import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsDateString,
  IsIn,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from "class-validator";
import {
  AssignKnowledgeMaintainerRequest,
  KNOWLEDGE_REVIEW_DECISIONS,
  KnowledgeReviewDecision,
  KnowledgeReviewQueryRequest,
  RecordKnowledgeReviewRequest,
} from "@syncnote/shared";

const ID = /^[A-Za-z0-9_-]{1,36}$/;

export class KnowledgeReviewParams {
  @IsString()
  @Matches(ID)
  docId!: string;
}

export class AssignKnowledgeMaintainerDto implements AssignKnowledgeMaintainerRequest {
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @Matches(ID)
  maintainerId!: string | null;
}

export class RecordKnowledgeReviewDto implements RecordKnowledgeReviewRequest {
  @IsIn(KNOWLEDGE_REVIEW_DECISIONS)
  decision!: KnowledgeReviewDecision;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Matches(ID)
  snapshotId?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(500)
  note?: string;

  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @IsDateString({ strict: true, strictSeparator: true })
  @Matches(/T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/)
  expiresAt?: string | null;
}

export class KnowledgeReviewQueryDto implements KnowledgeReviewQueryRequest {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @Matches(ID, { each: true })
  docIds!: string[];
}
