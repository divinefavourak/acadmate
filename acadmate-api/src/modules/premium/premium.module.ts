import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { SettingsModule } from '../settings/settings.module';
import { PremiumService } from './premium.service';

// Yearly Premium: adding, revoking and ending a student's time, and the emails about it.
@Module({
  imports: [AuthModule, SettingsModule],
  providers: [PremiumService],
  exports: [PremiumService],
})
export class PremiumModule {}
