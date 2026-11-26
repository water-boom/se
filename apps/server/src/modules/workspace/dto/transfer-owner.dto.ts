import { IsNotEmpty, IsString } from 'class-validator';
import { TransferWorkspaceOwnerDto } from '@syncnote/shared';

export class TransferWorkspaceOwnerRequestDto implements TransferWorkspaceOwnerDto {
  @IsString({ message: '目标成员用户 ID 必须为字符串' })
  @IsNotEmpty({ message: '目标成员用户 ID 不能为空' })
  targetUserId: string;
}
