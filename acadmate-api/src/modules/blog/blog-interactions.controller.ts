import {
  Body, Controller, Delete, Get, HttpCode, HttpStatus, Ip, Param, Patch, Post, Put, Query, UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { Type } from 'class-transformer';
import { BlogReactionType, BlogReportReason } from '@prisma/client';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../../common/guards/optional-jwt-auth.guard';
import { CurrentUser, JwtUser } from '../../common/decorators/current-user.decorator';
import { BlogReportsService, REPORT_REASONS } from './blog-reports.service';
import { BlogInteractionsService, MAX_COMMENT_LENGTH, REACTION_TYPES } from './blog-interactions.service';

class VisitorQuery {
  @IsOptional() @IsUUID() visitorId?: string;
}

class ListCommentsQuery extends VisitorQuery {
  @IsOptional() @IsInt() @Min(1) @Max(50) @Type(() => Number) limit?: number = 20;
  /** `nextCursor` from the page before. */
  @IsOptional() @IsString() @MaxLength(100) cursor?: string;
  /** A comment to include even when it isn't on this page. */
  @IsOptional() @IsString() @MaxLength(64) focus?: string;
}

class SetReactionDto {
  /** null clears the reaction. */
  @ValidateIf((dto: SetReactionDto) => dto.type !== null)
  @IsIn(REACTION_TYPES)
  type!: BlogReactionType | null;

  /** Identifies a guest's browser. Ignored for counting once signed in. */
  @IsOptional() @IsUUID() visitorId?: string;
}

class EditCommentDto {
  @IsString() @IsNotEmpty() @MaxLength(MAX_COMMENT_LENGTH) body!: string;
}

class CreateCommentDto extends EditCommentDto {
  @IsOptional() @IsString() parentId?: string;
}

class ReportCommentDto {
  @IsIn(REPORT_REASONS) reason!: BlogReportReason;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

const COMMENT_WRITES = { default: { limit: 5, ttl: 60_000 } };
const REACTION_WRITES = { default: { limit: 30, ttl: 60_000 } };

@ApiTags('blog')
@Controller('blog')
export class BlogInteractionsController {
  constructor(
    private readonly interactions: BlogInteractionsService,
    private readonly reports: BlogReportsService,
  ) {}

  // ── Reactions (guests too) ────────────────────────────────────────────────

  @Get(':slug/reactions')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({ summary: 'Reaction counts for a post, and the caller’s own (public)' })
  getReactions(
    @Param('slug') slug: string,
    @Query() query: VisitorQuery,
    @CurrentUser() user: JwtUser | null,
  ) {
    return this.interactions.getPostReactions(slug, { userId: user?.id, visitorId: query.visitorId });
  }

  @Put(':slug/reaction')
  @Throttle(REACTION_WRITES)
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({ summary: 'Set, switch or clear the caller’s reaction to a post (guests need a visitorId)' })
  setReaction(
    @Param('slug') slug: string,
    @Body() dto: SetReactionDto,
    @CurrentUser() user: JwtUser | null,
    @Ip() ip: string,
  ) {
    return this.interactions.setPostReaction(slug, dto.type, { userId: user?.id, visitorId: dto.visitorId, ip });
  }

  @Put('comments/:id/reaction')
  @Throttle(REACTION_WRITES)
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({ summary: 'Set, switch or clear the caller’s reaction to a comment' })
  setCommentReaction(
    @Param('id') id: string,
    @Body() dto: SetReactionDto,
    @CurrentUser() user: JwtUser | null,
    @Ip() ip: string,
  ) {
    return this.interactions.setCommentReaction(id, dto.type, { userId: user?.id, visitorId: dto.visitorId, ip });
  }

  // ── Comments ──────────────────────────────────────────────────────────────

  @Get(':slug/comments')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({ summary: 'Comments on a post, newest first, with replies (public)' })
  listComments(
    @Param('slug') slug: string,
    @Query() query: ListCommentsQuery,
    @CurrentUser() user: JwtUser | null,
  ) {
    return this.interactions.listComments(
      slug,
      { limit: query.limit ?? 20, cursor: query.cursor, focus: query.focus },
      { userId: user?.id, visitorId: query.visitorId },
    );
  }

  @Post(':slug/comments')
  @Throttle(COMMENT_WRITES)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Comment on a post, or reply to a comment (auth required)' })
  createComment(@Param('slug') slug: string, @Body() dto: CreateCommentDto, @CurrentUser() user: JwtUser) {
    return this.interactions.createComment(slug, user, dto);
  }

  @Patch('comments/:id')
  @Throttle(COMMENT_WRITES)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Edit your own comment' })
  editComment(@Param('id') id: string, @Body() dto: EditCommentDto, @CurrentUser() user: JwtUser) {
    return this.interactions.editComment(id, user.id, dto.body);
  }

  @Delete('comments/:id')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Delete your own comment, or any comment as an admin' })
  deleteComment(@Param('id') id: string, @CurrentUser() user: JwtUser) {
    return this.interactions.deleteComment(id, user);
  }

  @Post('comments/:id/report')
  @HttpCode(HttpStatus.OK)
  @Throttle(COMMENT_WRITES)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Report someone else’s comment to the admins' })
  reportComment(@Param('id') id: string, @Body() dto: ReportCommentDto, @CurrentUser() user: JwtUser) {
    return this.reports.report(id, user.id, dto);
  }
}
