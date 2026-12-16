import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import {
  AssignKnowledgeMaintainerDto,
  KnowledgeReviewQueryDto,
  RecordKnowledgeReviewDto,
} from "../../src/modules/knowledge-review/knowledge-review.dto";

describe("Knowledge review request validation", () => {
  test("explicit unassignment is allowed, omitted assignment is rejected", async () => {
    expect(
      await validate(
        plainToInstance(AssignKnowledgeMaintainerDto, { maintainerId: null }),
      ),
    ).toEqual([]);
    expect(
      await validate(plainToInstance(AssignKnowledgeMaintainerDto, {})),
    ).not.toEqual([]);
    expect(
      await validate(
        plainToInstance(AssignKnowledgeMaintainerDto, { maintainerId: "" }),
      ),
    ).not.toEqual([]);
  });

  test("decisions are closed and dates must use unambiguous ISO time zones", async () => {
    const validateReview = (input: Record<string, unknown>) =>
      validate(plainToInstance(RecordKnowledgeReviewDto, input));
    expect(
      await validateReview({ decision: "STILL_VALID", expiresAt: null }),
    ).toEqual([]);
    expect(
      await validateReview({
        decision: "STILL_VALID",
        expiresAt: "2027-03-01T02:03:04+08:00",
      }),
    ).toEqual([]);
    expect(await validateReview({ decision: "VERIFIED" })).not.toEqual([]);
    expect(
      await validateReview({
        decision: "STILL_VALID",
        expiresAt: "2027-03-01T02:03:04",
      }),
    ).not.toEqual([]);
    expect(
      await validateReview({
        decision: "STILL_VALID",
        expiresAt: "2027-02-30T12:00:00Z",
      }),
    ).not.toEqual([]);
    expect(
      await validateReview({ decision: "STILL_VALID", note: "甲".repeat(501) }),
    ).not.toEqual([]);
  });

  test("bulk input is bounded before any policy lookup", async () => {
    const check = (docIds: unknown) =>
      validate(plainToInstance(KnowledgeReviewQueryDto, { docIds }));
    expect(await check(["id-1", "id-1", "id-2"])).toEqual([]);
    expect(await check([])).not.toEqual([]);
    expect(
      await check(Array.from({ length: 101 }, (_, i) => `id-${i}`)),
    ).not.toEqual([]);
    expect(await check([17])).not.toEqual([]);
  });
});
