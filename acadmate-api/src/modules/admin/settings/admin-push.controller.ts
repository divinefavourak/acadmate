import { Body, Controller, Get, HttpCode, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { CurrentUser, type JwtUser } from '../../../common/decorators/current-user.decorator';
import { SettingsService } from '../../settings/settings.service';
import { PushService } from '../../push/push.service';

class UpdatePushSettingsDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsBoolean() streakReminders?: boolean;
}

class BroadcastDto {
  @IsString() @IsNotEmpty() @MaxLength(60) title!: string;
  @IsString() @IsNotEmpty() @MaxLength(180) body!: string;
  /** A path on this site, like /past-questions. Never another domain. */
  @IsString()
  @MaxLength(300)
  @Matches(/^\/(?![/\\])/, { message: 'Link must be a path on this site, starting with /' })
  url!: string;
}

@ApiTags('admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
@Controller('admin/settings/push')
export class AdminPushController {
  constructor(
    private readonly settings: SettingsService,
    private readonly push: PushService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Push switches, whether keys are set, and how many students turned push on' })
  async get(@CurrentUser() admin: JwtUser) {
    const [settings, counts, mine] = await Promise.all([
      this.settings.getPushSettings(),
      this.push.counts(),
      this.push.deviceCount(admin.id),
    ]);
    return { ...settings, ready: this.push.isReady, ...counts, myDevices: mine };
  }

  @Patch()
  @ApiOperation({ summary: 'Turn push or the streak saver on or off' })
  update(@Body() dto: UpdatePushSettingsDto) {
    return this.settings.setPushSettings(dto);
  }

  /** Sends to the admin's own browsers, so they can see how it looks. Ignores the switches. */
  @Post('test')
  @HttpCode(200)
  @ApiOperation({ summary: 'Push a test notification to your own browsers' })
  test(@CurrentUser() admin: JwtUser) {
    return this.push.sendToUser(admin.id, {
      title: 'Test from Acadmate',
      body: 'Push notifications work on this device.',
      url: '/admin/settings',
      tag: 'test',
    });
  }

  @Post('broadcast')
  @HttpCode(200)
  @ApiOperation({ summary: 'Push one message to every subscribed browser (sends in the background)' })
  broadcast(@Body() dto: BroadcastDto) {
    return this.push.startBroadcast({ title: dto.title.trim(), body: dto.body.trim(), url: dto.url.trim() });
  }
}
