import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import { AuthResponseData, AuthTokens, UserProfile } from '@syncnote/shared';
import { RateLimit } from '../../common/guards/rate-limit.guard';
import { AuthService } from './auth.service';
import { RegisterRequestDto } from './dto/register.dto';
import { LoginRequestDto } from './dto/login.dto';
import { RefreshTokenRequestDto } from './dto/refresh-token.dto';
import { UpdateProfileRequestDto } from './dto/update-profile.dto';
import { UpdatePasswordRequestDto } from './dto/update-password.dto';
import { Public } from './public.decorator';
import { CurrentUser } from './current-user.decorator';

@Controller('api/v1/auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  @Public()
  @RateLimit({
    keyPrefix: 'auth_register',
    limit: 10,
    windowSeconds: 60,
    message: '注册请求过于频繁，请稍后再试',
  })
  async register(
    @Body() dto: RegisterRequestDto,
    @Req() req?: any,
  ): Promise<AuthResponseData> {
    return this.authService.register(dto, req?.ip);
  }

  @Post('login')
  @Public()
  @HttpCode(HttpStatus.OK)
  @RateLimit({
    keyPrefix: 'auth_login',
    limit: 20,
    windowSeconds: 60,
    message: '登录尝试过于频繁，请稍后再试',
  })
  async login(
    @Body() dto: LoginRequestDto,
    @Req() req?: any,
  ): Promise<AuthResponseData> {
    return this.authService.login(dto, req?.ip);
  }

  @Post('refresh')
  @Public()
  @HttpCode(HttpStatus.OK)
  @RateLimit({
    keyPrefix: 'auth_refresh',
    limit: 30,
    windowSeconds: 60,
  })
  async refresh(@Body() dto: RefreshTokenRequestDto): Promise<AuthTokens> {
    return this.authService.refresh(dto);
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  logout(@CurrentUser() user: any): Promise<{ success: boolean }> {
    return this.authService.logout(user);
  }

  @Get('me')
  async getMe(@CurrentUser('id') userId: string): Promise<UserProfile> {
    return this.authService.getMe(userId);
  }

  @Patch('profile')
  async updateProfile(
    @CurrentUser() user: { id: string; isShareGuest?: boolean },
    @Body() dto: UpdateProfileRequestDto,
  ): Promise<UserProfile> {
    if (user.isShareGuest) throw new ForbiddenException('外链访客无法修改个人资料');
    return this.authService.updateProfile(user.id, dto);
  }

  @Post('password')
  @HttpCode(HttpStatus.OK)
  async updatePassword(
    @CurrentUser() user: any,
    @Body() dto: UpdatePasswordRequestDto,
  ): Promise<{ success: boolean; message: string }> {
    const userId = typeof user === 'string' ? user : user?.id || user?.userId;
    return this.authService.updatePassword(userId, dto, user);
  }
}
