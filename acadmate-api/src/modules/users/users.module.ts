import { Module } from '@nestjs/common';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { QuotaModule } from '../quota/quota.module';
import { PremiumModule } from '../premium/premium.module';

@Module({
  imports: [QuotaModule, PremiumModule],
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
