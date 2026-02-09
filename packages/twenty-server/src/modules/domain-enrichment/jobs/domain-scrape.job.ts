import { Logger, Scope } from '@nestjs/common';

import { Process } from 'src/engine/core-modules/message-queue/decorators/process.decorator';
import { Processor } from 'src/engine/core-modules/message-queue/decorators/processor.decorator';
import { MessageQueue } from 'src/engine/core-modules/message-queue/message-queue.constants';
import { GlobalWorkspaceOrmManager } from 'src/engine/twenty-orm/global-workspace-datasource/global-workspace-orm.manager';
import { buildSystemAuthContext } from 'src/engine/twenty-orm/utils/build-system-auth-context.util';
import { DomainComparisonWorkspaceService } from 'src/modules/domain-enrichment/workspace-services/domain-comparison.workspace-service';
import { DomainScraperWorkspaceService } from 'src/modules/domain-enrichment/workspace-services/domain-scraper.workspace-service';

export const DOMAIN_SCRAPE_JOB_NAME = 'domain-scrape';

export type DomainScrapeJobData = {
  workspaceId: string;
  companyId: string;
  domain: string;
};

@Processor({
  queueName: MessageQueue.workflowQueue,
  scope: Scope.REQUEST,
})
export class DomainScrapeJob {
  private readonly logger = new Logger(DomainScrapeJob.name);

  constructor(
    private readonly domainScraperWorkspaceService: DomainScraperWorkspaceService,
    private readonly domainComparisonWorkspaceService: DomainComparisonWorkspaceService,
    private readonly globalWorkspaceOrmManager: GlobalWorkspaceOrmManager,
  ) {}

  @Process(DOMAIN_SCRAPE_JOB_NAME)
  async handle(data: DomainScrapeJobData): Promise<void> {
    const { workspaceId, companyId, domain } = data;

    this.logger.log(`Scraping domain ${domain} for company ${companyId}`);

    const authContext = buildSystemAuthContext(workspaceId);

    await this.globalWorkspaceOrmManager.executeInWorkspaceContext(
      async () => {
        // Step 1: Scrape the domain
        const scrapeResult =
          await this.domainScraperWorkspaceService.scrapeDomain(domain);

        // Step 2: Get previous snapshot for comparison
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

        // Step 3: Compare with previous snapshot
        const comparison =
          this.domainComparisonWorkspaceService.compareSnapshots(
            previousSnapshot,
            scrapeResult,
          );

        const quarter =
          this.domainComparisonWorkspaceService.computeQuarterLabel(new Date());

        // Step 4: Create new DomainSnapshot record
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

        // Step 5: Update company domainStatus fields
        const companyRepository =
          await this.globalWorkspaceOrmManager.getRepository(
            workspaceId,
            'company',
            { shouldBypassPermissionChecks: true },
          );

        const domainStatus =
          this.domainComparisonWorkspaceService.computeDomainStatus(
            scrapeResult,
          );

        // Get all snapshots for health score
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

        // Step 6: Handle parent domain detection (create DomainRelationship)
        if (scrapeResult.parentDomainDetected) {
          await this.handleParentDomainDetection(
            workspaceId,
            companyId,
            domain,
            scrapeResult.parentDomainDetected,
            scrapeResult,
          );
        }

        this.logger.log(
          `Completed scrape for ${domain}: status=${domainStatus}, health=${healthScore}`,
        );
      },
      authContext,
    );
  }

  private async handleParentDomainDetection(
    workspaceId: string,
    childCompanyId: string,
    childDomain: string,
    parentDomain: string,
    scrapeResult: { httpStatus: number | null },
  ): Promise<void> {
    // Find company with matching parent domain
    const companyRepository =
      await this.globalWorkspaceOrmManager.getRepository(
        workspaceId,
        'company',
        { shouldBypassPermissionChecks: true },
      );

    // Search for company with this domain
    // Twenty stores domainName as a LINKS composite field with primaryLinkUrl
    const parentCompanies = await companyRepository
      .createQueryBuilder('company')
      .where(
        "company.\"domainNamePrimaryLinkUrl\" LIKE :domain",
        { domain: `%${parentDomain}%` },
      )
      .getMany();

    if (parentCompanies.length === 0) {
      this.logger.log(
        `No parent company found for domain ${parentDomain} (redirected from ${childDomain})`,
      );

      return;
    }

    const parentCompanyId = parentCompanies[0].id;

    // Skip self-references
    if (parentCompanyId === childCompanyId) {
      return;
    }

    const domainRelationshipRepository =
      await this.globalWorkspaceOrmManager.getRepository(
        workspaceId,
        'domainRelationship',
        { shouldBypassPermissionChecks: true },
      );

    // Check if relationship already exists
    const existingRelationship = await domainRelationshipRepository.findOne({
      where: {
        childCompanyId,
        parentCompanyId,
      },
    });

    if (existingRelationship) {
      // Update lastConfirmedAt
      await domainRelationshipRepository.update(existingRelationship.id, {
        lastConfirmedAt: new Date().toISOString(),
        isActive: true,
      });
    } else {
      // Create new relationship
      const redirectType =
        scrapeResult.httpStatus === 301 ? 'REDIRECT_PERMANENT' : 'REDIRECT';

      await domainRelationshipRepository.save({
        name: `${childDomain} -> ${parentDomain}`,
        childCompanyId,
        parentCompanyId,
        relationshipType: redirectType,
        discoveredAt: new Date().toISOString(),
        lastConfirmedAt: new Date().toISOString(),
        isActive: true,
        discoveredVia: `${scrapeResult.httpStatus} redirect from ${childDomain} to ${parentDomain}`,
        childDomain,
        parentDomain,
      });

      this.logger.log(
        `Created domain relationship: ${childDomain} -> ${parentDomain}`,
      );
    }
  }
}
