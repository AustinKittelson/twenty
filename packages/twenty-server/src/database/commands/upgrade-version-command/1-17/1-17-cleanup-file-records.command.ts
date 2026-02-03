import { Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

import { Command } from 'nest-commander';
import { In, Repository } from 'typeorm';

import { ActiveOrSuspendedWorkspacesMigrationCommandRunner } from 'src/database/commands/command-runners/active-or-suspended-workspaces-migration.command-runner';
import { RunOnWorkspaceArgs } from 'src/database/commands/command-runners/workspaces-migration.command-runner';
import { ApplicationEntity } from 'src/engine/core-modules/application/application.entity';
import { FileEntity } from 'src/engine/core-modules/file/entities/file.entity';
import { WorkspaceEntity } from 'src/engine/core-modules/workspace/workspace.entity';
import { DataSourceService } from 'src/engine/metadata-modules/data-source/data-source.service';
import { GlobalWorkspaceOrmManager } from 'src/engine/twenty-orm/global-workspace-datasource/global-workspace-orm.manager';

@Command({
  name: 'upgrade:cleanup-file-records',
  description:
    'Cleanup file records: fix invalid applicationId references and remove duplicates (same workspaceId + applicationId + path)',
})
export class CleanupFileRecordsCommand extends ActiveOrSuspendedWorkspacesMigrationCommandRunner {
  protected readonly logger = new Logger(CleanupFileRecordsCommand.name);

  constructor(
    @InjectRepository(WorkspaceEntity)
    protected readonly workspaceRepository: Repository<WorkspaceEntity>,
    @InjectRepository(FileEntity)
    private readonly fileRepository: Repository<FileEntity>,
    @InjectRepository(ApplicationEntity)
    private readonly applicationRepository: Repository<ApplicationEntity>,
    protected readonly twentyORMGlobalManager: GlobalWorkspaceOrmManager,
    protected readonly dataSourceService: DataSourceService,
  ) {
    super(workspaceRepository, twentyORMGlobalManager, dataSourceService);
  }

  override async runOnWorkspace({
    workspaceId,
    options,
  }: RunOnWorkspaceArgs): Promise<void> {
    const isDryRun = options.dryRun || false;

    this.logger.log(
      `${isDryRun ? '[DRY RUN] ' : ''}Starting cleanup of file records for workspace ${workspaceId}`,
    );

    await this.fixInvalidApplicationIds(workspaceId, isDryRun);

    await this.removeDuplicates(workspaceId, isDryRun);

    this.logger.log(
      `${isDryRun ? '[DRY RUN] ' : ''}Completed cleanup of file records for workspace ${workspaceId}`,
    );
  }

  private async fixInvalidApplicationIds(
    workspaceId: string,
    isDryRun: boolean,
  ): Promise<void> {
    this.logger.log(`Fetching files for workspace ${workspaceId}...`);

    const files = await this.fileRepository.find({
      where: { workspaceId },
      order: { createdAt: 'DESC' },
      withDeleted: true,
    });

    this.logger.log(
      `Found ${files.length} file(s) for workspace ${workspaceId}`,
    );

    const validApplications = await this.applicationRepository.find({
      where: { workspaceId },
      select: ['id'],
    });

    this.logger.log(
      `Found ${validApplications.length} valid application(s) for workspace ${workspaceId}`,
    );

    const validIdSet = new Set(validApplications.map((app) => app.id));

    const filesToFix = files.filter(
      (file) =>
        file.applicationId !== null && !validIdSet.has(file.applicationId),
    );

    if (filesToFix.length === 0) {
      this.logger.log(
        `No files with invalid applicationId found for workspace ${workspaceId}`,
      );

      return;
    }

    this.logger.log(
      `${isDryRun ? '[DRY RUN] Would fix' : 'Fixing'} ${filesToFix.length} file(s) with invalid applicationId for workspace ${workspaceId}`,
    );

    if (!isDryRun) {
      const idsToFix = filesToFix.map((file) => file.id);

      await this.fileRepository.update(
        { id: In(idsToFix) },
        { applicationId: null as unknown as string },
      );

      this.logger.log(
        `Successfully set applicationId to NULL for ${filesToFix.length} file(s)`,
      );
    }
  }

  private async removeDuplicates(
    workspaceId: string,
    isDryRun: boolean,
  ): Promise<void> {
    this.logger.log(
      `Fetching files for duplicate detection in workspace ${workspaceId}...`,
    );

    const files = await this.fileRepository.find({
      where: { workspaceId },
      order: { createdAt: 'DESC' },
      withDeleted: true,
    });

    this.logger.log(
      `Found ${files.length} file(s) for duplicate detection in workspace ${workspaceId}`,
    );

    const filesByKey = new Map<string, FileEntity[]>();

    for (const file of files) {
      const key = `${file.workspaceId}|${file.applicationId ?? 'null'}|${file.path}`;
      const existing = filesByKey.get(key) ?? [];

      existing.push(file);
      filesByKey.set(key, existing);
    }

    const duplicateGroups = Array.from(filesByKey.entries()).filter(
      ([, groupFiles]) => groupFiles.length > 1,
    );

    if (duplicateGroups.length === 0) {
      this.logger.log(
        `No duplicate file records found for workspace ${workspaceId}`,
      );

      return;
    }

    this.logger.log(
      `${isDryRun ? '[DRY RUN] ' : ''}Found ${duplicateGroups.length} duplicate group(s) for workspace ${workspaceId}`,
    );

    let totalDeleted = 0;

    for (const [, groupFiles] of duplicateGroups) {
      const filesToDelete = groupFiles.slice(1);

      if (filesToDelete.length === 0) {
        continue;
      }

      this.logger.log(
        `${isDryRun ? '[DRY RUN] Would delete' : 'Deleting'} ${filesToDelete.length} duplicate(s) for path: ${groupFiles[0].path}`,
      );

      if (!isDryRun) {
        const idsToDelete = filesToDelete.map((file) => file.id);

        await this.fileRepository.delete(idsToDelete);
        totalDeleted += filesToDelete.length;
      }
    }

    this.logger.log(
      `${isDryRun ? '[DRY RUN] Would have deleted' : 'Successfully deleted'} ${totalDeleted} duplicate file record(s)`,
    );
  }
}
