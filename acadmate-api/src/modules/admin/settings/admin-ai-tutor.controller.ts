import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { MAX_AI_CAP_USD, MAX_AI_QUESTIONS, SettingsService } from '../../settings/settings.service';
import { TutorService } from '../../tutor/tutor.service';

class UpdateAiTutorDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_AI_QUESTIONS) freeTotal?: number;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_AI_QUESTIONS) premiumPerDay?: number;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_AI_CAP_USD) monthlyCapUsd?: number;
}

@ApiTags('admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
@Controller('admin/settings/ai-tutor')
export class AdminAiTutorController {
  constructor(private readonly settings: SettingsService, private readonly tutor: TutorService) {}

  @Get()
  @ApiOperation({ summary: 'AI limits, and what this month has cost' })
  async get() {
    return { ...(await this.settings.getAiTutor()), ...(await this.tutor.usage()) };
  }

  @Patch()
  @ApiOperation({ summary: 'Turn the AI on or off, or change its limits' })
  async update(@Body() dto: UpdateAiTutorDto) {
    return { ...(await this.settings.setAiTutor(dto)), ...(await this.tutor.usage()) };
  }
}
