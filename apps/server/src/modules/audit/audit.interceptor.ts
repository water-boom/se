import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from "@nestjs/common";
import { mergeMap } from "rxjs/operators";
import { AuditService } from "./audit.service";
import { PrismaService } from "../../prisma/prisma.service";

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  private readonly logger = new Logger(AuditInterceptor.name);
  constructor(
    private readonly audit: AuditService,
    private readonly prisma: PrismaService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    const req = context.switchToHttp().getRequest();
    const route = String(req.route?.path || "");
    const actions: Record<string, string> = {
      title: "DOC_TITLE_UPDATE",
      meta: "DOC_META_UPDATE",
      versions: "VERSION_CREATE",
      lock: "DOC_LOCK",
      unlock: "DOC_UNLOCK",
      "lock/force": "DOC_FORCE_UNLOCK",
      "lock/force-unlock": "DOC_FORCE_UNLOCK",
      move: "DOC_MOVE",
      acls: "ACL_CHANGE",
      shares: "SHARE_CREATE",
    };
    let action = actions[route.split("/:docId/")[1]];
    if (/\/versions\/:vId\/restore$/.test(route)) action = "VERSION_RESTORE";
    if (
      !["POST", "PATCH"].includes(req.method) ||
      !action ||
      !req.params?.docId
    )
      return next.handle();
    return next.handle().pipe(
      mergeMap(async (result) => {
        try {
          const doc = await this.prisma.document.findUnique({
            where: { id: req.params.docId },
            select: { workspaceId: true },
          });
          if (doc)
            await this.audit.recordLog({
              workspaceId: doc.workspaceId,
              docId: req.params.docId,
              userId: req.user?.id,
              action,
              ipAddress: req.ip,
              details: {
                method: req.method,
                ...(action === "VERSION_RESTORE"
                  ? { sourceVersion: req.params.vId }
                  : {}),
              },
            });
        } catch (error) {
          this.logger.error("Failed to capture audit context", error);
        }
        return result;
      }),
    );
  }
}
