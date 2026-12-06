import { Global, Module } from '@nestjs/common';
import { CacheService } from './cache.service';
import { SitePagesService } from './site-pages.service';

// @Global makes these injectable everywhere without each module needing
// to explicitly import CacheModule. Only AppModule needs to import it once.
// SitePagesService is the website's page cache, next to the API's own (Redis).
@Global()
@Module({
  providers: [CacheService, SitePagesService],
  exports: [CacheService, SitePagesService],
})
export class CacheModule {}
