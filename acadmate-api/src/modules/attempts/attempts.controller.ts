import { Body, Controller, Headers, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsIn, IsInt, IsObject, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { AttemptsService } from './attempts.service';

const LATEST = 8.64e15; // the last date there is
const DAY_MS = 24 * 60 * 60_000;

class AttemptDto {
  @Matches(/^[0-9a-f]{32}$/) id!: string;
  @IsIn(['mock', 'timed', 'study']) kind!: 'mock' | 'timed' | 'study';
  @IsInt() @Min(0) @Max(LATEST) startedAt!: number;
  @IsInt() @Min(0) @Max(LATEST) submittedAt!: number;
  @IsInt() @Min(0) @Max(DAY_MS) usedMs!: number;
  @IsOptional() @IsInt() @Min(0) @Max(DAY_MS) limitMs?: number | null;
  @IsArray() @ArrayNotEmpty() @ArrayMaxSize(200) @IsString({ each: true }) @MaxLength(40, { each: true }) questions!: string[];
  @IsObject() answers!: Record<string, unknown>;
}

@ApiTags('app')
@Controller('app/attempts')
export class AttemptsController {
  constructor(private readonly attempts: AttemptsService) {}

  /** A student's app sends each finished paper once it's online. */
  @Post()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  add(@Headers('x-device') token: string | undefined, @Body() dto: AttemptDto) {
    return this.attempts.add(token ?? '', dto);
  }
}
