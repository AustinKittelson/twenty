import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';

import { isNonEmptyString } from '@sniptt/guards';
import { Command } from 'nest-commander';
import { STANDARD_OBJECTS } from 'twenty-shared/metadata';
import { FieldMetadataType, FileFolder } from 'twenty-shared/types';
import { extractFolderPathFilenameAndTypeOrThrow } from 'twenty-shared/utils';
import { DataSource, Equal, IsNull, Not, Or, Repository } from 'typeorm';
import { v4 } from 'uuid';

import { ActiveOrSuspendedWorkspacesMigrationCommandRunner } from 'src/database/commands/command-runners/active-or-suspended-workspaces-migration.command-runner';
import { RunOnWorkspaceArgs } from 'src/database/commands/command-runners/workspaces-migration.command-runner';
import { getFlatFieldsFromFlatObjectMetadata } from 'src/engine/api/graphql/workspace-schema-builder/utils/get-flat-fields-for-flat-object-metadata.util';
import { ApplicationEntity } from 'src/engine/core-modules/application/application.entity';
import { FileStorageService } from 'src/engine/core-modules/file-storage/file-storage.service';
import { FileEntity } from 'src/engine/core-modules/file/entities/file.entity';
import { WorkspaceEntity } from 'src/engine/core-modules/workspace/workspace.entity';
import { DataSourceService } from 'src/engine/metadata-modules/data-source/data-source.service';
import { FieldMetadataService } from 'src/engine/metadata-modules/field-metadata/services/field-metadata.service';
import { findFlatEntityByUniversalIdentifier } from 'src/engine/metadata-modules/flat-entity/utils/find-flat-entity-by-universal-identifier.util';
import { FlatFieldMetadata } from 'src/engine/metadata-modules/flat-field-metadata/types/flat-field-metadata.type';
import { type FlatObjectMetadata } from 'src/engine/metadata-modules/flat-object-metadata/types/flat-object-metadata.type';
import { GlobalWorkspaceOrmManager } from 'src/engine/twenty-orm/global-workspace-datasource/global-workspace-orm.manager';
import { WorkspaceCacheService } from 'src/engine/workspace-cache/services/workspace-cache.service';
import { TWENTY_STANDARD_APPLICATION } from 'src/engine/workspace-manager/twenty-standard-application/constants/twenty-standard-applications';
import { AttachmentWorkspaceEntity } from 'src/modules/attachment/standard-objects/attachment.workspace-entity';

@Command({
  name: 'upgrade:1-17:migrate-attachment-files',
  description:
    'Migrate attachment files to file field: copy files and create file records',
})
export class MigrateAttachmentFilesCommand extends ActiveOrSuspendedWorkspacesMigrationCommandRunner {
  constructor(
    @InjectRepository(WorkspaceEntity)
    protected readonly workspaceRepository: Repository<WorkspaceEntity>,
    @InjectRepository(ApplicationEntity)
    private readonly applicationRepository: Repository<ApplicationEntity>,
    protected readonly twentyORMGlobalManager: GlobalWorkspaceOrmManager,
    protected readonly dataSourceService: DataSourceService,
    private readonly fileStorageService: FileStorageService,
    private readonly workspaceCacheService: WorkspaceCacheService,
    private readonly fieldMetadataService: FieldMetadataService,
    @InjectDataSource()
    private readonly coreDataSource: DataSource,
  ) {
    super(workspaceRepository, twentyORMGlobalManager, dataSourceService);
  }

  override async runOnWorkspace({
    workspaceId,
    options,
    dataSource,
  }: RunOnWorkspaceArgs): Promise<void> {
    const isDryRun = options.dryRun || false;

    this.logger.log(
      `${isDryRun ? '[DRY RUN] ' : ''}Starting attachment files migration for workspace ${workspaceId}`,
    );

    if (!dataSource) {
      this.logger.error(
        `Workspace datasource not found for workspace ${workspaceId}`,
      );

      return;
    }

    const attachmentRepository =
      dataSource.getRepository<AttachmentWorkspaceEntity>(
        AttachmentWorkspaceEntity,
      );

    const { flatObjectMetadataMaps, flatFieldMetadataMaps } =
      await this.workspaceCacheService.getOrRecompute(workspaceId, [
        'flatObjectMetadataMaps',
        'flatFieldMetadataMaps',
      ]);

    const attachmentObjectMetadata =
      findFlatEntityByUniversalIdentifier<FlatObjectMetadata>({
        flatEntityMaps: flatObjectMetadataMaps,
        universalIdentifier: STANDARD_OBJECTS.attachment.universalIdentifier,
      });

    if (!attachmentObjectMetadata) {
      this.logger.error(
        `Attachment object metadata not found for workspace ${workspaceId}`,
      );

      return;
    }

    const attachmentFields = getFlatFieldsFromFlatObjectMetadata(
      attachmentObjectMetadata,
      flatFieldMetadataMaps,
    );

    let fileFieldMetadata = attachmentFields.find(
      (field) =>
        field.universalIdentifier ===
        STANDARD_OBJECTS.attachment.fields.file.universalIdentifier,
    ) as FlatFieldMetadata<FieldMetadataType.FILES> | undefined;

    if (!fileFieldMetadata) {
      this.logger.log(
        `File field metadata not found for attachments in workspace ${workspaceId}, creating it`,
      );

      if (!isDryRun) {
        const twentyStandardApplication =
          await this.applicationRepository.findOne({
            where: {
              universalIdentifier:
                TWENTY_STANDARD_APPLICATION.universalIdentifier,
              workspaceId,
            },
          });

        if (!twentyStandardApplication) {
          this.logger.error(
            `Twenty standard application not found for workspace ${workspaceId}`,
          );

          return;
        }

        await this.fieldMetadataService.createOneField({
          createFieldInput: {
            objectMetadataId: attachmentObjectMetadata.id,
            type: FieldMetadataType.FILES,
            name: 'file',
            label: 'File',
            description: 'Attachment file',
            icon: 'IconFileUpload',
            isNullable: true,
            isUIReadOnly: true,
            isSystem: true,
            settings: {
              maxNumberOfValues: 1,
            },
            universalIdentifier:
              STANDARD_OBJECTS.attachment.fields.file.universalIdentifier,
          },
          workspaceId,
          ownerFlatApplication: twentyStandardApplication,
        });

        const { flatFieldMetadataMaps: updatedFlatFieldMetadataMaps } =
          await this.workspaceCacheService.getOrRecompute(workspaceId, [
            'flatFieldMetadataMaps',
          ]);

        const updatedAttachmentFields = getFlatFieldsFromFlatObjectMetadata(
          attachmentObjectMetadata,
          updatedFlatFieldMetadataMaps,
        );

        fileFieldMetadata = updatedAttachmentFields.find(
          (field) =>
            field.universalIdentifier ===
            STANDARD_OBJECTS.attachment.fields.file.universalIdentifier,
        ) as FlatFieldMetadata<FieldMetadataType.FILES> | undefined;

        if (!fileFieldMetadata) {
          this.logger.error(
            `Failed to create file field metadata for workspace ${workspaceId}`,
          );

          return;
        }

        this.logger.log(
          `Created file field metadata for attachments in workspace ${workspaceId}`,
        );
      }
    }

    if (!fileFieldMetadata) {
      this.logger.error(
        `File field metadata not found for attachments in workspace ${workspaceId}`,
      );

      return;
    }

    const attachments = await attachmentRepository.find({
      where: {
        fullPath: Not(IsNull()),
        deletedAt: Not(IsNull()),
        file: Or(IsNull(), Equal([])),
      },
      select: ['id', 'name', 'fullPath'],
    });

    if (attachments.length === 0) {
      this.logger.log(`No attachments to migrate for workspace ${workspaceId}`);

      return;
    }

    this.logger.log(
      `${isDryRun ? '[DRY RUN] Would migrate' : 'Migrating'} ${attachments.length} attachment(s) for workspace ${workspaceId}`,
    );

    if (isDryRun) {
      return;
    }

    const application = await this.applicationRepository.findOne({
      where: {
        id: fileFieldMetadata.applicationId,
        workspaceId,
      },
    });

    if (!application) {
      this.logger.error(
        `Application not found for file field metadata in workspace ${workspaceId}`,
      );

      return;
    }

    for (const attachment of attachments) {
      try {
        if (!isNonEmptyString(attachment.fullPath)) {
          this.logger.warn(
            `Skipping attachment ${attachment.id} - invalid fullPath`,
          );

          continue;
        }

        const sourceFilePath = attachment.fullPath;

        const { type: fileExtension, filename } =
          extractFolderPathFilenameAndTypeOrThrow(sourceFilePath);

        const fileId = v4();

        const newFilename = `${fileId}${isNonEmptyString(fileExtension) ? `.${fileExtension}` : ''}`;

        const targetFolderPath = `${workspaceId}/${application.universalIdentifier}/${FileFolder.FilesField}/${fileFieldMetadata.universalIdentifier}`;

        try {
          await this.fileStorageService.copy({
            from: {
              folderPath: `workspace-${workspaceId}/`,
              filename: sourceFilePath,
            },
            to: {
              folderPath: targetFolderPath,
              filename: newFilename,
            },
          });
        } catch (error) {
          this.logger.warn(
            `File not found for attachment ${attachment.id} at workspace-${workspaceId}/${sourceFilePath}`,
          );

          throw error;
        }

        const fileRepository = this.coreDataSource.getRepository(FileEntity);

        const uploadedFile = await fileRepository.save({
          id: fileId,
          path: `${FileFolder.FilesField}/${fileFieldMetadata.universalIdentifier}/${newFilename}`,
          workspaceId,
          applicationId: application.id,
          size: 0,
          settings: {
            isTemporaryFile: false,
            toDelete: false,
          },
        });

        const fileFieldValue = [
          {
            fileId: uploadedFile.id,
            label: attachment.name || filename,
            extension: fileExtension,
          },
        ];

        await attachmentRepository.update(attachment.id, {
          file: fileFieldValue,
        });

        this.logger.log(
          `Migrated attachment ${attachment.id} (${attachment.name})`,
        );
      } catch (error) {
        this.logger.error(
          `Failed to migrate attachment ${attachment.id}: ${error.message}`,
          error,
        );
      }
    }

    this.logger.log(`Migration completed for workspace ${workspaceId}`);
  }
}
