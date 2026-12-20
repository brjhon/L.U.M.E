import { Module } from '@nestjs/common';
import { AdminCatalogController } from './admin-catalog.controller';
import { AdminCatalogService } from './admin-catalog.service';
import { AdminTokenGuard } from './admin-token.guard';

/** Cadastro e moderação pela equipe LUME (Sprint 2). */
@Module({
  controllers: [AdminCatalogController],
  providers: [AdminCatalogService, AdminTokenGuard],
})
export class AdminModule {}
