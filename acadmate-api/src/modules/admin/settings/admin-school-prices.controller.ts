import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsInt, Max, Min, ValidateNested } from 'class-validator';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { MAX_SCHOOL_BANDS, SettingsService } from '../../settings/settings.service';

class SchoolPriceBandDto {
  @IsInt() @Min(1) @Max(5000) upTo!: number;
  @IsInt() @Min(1) @Max(100_000_000) priceNaira!: number;
}

class SchoolPricesDto {
  @IsArray() @ArrayMaxSize(MAX_SCHOOL_BANDS) @ValidateNested({ each: true }) @Type(() => SchoolPriceBandDto)
  bands!: SchoolPriceBandDto[];
}

@ApiTags('admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
@Controller('admin/settings/school-prices')
export class AdminSchoolPricesController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  @ApiOperation({ summary: 'Get what schools pay, by number of computers' })
  get() {
    return this.settings.getSchoolPrices();
  }

  @Put()
  @ApiOperation({ summary: 'Replace what schools pay, by number of computers' })
  set(@Body() dto: SchoolPricesDto) {
    return this.settings.setSchoolPrices(dto.bands);
  }
}
