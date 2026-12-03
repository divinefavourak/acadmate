import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { EmailAudience } from '@prisma/client';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { CurrentUser, type JwtUser } from '../../../common/decorators/current-user.decorator';
import { EmailCampaignsService } from '../../engagement/email-campaigns.service';
import { MailService } from '../../auth/mail.service';
import { MAX_CAMPAIGN_EMAILS_PER_DAY, SettingsService } from '../../settings/settings.service';

const AUDIENCES: EmailAudience[] = ['ALL', 'FREE', 'PREMIUM'];

/** A draft as the composer sends it. Save checks the subject and message; preview doesn't. */
class CampaignDto {
  @IsString() @MaxLength(150) subject!: string;
  @IsOptional() @IsString() @MaxLength(200) preheader?: string | null;
  @IsString() @MaxLength(50_000) body!: string;
  @IsIn(AUDIENCES) audience!: EmailAudience;
  @IsOptional() @IsString() @MaxLength(40) blogPostId?: string | null;
}

class CampaignSettingsDto {
  @IsInt() @Min(0) @Max(MAX_CAMPAIGN_EMAILS_PER_DAY) dailyLimit!: number;
}

/**
 * Admin → Emails: write an email (or send a blog post) to every student, Free
 * students or Premium students. Sending is queued and paced; see
 * EmailCampaignsService. Static routes come before ':id' so they aren't
 * taken for an id.
 */
@ApiTags('admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
@Controller('admin/emails')
export class AdminEmailsController {
  constructor(
    private readonly campaigns: EmailCampaignsService,
    private readonly settings: SettingsService,
    private readonly mail: MailService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'All emails, with send progress, the daily limit and today’s usage' })
  async list() {
    const [campaigns, settings, sentLast24h, reminders] = await Promise.all([
      this.campaigns.list(),
      this.settings.getEmailCampaigns(),
      this.campaigns.sentInLastDay(),
      this.settings.getEmailReminders(),
    ]);
    return {
      campaigns,
      dailyLimit: settings.dailyLimit,
      maxDailyLimit: MAX_CAMPAIGN_EMAILS_PER_DAY,
      sentLast24h,
      reminderDailyLimit: reminders.enabled ? reminders.dailyLimit : 0,
      mailReady: this.mail.isReady,
    };
  }

  @Get('audience')
  @ApiOperation({ summary: 'How many students each audience reaches now' })
  audience() {
    return this.campaigns.audienceSizes();
  }

  @Patch('settings')
  @ApiOperation({ summary: 'Change how many campaign emails may go out per day' })
  updateSettings(@Body() dto: CampaignSettingsDto) {
    return this.settings.setEmailCampaigns(dto);
  }

  @Post('preview')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Render the email as a student would see it (sends nothing)' })
  preview(@CurrentUser() admin: JwtUser, @Body() dto: CampaignDto) {
    return this.campaigns.preview(admin.id, dto);
  }

  @Post('test')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Email this draft to yourself' })
  test(@CurrentUser() admin: JwtUser, @Body() dto: CampaignDto) {
    return this.campaigns.sendTest(admin.id, dto);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Save a new draft' })
  create(@CurrentUser() admin: JwtUser, @Body() dto: CampaignDto) {
    return this.campaigns.create(admin.id, dto);
  }

  @Get(':id')
  @ApiOperation({ summary: 'One email, with send progress' })
  get(@Param('id') id: string) {
    return this.campaigns.get(id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Edit a draft' })
  update(@Param('id') id: string, @Body() dto: CampaignDto) {
    return this.campaigns.update(id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a draft, or a finished email’s record' })
  remove(@Param('id') id: string) {
    return this.campaigns.remove(id);
  }

  @Post(':id/send')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Send: queue everyone in the audience; sends drip out within the daily limit' })
  send(@Param('id') id: string) {
    return this.campaigns.start(id);
  }

  @Post(':id/pause')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Pause sending' })
  pause(@Param('id') id: string) {
    return this.campaigns.pause(id);
  }

  @Post(':id/resume')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Resume a paused email' })
  resume(@Param('id') id: string) {
    return this.campaigns.resume(id);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Stop for good; nobody else gets it' })
  cancel(@Param('id') id: string) {
    return this.campaigns.cancel(id);
  }
}
