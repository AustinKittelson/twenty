import { Module } from '@nestjs/common';

import { CalendarModule } from 'src/modules/calendar/calendar.module';
import { ConnectedAccountModule } from 'src/modules/connected-account/connected-account.module';
import { DomainEnrichmentModule } from 'src/modules/domain-enrichment/domain-enrichment.module';
import { FavoriteFolderModule } from 'src/modules/favorite-folder/favorite-folder.module';
import { FavoriteModule } from 'src/modules/favorite/favorite.module';
import { MessagingModule } from 'src/modules/messaging/messaging.module';
import { WorkflowModule } from 'src/modules/workflow/workflow.module';

@Module({
  imports: [
    MessagingModule,
    CalendarModule,
    ConnectedAccountModule,
    DomainEnrichmentModule,
    WorkflowModule,
    FavoriteFolderModule,
    FavoriteModule,
  ],
  providers: [],
  exports: [],
})
export class ModulesModule {}
