import { Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectDataSource } from '@nestjs/typeorm';

import { type DataSource, type Repository } from 'typeorm';

import { Process } from 'src/engine/core-modules/message-queue/decorators/process.decorator';
import { Processor } from 'src/engine/core-modules/message-queue/decorators/processor.decorator';
import { InjectMessageQueue } from 'src/engine/core-modules/message-queue/decorators/inject-message-queue.decorator';
import { MessageQueue } from 'src/engine/core-modules/message-queue/message-queue.constants';
import { type MessageQueueService } from 'src/engine/core-modules/message-queue/services/message-queue.service';
import { SentryCronMonitor } from 'src/engine/core-modules/cron/sentry-cron-monitor.decorator';
import {
  WorkspaceActivationStatus,
  WorkspaceEntity,
} from 'src/engine/core-modules/workspace/workspace.entity';
import { getWorkspaceSchemaName } from 'src/engine/workspace-datasource/utils/get-workspace-schema-name.util';
import {
  DOMAIN_SCRAPE_JOB_NAME,
  type DomainScrapeJobData,
} from 'src/modules/domain-enrichment/jobs/domain-scrape.job';

// Run on 1st of Jan, Apr, Jul, Oct at 2:00 AM
export const DOMAIN_ENRICHMENT_CRON_PATTERN = '0 2 1 1,4,7,10 *';

@Processor(MessageQueue.cronQueue)
export class DomainEnrichmentCronJob {
  private readonly logger = new Logger(DomainEnrichmentCronJob.name);

  constructor(
    @InjectRepository(WorkspaceEntity)
    private readonly workspaceRepository: Repository<WorkspaceEntity>,
    @InjectMessageQueue(MessageQueue.workflowQueue)
    private readonly messageQueueService: MessageQueueService,
    @InjectDataSource()
    private readonly coreDataSource: DataSource,
  ) {}

  @Process(DomainEnrichmentCronJob.name)
  @SentryCronMonitor(
    DomainEnrichmentCronJob.name,
    DOMAIN_ENRICHMENT_CRON_PATTERN,
  )
  async handle(): Promise<void> {
    this.logger.log('Starting quarterly domain enrichment cron job');

    const activeWorkspaces = await this.workspaceRepository.find({
      where: {
        activationStatus: WorkspaceActivationStatus.ACTIVE,
      },
      select: ['id'],
    });

    let totalQueued = 0;

    for (const workspace of activeWorkspaces) {
      try {
        const schemaName = getWorkspaceSchemaName(workspace.id);

        // Query all companies that have a domain configured
        const companies = await this.coreDataSource.query(
          `SELECT id, "domainNamePrimaryLinkUrl" FROM ${schemaName}."company"
           WHERE "domainNamePrimaryLinkUrl" IS NOT NULL
           AND "domainNamePrimaryLinkUrl" != ''
           AND "deletedAt" IS NULL`,
        );

        this.logger.log(
          `Workspace ${workspace.id}: found ${companies.length} companies with domains`,
        );

        for (const company of companies) {
          const domain = this.extractDomain(
            company.domainNamePrimaryLinkUrl,
          );

          if (!domain) {
            continue;
          }

          await this.messageQueueService.add<DomainScrapeJobData>(
            DOMAIN_SCRAPE_JOB_NAME,
            {
              workspaceId: workspace.id,
              companyId: company.id,
              domain,
            },
            { retryLimit: 2 },
          );

          totalQueued++;
        }
      } catch (error) {
        this.logger.error(
          `Error processing workspace ${workspace.id}: ${error}`,
        );
      }
    }

    this.logger.log(
      `Quarterly domain enrichment complete: queued ${totalQueued} scrape jobs`,
    );
  }

  private extractDomain(url: string | null): string | null {
    if (!url) {
      return null;
    }

    return url
      .replace(/^https?:\/\//, '')
      .replace(/\/.*$/, '')
      .replace(/^www\./, '')
      .trim()
      .toLowerCase();
  }
}
