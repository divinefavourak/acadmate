import { Module } from '@nestjs/common';
import { BlogService } from './blog.service';
import { BlogController } from './blog.controller';
import { BlogInteractionsService } from './blog-interactions.service';
import { BlogInteractionsController } from './blog-interactions.controller';
import { BlogReportsService } from './blog-reports.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [AuthModule, NotificationsModule],
  controllers: [BlogController, BlogInteractionsController],
  providers: [BlogService, BlogInteractionsService, BlogReportsService],
  exports: [BlogService, BlogInteractionsService, BlogReportsService],
})
export class BlogModule {}
