import { Global, Module } from '@nestjs/common';

import { RelogioService } from './relogio.service';

@Global()
@Module({
  providers: [RelogioService],
  exports: [RelogioService],
})
export class RelogioModule {}
