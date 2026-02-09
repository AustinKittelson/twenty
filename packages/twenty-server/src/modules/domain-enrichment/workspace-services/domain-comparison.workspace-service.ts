import { Injectable, Logger } from '@nestjs/common';

import { type DomainScrapeResult } from 'src/modules/domain-enrichment/workspace-services/domain-scraper.workspace-service';

export type SnapshotComparison = {
  hasChanged: boolean;
  changeDetails: string;
};

type SnapshotRecord = {
  isActive: boolean;
  httpStatus: number | null;
  finalUrl: string | null;
  pageTitle: string | null;
  metaDescription: string | null;
  discoveredName: string | null;
  sslValid: boolean | null;
  parentDomainDetected: string | null;
};

@Injectable()
export class DomainComparisonWorkspaceService {
  private readonly logger = new Logger(DomainComparisonWorkspaceService.name);

  compareSnapshots(
    previousSnapshot: SnapshotRecord | null,
    currentResult: DomainScrapeResult,
  ): SnapshotComparison {
    if (!previousSnapshot) {
      return {
        hasChanged: false,
        changeDetails: 'First snapshot - no previous data to compare',
      };
    }

    const changes: string[] = [];

    // Check active status change
    if (previousSnapshot.isActive !== currentResult.isActive) {
      const statusChange = currentResult.isActive
        ? 'Domain came back online'
        : 'Domain went offline';

      changes.push(statusChange);
    }

    // Check HTTP status change
    if (previousSnapshot.httpStatus !== currentResult.httpStatus) {
      changes.push(
        `HTTP status: ${previousSnapshot.httpStatus} -> ${currentResult.httpStatus}`,
      );
    }

    // Check redirect destination change
    if (previousSnapshot.finalUrl !== currentResult.finalUrl) {
      changes.push(
        `Final URL changed: ${previousSnapshot.finalUrl || 'none'} -> ${currentResult.finalUrl || 'none'}`,
      );
    }

    // Check page title change
    if (previousSnapshot.pageTitle !== currentResult.pageTitle) {
      changes.push('Page title changed');
    }

    // Check SSL status change
    if (previousSnapshot.sslValid !== currentResult.sslValid) {
      const sslChange = currentResult.sslValid
        ? 'SSL certificate became valid'
        : 'SSL certificate became invalid';

      changes.push(sslChange);
    }

    // Check parent domain detection
    if (
      previousSnapshot.parentDomainDetected !==
      currentResult.parentDomainDetected
    ) {
      if (currentResult.parentDomainDetected) {
        changes.push(
          `New redirect to parent: ${currentResult.parentDomainDetected}`,
        );
      } else {
        changes.push('No longer redirecting to parent domain');
      }
    }

    return {
      hasChanged: changes.length > 0,
      changeDetails:
        changes.length > 0 ? changes.join('; ') : 'No changes detected',
    };
  }

  computeHealthScore(
    snapshots: Array<{ isActive: boolean; sslValid: boolean | null }>,
  ): number {
    if (snapshots.length === 0) {
      return 0;
    }

    let score = 100;

    // Penalize for inactive snapshots (-20 per inactive)
    const inactiveCount = snapshots.filter(
      (snapshot) => !snapshot.isActive,
    ).length;

    score -= (inactiveCount / snapshots.length) * 40;

    // Penalize for invalid SSL (-15 if latest has invalid SSL)
    const latestSnapshot = snapshots[snapshots.length - 1];

    if (latestSnapshot.sslValid === false) {
      score -= 15;
    }

    // Bonus for consistent uptime (+10 if all snapshots active)
    if (inactiveCount === 0 && snapshots.length >= 2) {
      score = Math.min(100, score + 10);
    }

    // Current status weight (latest snapshot matters most)
    if (!latestSnapshot.isActive) {
      score -= 30;
    }

    return Math.max(0, Math.min(100, Math.round(score)));
  }

  computeQuarterLabel(date: Date): string {
    const year = date.getFullYear();
    const quarter = Math.ceil((date.getMonth() + 1) / 3);

    return `${year}-Q${quarter}`;
  }

  computeDomainStatus(
    scrapeResult: DomainScrapeResult,
  ): 'ACTIVE' | 'INACTIVE' | 'REDIRECTS' | 'UNKNOWN' {
    if (!scrapeResult.isActive) {
      return scrapeResult.httpStatus === null ? 'UNKNOWN' : 'INACTIVE';
    }

    if (scrapeResult.parentDomainDetected) {
      return 'REDIRECTS';
    }

    return 'ACTIVE';
  }
}
