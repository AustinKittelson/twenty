import { Injectable, Logger } from '@nestjs/common';

import { type ImapFlow, type ListResponse } from 'imapflow';

import { StandardFolder } from 'src/modules/messaging/message-import-manager/drivers/types/standard-folder';
import { getStandardFolderByRegex } from 'src/modules/messaging/message-import-manager/drivers/utils/get-standard-folder-by-regex';

type DraftsFolderResult = {
  name: string;
  path: string;
} | null;

// Service to find or create the drafts folder using IMAP special-use flags
//
// Uses IMAP special-use extension (RFC 6154) to identify the drafts folder
// by looking for the \Drafts flag. Falls back to regex-based detection,
// then to creating the folder if neither approach finds it.
@Injectable()
export class ImapFindDraftsFolderService {
  private readonly logger = new Logger(ImapFindDraftsFolderService.name);

  public async findOrCreateDraftsFolder(
    client: ImapFlow,
  ): Promise<DraftsFolderResult> {
    try {
      const list = await client.list();

      const specialUseDraftsFolder = this.findDraftsFolderBySpecialUse(list);

      if (specialUseDraftsFolder) {
        return specialUseDraftsFolder;
      }

      const regexDraftsFolder = this.findDraftsFolderByRegex(list);

      if (regexDraftsFolder) {
        return regexDraftsFolder;
      }

      return await this.createDraftsFolder(client);
    } catch (error) {
      this.logger.error(`Error finding drafts folder: ${error.message}`);

      return null;
    }
  }

  private findDraftsFolderBySpecialUse(
    list: ListResponse[],
  ): DraftsFolderResult {
    for (const folder of list) {
      if (folder.specialUse && folder.specialUse.includes('\\Drafts')) {
        this.logger.log(
          `Found drafts folder via special-use flag: ${folder.path}`,
        );

        return {
          name: folder.name,
          path: folder.path,
        };
      }
    }

    return null;
  }

  private findDraftsFolderByRegex(list: ListResponse[]): DraftsFolderResult {
    for (const folder of list) {
      if (getStandardFolderByRegex(folder.name) === StandardFolder.DRAFTS) {
        this.logger.log(
          `Found drafts folder via pattern match: ${folder.path}`,
        );

        return {
          name: folder.name,
          path: folder.path,
        };
      }
    }

    return null;
  }

  private async createDraftsFolder(
    client: ImapFlow,
  ): Promise<DraftsFolderResult> {
    try {
      await client.mailboxCreate('Drafts');

      this.logger.log('Created drafts folder: Drafts');

      return {
        name: 'Drafts',
        path: 'Drafts',
      };
    } catch (error) {
      this.logger.error(`Failed to create drafts folder: ${error.message}`);

      return null;
    }
  }
}
