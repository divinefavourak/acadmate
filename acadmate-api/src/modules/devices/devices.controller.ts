import { Body, Controller, Delete, Get, Headers, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Transform } from 'class-transformer';
import { IsIn, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser, JwtUser } from '../../common/decorators/current-user.decorator';
import { DevicesService } from './devices.service';

// Codes last 10 minutes, so this is far too slow to guess one.
const CODE_TRIES = { default: { limit: 10, ttl: 60_000 } };
const Trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

class StartLinkDto {
  @Trim() @IsString() @IsNotEmpty() @MaxLength(60) deviceName!: string;
  @IsIn(['windows', 'android']) platform!: string;
  @IsOptional() @Trim() @IsString() @MaxLength(20) appVersion?: string;
}

class PollLinkDto {
  @IsString() @IsNotEmpty() @MaxLength(100) secret!: string;
}

class LinkCodeDto {
  @IsString() @IsNotEmpty() @MaxLength(20) code!: string;
}

/** Called by a student's phone or PC app. */
@ApiTags('app')
@Controller('app')
export class AppDevicesController {
  constructor(private readonly devices: DevicesService) {}

  @Post('link/start')
  @Throttle(CODE_TRIES)
  start(@Body() dto: StartLinkDto) {
    return this.devices.start(dto);
  }

  @Post('link/poll')
  @HttpCode(HttpStatus.OK)
  poll(@Body() dto: PollLinkDto) {
    return this.devices.poll(dto.secret);
  }

  /** A fresh pass. The app asks whenever it's online, and at least every 30 days. */
  @Get('pass')
  pass(@Headers('x-device') token?: string) {
    return this.devices.pass(token ?? '');
  }
}

/** The signed-in student's own devices. */
@ApiTags('users')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('users/me/devices')
export class MyDevicesController {
  constructor(private readonly devices: DevicesService) {}

  @Get()
  list(@CurrentUser() user: JwtUser) {
    return this.devices.list(user.id);
  }

  @Post('check-code')
  @Throttle(CODE_TRIES)
  @HttpCode(HttpStatus.OK)
  check(@Body() dto: LinkCodeDto) {
    return this.devices.preview(dto.code);
  }

  @Post()
  @Throttle(CODE_TRIES)
  link(@CurrentUser() user: JwtUser, @Body() dto: LinkCodeDto) {
    return this.devices.link(user.id, dto.code);
  }

  @Delete(':id')
  remove(@CurrentUser() user: JwtUser, @Param('id') id: string) {
    return this.devices.remove(user.id, id);
  }
}
