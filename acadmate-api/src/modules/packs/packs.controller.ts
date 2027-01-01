import { CanActivate, Controller, ExecutionContext, Get, Header, HttpCode, HttpStatus, Injectable, Param, Post, StreamableFile, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { LicencesService } from '../licences/licences.service';
import { PacksService } from './packs.service';

/** The main PC sends its signed licence file in the X-Licence header. */
@Injectable()
export class LicenceGuard implements CanActivate {
  constructor(private readonly licences: LicencesService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const header = context.switchToHttp().getRequest<Request>().headers['x-licence'];
    await this.licences.checkAccess(typeof header === 'string' ? header : undefined);
    return true;
  }
}

@ApiTags('app')
@UseGuards(LicenceGuard)
@Controller('app/packs')
export class AppPacksController {
  constructor(private readonly packs: PacksService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  manifest() {
    return this.packs.manifest();
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  async download(@Param('id') id: string) {
    const data = await this.packs.file(id);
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
