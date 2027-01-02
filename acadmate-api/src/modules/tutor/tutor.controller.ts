import { Body, Controller, Get, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsIn, IsNotEmpty, IsString, MaxLength, ValidateIf, ValidateNested } from 'class-validator';
import { CurrentUser, JwtUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AskAbout, TutorService } from './tutor.service';

class TurnDto {
  @IsIn(['user', 'assistant']) role!: 'user' | 'assistant';
  @IsString() @IsNotEmpty() @MaxLength(6000) content!: string;
}

class AskDto {
  @IsIn(['notes', 'mistake', 'plan']) about!: AskAbout['about'];
  @ValidateIf((d: AskDto) => d.about === 'notes') @IsString() @MaxLength(40) topicId?: string;
  @ValidateIf((d: AskDto) => d.about === 'notes') @IsString() @MaxLength(40) noteId?: string;
  @ValidateIf((d: AskDto) => d.about === 'mistake') @IsString() @MaxLength(40) resultId?: string;
  @ValidateIf((d: AskDto) => d.about === 'mistake') @IsString() @MaxLength(40) questionId?: string;
  @IsArray() @ArrayNotEmpty() @ArrayMaxSize(11) @ValidateNested({ each: true }) @Type(() => TurnDto) messages!: TurnDto[];
}

class WriteDto {
  @IsString() @MaxLength(40) topicId!: string;
}

@ApiTags('tutor')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('tutor')
export class TutorController {
  constructor(private readonly tutor: TutorService) {}

  @Get()
  @ApiOperation({ summary: 'Whether the AI is available, and how many questions this student has left' })
  status(@CurrentUser() user: JwtUser) {
    return this.tutor.status(user.id);
  }

  @Post('ask')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Ask about notes, a marked question or what to study next' })
  ask(@CurrentUser() user: JwtUser, @Body() { messages, ...about }: AskDto) {
    return this.tutor.ask(user.id, about as AskAbout, messages.map(({ role, content }) => ({ role, content })));
  }

  @Post('questions')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Write practice questions on a topic' })
  questions(@CurrentUser() user: JwtUser, @Body() dto: WriteDto) {
    return this.tutor.writeQuestions(user.id, dto.topicId);
  }
}
