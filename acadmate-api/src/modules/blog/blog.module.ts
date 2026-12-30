import { Module } from '@nestjs/common';
import { BlogService } from './blog.service';
import { BlogController } from './blog.controller';
import { BlogInteractionsService } from './blog-interactions.service';
import { BlogInteractionsController } from './blog-interactions.controller';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [AuthModule],
  controllers: [BlogController, BlogInteractionsController],
  providers: [BlogService, BlogInteractionsService],
  exports: [BlogService, BlogInteractionsService],
})
export class BlogModule {}
