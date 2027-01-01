import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SettingsService } from './settings.service';

// Settings anyone may read, signed in or not. Add only what is already public:
// the UTME date is announced by JAMB and shown on the home page.
@ApiTags('public')
@Controller('public')
export class PublicSettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get('utme-date')
  @ApiOperation({ summary: 'Start date of the next UTME (null until announced)' })
  getUtmeDate() {
    return this.settingsService.getUtmeDate();
  }

  @Get('school-prices')
  @ApiOperation({ summary: 'Yearly school prices and the WhatsApp number to ask, for the /schools page' })
  async getSchoolPrices() {
    const [{ bands }, { whatsappNumber }] = await Promise.all([
      this.settingsService.getSchoolPrices(),
      this.settingsService.getPaymentDetails(),
    ]);
    return { bands, whatsappNumber }; // never the bank details
  }
}
