import { UseGuards, UsePipes } from '@nestjs/common';
import { Args, Mutation, Resolver } from '@nestjs/graphql';

import { UUIDScalarType } from 'src/engine/api/graphql/workspace-schema-builder/graphql-types/scalars';
import { WorkspaceAuthGuard } from 'src/engine/guards/workspace-auth.guard';
import { InjectMessageQueue } from 'src/engine/core-modules/message-queue/decorators/inject-message-queue.decorator';
import { MessageQueue } from 'src/engine/core-modules/message-queue/message-queue.constants';
import { type MessageQueueService } from 'src/engine/core-modules/message-queue/services/message-queue.service';
import { AuthWorkspace } from 'src/engine/decorators/auth/auth-workspace.decorator';
import { type WorkspaceEntity } from 'src/engine/core-modules/workspace/workspace.entity';
import { GlobalWorkspaceOrmManager } from 'src/engine/twenty-orm/global-workspace-datasource/global-workspace-orm.manager';
import { buildSystemAuthContext } from 'src/engine/twenty-orm/utils/build-system-auth-context.util';
import { ResolverValidationPipe } from 'src/engine/core-modules/graphql/pipes/resolver-validation.pipe';
import {
  BulkDomainScrapeResultDTO,
  DomainScrapeResultDTO,
} from 'src/modules/domain-enrichment/dtos/domain-scrape-result.dto';
import {
  DOMAIN_SCRAPE_JOB_NAME,
  type DomainScrapeJobData,
} from 'src/modules/domain-enrichment/jobs/domain-scrape.job';
import { DomainComparisonWorkspaceService } from 'src/modules/domain-enrichment/workspace-services/domain-comparison.workspace-service';
import { DomainScraperWorkspaceService } from 'src/modules/domain-enrichment/workspace-services/domain-scraper.workspace-service';

@Resolver()
@UseGuards(WorkspaceAuthGuard)
@UsePipes(ResolverValidationPipe)
export class DomainEnrichmentResolver {
  constructor(
    private readonly domainScraperWorkspaceService: DomainScraperWorkspaceService,
    private readonly domainComparisonWorkspaceService: DomainComparisonWorkspaceService,
    private readonly globalWorkspaceOrmManager: GlobalWorkspaceOrmManager,
    @InjectMessageQueue(MessageQueue.workflowQueue)
    private readonly messageQueueService: MessageQueueService,
  ) {}

  // Scrape a single company's domain synchronously (for single-record action)
  @Mutation(() => DomainScrapeResultDTO)
  async scrapeCompanyDomain(
    @Args('companyId', { type: () => UUIDScalarType }) companyId: string,
    @AuthWorkspace() workspace: WorkspaceEntity,
  ): Promise<DomainScrapeResultDTO> {
    const workspaceId = workspace.id;
    const authContext = buildSystemAuthContext(workspaceId);

    return this.globalWorkspaceOrmManager.executeInWorkspaceContext(
      async () => {
        // Get company and its domain
        const companyRepository =
          await this.globalWorkspaceOrmManager.getRepository(
            workspaceId,
            'company',
            { shouldBypassPermissionChecks: true },
          );

        const company = await companyRepository.findOne({
          where: { id: companyId },
        });

        if (!company) {
          throw new Error(`Company ${companyId} not found`);
        }

        // Extract domain from the LINKS field
        const domain = this.extractDomainFromCompany(company);

        if (!domain) {
          return {
            companyId,
            domain: '',
            isActive: false,
            httpStatus: null,
            finalUrl: null,
            pageTitle: null,
            parentDomainDetected: null,
            domainStatus: 'UNKNOWN',
            error: 'No domain configured for this company',
          };
        }

        // Scrape the domain
        const scrapeResult =
          await this.domainScraperWorkspaceService.scrapeDomain(domain);

        // Get previous snapshot for comparison
        const domainSnapshotRepository =
          await this.globalWorkspaceOrmManager.getRepository(
            workspaceId,
            'domainSnapshot',
            { shouldBypassPermissionChecks: true },
          );

        const previousSnapshot = await domainSnapshotRepository.findOne({
          where: { domain, companyId },
          order: { createdAt: 'DESC' },
        });

        const comparison =
          this.domainComparisonWorkspaceService.compareSnapshots(
            previousSnapshot,
            scrapeResult,
          );

        const quarter =
          this.domainComparisonWorkspaceService.computeQuarterLabel(new Date());

        // Save snapshot
        await domainSnapshotRepository.save({
          companyId,
          domain,
          scrapedAt: new Date().toISOString(),
          quarter,
          isActive: scrapeResult.isActive,
          httpStatus: scrapeResult.httpStatus,
          finalUrl: scrapeResult.finalUrl,
          redirectChain: JSON.stringify(scrapeResult.redirectChain),
          pageTitle: scrapeResult.pageTitle,
          metaDescription: scrapeResult.metaDescription,
          discoveredName: scrapeResult.discoveredName,
          sslValid: scrapeResult.sslValid,
          sslExpiry: scrapeResult.sslExpiry,
          hasChangedSinceLastScrape: comparison.hasChanged,
          changeDetails: comparison.changeDetails,
          parentDomainDetected: scrapeResult.parentDomainDetected,
        });

        // Update company status
        const domainStatus =
          this.domainComparisonWorkspaceService.computeDomainStatus(
            scrapeResult,
          );

        const allSnapshots = await domainSnapshotRepository.find({
          where: { domain, companyId },
          select: ['isActive', 'sslValid'],
        });

        const healthScore =
          this.domainComparisonWorkspaceService.computeHealthScore(
            allSnapshots,
          );

        await companyRepository.update(companyId, {
          domainStatus,
          domainLastChecked: new Date().toISOString(),
          domainSnapshotCount: allSnapshots.length,
          domainHealthScore: healthScore,
        });

        return {
          companyId,
          domain,
          isActive: scrapeResult.isActive,
          httpStatus: scrapeResult.httpStatus,
          finalUrl: scrapeResult.finalUrl,
          pageTitle: scrapeResult.pageTitle,
          parentDomainDetected: scrapeResult.parentDomainDetected,
          domainStatus,
          error: scrapeResult.error,
        };
      },
      authContext,
    );
  }

  // Queue bulk domain scraping (for multi-select action)
  @Mutation(() => BulkDomainScrapeResultDTO)
  async scrapeCompanyDomains(
    @Args('companyIds', { type: () => [UUIDScalarType] })
    companyIds: string[],
    @AuthWorkspace() workspace: WorkspaceEntity,
  ): Promise<BulkDomainScrapeResultDTO> {
    const workspaceId = workspace.id;
    const authContext = buildSystemAuthContext(workspaceId);

    return this.globalWorkspaceOrmManager.executeInWorkspaceContext(
      async () => {
        const companyRepository =
          await this.globalWorkspaceOrmManager.getRepository(
            workspaceId,
            'company',
            { shouldBypassPermissionChecks: true },
          );

        let queued = 0;

        for (const companyId of companyIds) {
          const company = await companyRepository.findOne({
            where: { id: companyId },
          });

          if (!company) {
            continue;
          }

          const domain = this.extractDomainFromCompany(company);

          if (!domain) {
            continue;
          }

          await this.messageQueueService.add<DomainScrapeJobData>(
            DOMAIN_SCRAPE_JOB_NAME,
            {
              workspaceId,
              companyId,
              domain,
            },
            { retryLimit: 2 },
          );

          queued++;
        }

        return {
          totalCompanies: companyIds.length,
          queued,
          message: `Queued ${queued} domain scrapes. Results will appear on company records.`,
        };
      },
      authContext,
    );
  }

  private extractDomainFromCompany(company: Record<string, unknown>): string | null {
    // Twenty CRM stores domainName as a LINKS composite field
    // In the database, it's stored as domainNamePrimaryLinkUrl
    const primaryLinkUrl = company.domainNamePrimaryLinkUrl as string | null;

    if (!primaryLinkUrl) {
      return null;
    }

    // Strip protocol and path if present
    return primaryLinkUrl
      .replace(/^https?:\/\//, '')
      .replace(/\/.*$/, '')
      .replace(/^www\./, '')
      .trim()
      .toLowerCase();
  }
}
