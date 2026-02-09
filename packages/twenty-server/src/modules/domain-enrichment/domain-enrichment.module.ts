import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { WorkspaceEntity } from 'src/engine/core-modules/workspace/workspace.entity';
import { DomainEnrichmentResolver } from 'src/modules/domain-enrichment/resolvers/domain-enrichment.resolver';
import { DomainComparisonWorkspaceService } from 'src/modules/domain-enrichment/workspace-services/domain-comparison.workspace-service';
import { DomainScraperWorkspaceService } from 'src/modules/domain-enrichment/workspace-services/domain-scraper.workspace-service';
import { DomainScrapeJob } from 'src/modules/domain-enrichment/jobs/domain-scrape.job';
import { DomainEnrichmentCronJob } from 'src/modules/domain-enrichment/crons/jobs/domain-enrichment.cron.job';

@Module({
  imports: [TypeOrmModule.forFeature([WorkspaceEntity])],
  providers: [
    DomainScraperWorkspaceService,
    DomainComparisonWorkspaceService,
    DomainEnrichmentResolver,
    DomainScrapeJob,
    DomainEnrichmentCronJob,
  ],
  exports: [DomainScraperWorkspaceService, DomainComparisonWorkspaceService],
})
export class DomainEnrichmentModule {}
