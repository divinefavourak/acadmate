import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags, PartialType } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Transform } from 'class-transformer';
import { IsDateString, IsInt, IsNotEmpty, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, JwtUser } from '../../common/decorators/current-user.decorator';
import { LicencesService } from './licences.service';

const Trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

class IssueLicenceDto {
  @Trim() @IsString() @IsNotEmpty() @MaxLength(150) school!: string;
  @IsInt() @Min(1) @Max(2000) computers!: number;
  @IsOptional() @Trim() @IsString() @MaxLength(100) contactName?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(30) contactPhone?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(300) note?: string;
}

class UpdateLicenceDto extends PartialType(IssueLicenceDto) {}

class RenewLicenceDto {
  /** The end date the admin is looking at. */
  @IsDateString() endsAt!: string;
}

class ActivateLicenceDto {
  @IsString() @MaxLength(60) key!: string;
  @IsString() @Matches(/^[A-Za-z0-9-]{16,64}$/) machineId!: string;
  @IsOptional() @Trim() @IsString() @MaxLength(80) machineName?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(20) appVersion?: string;
}

@ApiTags('admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
@Controller('admin/licences')
export class AdminLicencesController {
  constructor(private readonly licences: LicencesService) {}

  @Get()
  list() {
    return this.licences.list();
  }

  @Post()
  issue(@CurrentUser() admin: JwtUser, @Body() dto: IssueLicenceDto) {
    return this.licences.issue(admin.id, dto);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateLicenceDto) {
    return this.licences.update(id, dto);
  }

  @Post(':id/renew')
  @HttpCode(HttpStatus.OK)
  renew(@Param('id') id: string, @Body() dto: RenewLicenceDto) {
    return this.licences.renew(id, new Date(dto.endsAt));
  }

  @Post(':id/revoke')
  @HttpCode(HttpStatus.OK)
  revoke(@Param('id') id: string) {
    return this.licences.setRevoked(id, true);
  }

  @Post(':id/restore')
  @HttpCode(HttpStatus.OK)
  restore(@Param('id') id: string) {
    return this.licences.setRevoked(id, false);
  }

  @Post(':id/release')
  @HttpCode(HttpStatus.OK)
  release(@Param('id') id: string) {
    return this.licences.release(id);
  }
}

/** Called by the school's main PC. The licence key is the credential. */
@ApiTags('app')
@Controller('app/licences')
export class AppLicencesController {
  constructor(private readonly licences: LicencesService) {}

  @Post('activate')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  activate(@Body() dto: ActivateLicenceDto) {
    const { key, ...pc } = dto;
    return this.licences.activate(key, pc);
  }
}
