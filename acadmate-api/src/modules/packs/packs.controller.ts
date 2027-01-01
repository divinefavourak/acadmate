import { CanActivate, Controller, ExecutionContext, Get, Header, HttpCode, HttpStatus, Injectable, Param, Post, Req, StreamableFile, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { PackKind } from '@prisma/client';
import type { Request } from 'express';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { DevicesService, hasPremium } from '../devices/devices.service';
import { LicencesService } from '../licences/licences.service';
import { PacksService } from './packs.service';

type PackRequest = Request & { packKind: PackKind };

/** A school's main PC sends its licence in X-Licence; a student's app sends its token in X-Device. */
@Injectable()
export class PackGuard implements CanActivate {
  constructor(
    private readonly licences: LicencesService,
    private readonly devices: DevicesService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<PackRequest>();
    const token = req.headers['x-device'];
    if (typeof token === 'string') {
      const device = await this.devices.find(token);
      req.packKind = hasPremium(device.user) ? 'FULL' : 'SAMPLE';
    } else {
      const licence = req.headers['x-licence'];
      await this.licences.checkAccess(typeof licence === 'string' ? licence : undefined);
      req.packKind = 'FULL';
    }
    return true;
  }
}

@ApiTags('app')
@UseGuards(PackGuard)
@Controller('app/packs')
export class AppPacksController {
  constructor(private readonly packs: PacksService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  manifest(@Req() req: PackRequest) {
    return this.packs.manifest(req.packKind);
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  async download(@Req() req: PackRequest, @Param('id') id: string) {
    const data = await this.packs.file(id, req.packKind);
    return new StreamableFile(data, { type: 'application/octet-stream', length: data.length });
  }
}

@ApiTags('admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
@Controller('admin/packs')
export class AdminPacksController {
  constructor(private readonly packs: PacksService) {}

  @Get()
  status() {
    return this.packs.status();
  }

  @Post('build')
  @HttpCode(HttpStatus.ACCEPTED)
  build() {
    return this.packs.start();
  }
}
