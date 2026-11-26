import { describe, it, expect } from 'vitest';
import {
  UserRole,
  DocPermission,
  SharePermission,
  AuditAction,
  ApiResponse,
  RegisterDto,
  LoginDto,
  CreateWorkspaceDto,
  CreateDocumentDto,
  MoveDocumentDto,
  SetAclDto,
  CreateShareDto,
  PresignUploadDto,
  WsDocLockedEvent,
  UpdateProfileDto,
  UpdatePasswordDto,
  LockDocumentResponse,
  CreateCommentDto,
  CommentDto,
  TransferWorkspaceOwnerDto,
} from '../src/index.js';


describe('@syncnote/shared contracts', () => {
  it('exports all expected UserRole enums', () => {
    expect(UserRole.OWNER).toBe('OWNER');
    expect(UserRole.ADMIN).toBe('ADMIN');
    expect(UserRole.EDITOR).toBe('EDITOR');
    expect(UserRole.VIEWER).toBe('VIEWER');
  });

  it('exports DocPermission and SharePermission enums', () => {
    expect(DocPermission.READ).toBe('READ');
    expect(DocPermission.EDIT).toBe('EDIT');
    expect(SharePermission.COMMENT).toBe('COMMENT');
  });

  it('exports AuditAction enums aligned with system design', () => {
    expect(AuditAction.USER_REGISTER).toBe('USER_REGISTER');
    expect(AuditAction.DOC_LOCK).toBe('DOC_LOCK');
    expect(AuditAction.VERSION_RESTORE).toBe('VERSION_RESTORE');
  });

  it('allows building strongly-typed API requests and responses', () => {
    const reg: RegisterDto = {
      email: 'test@syncnote.local',
      password: 'password123',
      username: 'alice',
    };
    expect(reg.username).toBe('alice');

    const res: ApiResponse<{ status: string }> = {
      code: 0,
      message: 'success',
      data: { status: 'healthy' },
      timestamp: Date.now(),
    };
    expect(res.code).toBe(0);
    expect(res.data.status).toBe('healthy');
  });

  it('verifies DTO schemas for document move and ACL', () => {
    const moveDto: MoveDocumentDto = {
      targetParentId: 'parent-123',
      prevRank: 'a0',
      nextRank: 'a1',
    };
    expect(moveDto.targetParentId).toBe('parent-123');

    const aclDto: SetAclDto = {
      isRestricted: true,
      whitelist: [{ userId: 'u1', permission: 'EDIT' }],
    };
    expect(aclDto.whitelist?.[0]?.permission).toBe('EDIT');
  });

  it('verifies WebSocket event payloads', () => {
    const lockEvent: WsDocLockedEvent = {
      type: 'DOC_LOCKED',
      docId: 'doc-1',
      lockedBy: 'u1',
      username: 'Alice',
    };
    expect(lockEvent.type).toBe('DOC_LOCKED');
  });

  it('verifies DTO schemas for user profile and password update', () => {
    const profileDto: UpdateProfileDto = {
      username: 'UpdatedAlice',
      avatarUrl: 'https://example.com/avatar.png',
    };
    expect(profileDto.username).toBe('UpdatedAlice');
    expect(profileDto.avatarUrl).toBe('https://example.com/avatar.png');

    const passDto: UpdatePasswordDto = {
      oldPassword: 'OldPassword123!',
      newPassword: 'NewPassword123!',
    };
    expect(passDto.oldPassword).toBe('OldPassword123!');
    expect(passDto.newPassword).toBe('NewPassword123!');
  });

  it('verifies v2 freeze lock, guest comment, and workspace owner transfer DTOs', () => {
    const lockRes: LockDocumentResponse = {
      docId: 'doc-1',
      isLocked: true,
      lockedBy: 'u1',
      lockedByName: 'Alice',
      lockedAt: new Date().toISOString(),
      lockReason: 'v1.0 定稿归档',
    };
    expect(lockRes.lockReason).toBe('v1.0 定稿归档');

    const guestCommentReq: CreateCommentDto = {
      content: '建议补充性能指标',
      guestName: '外部评审员',
    };
    const guestComment: CommentDto = {
      id: 'c1',
      docId: 'doc-1',
      parentId: null,
      anchorMarkId: null,
      content: guestCommentReq.content,
      isResolved: false,
      authorId: null,
      authorName: '外部评审员',
      authorAvatar: null,
      guestName: '外部评审员',
      isGuest: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    expect(guestComment.authorId).toBeNull();
    expect(guestComment.isGuest).toBe(true);

    const transferDto: TransferWorkspaceOwnerDto = { targetUserId: 'u2' };
    expect(transferDto.targetUserId).toBe('u2');
  });
});

