import { Body, Controller, Get, Headers, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Type } from 'class-transformer';
import { IsString, IsUrl, MaxLength, ValidateNested } from 'class-validator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser, type JwtUser } from '../../common/decorators/current-user.decorator';
import { PushService } from './push.service';

class PushKeysDto {
  @IsString() @MaxLength(200) p256dh!: string;
  @IsString() @MaxLength(100) auth!: string;
}

/** PushSubscription.toJSON() from the browser. */
class SubscribeDto {
  @IsUrl({ protocols: ['https'], require_protocol: true }) @MaxLength(1000) endpoint!: string;
  @ValidateNested() @Type(() => PushKeysDto) keys!: PushKeysDto;
}

class UnsubscribeDto {
  @IsString() @MaxLength(1000) endpoint!: string;
}

@ApiTags('push')
@Controller('push')
export class PushController {
  constructor(private readonly push: PushService) {}

  /** Public: the browser needs it to subscribe. Null means push is off on this server. */
  @Get('public-key')
  @ApiOperation({ summary: 'VAPID public key for PushManager.subscribe()' })
  publicKey() {
    return { publicKey: this.push.publicKey };
  }

  @Post('subscriptions')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Turn on push for this browser (idempotent; moves it to this account)' })
  subscribe(@CurrentUser() user: JwtUser, @Body() dto: SubscribeDto, @Headers('user-agent') ua?: string) {
    return this.push.subscribe(user.id, { endpoint: dto.endpoint, ...dto.keys }, ua);
  }

  // POST, not DELETE: DELETE bodies get dropped by some proxies.
  @Post('subscriptions/remove')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Turn off push for this browser' })
  unsubscribe(@CurrentUser() user: JwtUser, @Body() dto: UnsubscribeDto) {
    return this.push.unsubscribe(user.id, dto.endpoint);
  }
}
