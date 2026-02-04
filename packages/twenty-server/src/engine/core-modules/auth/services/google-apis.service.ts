import { Injectable } from '@nestjs/common';

import { ConnectedAccountProvider } from 'twenty-shared/types';
import { v4 } from 'uuid';

import {
  AuthException,
  AuthExceptionCode,
} from 'src/engine/core-modules/auth/auth.exception';
import { CreateCalendarChannelService } from 'src/engine/core-modules/auth/services/create-calendar-channel.service';
import { CreateConnectedAccountService } from 'src/engine/core-modules/auth/services/create-connected-account.service';
import { CreateMessageChannelService } from 'src/engine/core-modules/auth/services/create-message-channel.service';
import { GoogleAPIScopesService } from 'src/engine/core-modules/auth/services/google-apis-scopes';
import {
  GoogleApisServiceAvailabilityService,
  type GoogleApisServiceAvailability,
} from 'src/engine/core-modules/auth/services/google-apis-service-availability.service';
import { GoogleChannelSyncService } from 'src/engine/core-modules/auth/services/google-channel-sync.service';
import { UpdateConnectedAccountOnReconnectService } from 'src/engine/core-modules/auth/services/update-connected-account-on-reconnect.service';
import { type WorkspaceEntityManager } from 'src/engine/twenty-orm/entity-manager/workspace-entity-manager';
import { GlobalWorkspaceOrmManager } from 'src/engine/twenty-orm/global-workspace-datasource/global-workspace-orm.manager';
import { buildSystemAuthContext } from 'src/engine/twenty-orm/utils/build-system-auth-context.util';
import { type CalendarChannelVisibility } from 'src/modules/calendar/common/standard-objects/calendar-channel.workspace-entity';
import { AccountsToReconnectService } from 'src/modules/connected-account/services/accounts-to-reconnect.service';
import { type ConnectedAccountWorkspaceEntity } from 'src/modules/connected-account/standard-objects/connected-account.workspace-entity';
import { type MessageChannelVisibility } from 'src/modules/messaging/common/standard-objects/message-channel.workspace-entity';
import { WorkspaceMemberWorkspaceEntity } from 'src/modules/workspace-member/standard-objects/workspace-member.workspace-entity';

type GoogleAccountConnectionInput = {
  handle: string;
  workspaceMemberId: string;
  workspaceId: string;
  accessToken: string;
  refreshToken: string;
  calendarVisibility: CalendarChannelVisibility | undefined;
  messageVisibility: MessageChannelVisibility | undefined;
  skipMessageChannelConfiguration?: boolean;
};

@Injectable()
export class GoogleAPIsService {
  constructor(
    private readonly globalWorkspaceOrmManager: GlobalWorkspaceOrmManager,
    private readonly accountsToReconnectService: AccountsToReconnectService,
    private readonly createMessageChannelService: CreateMessageChannelService,
    private readonly createCalendarChannelService: CreateCalendarChannelService,
    private readonly createConnectedAccountService: CreateConnectedAccountService,
    private readonly updateConnectedAccountOnReconnectService: UpdateConnectedAccountOnReconnectService,
    private readonly googleAPIScopesService: GoogleAPIScopesService,
    private readonly googleApisServiceAvailabilityService: GoogleApisServiceAvailabilityService,
    private readonly googleChannelSyncService: GoogleChannelSyncService,
  ) {}

  async connectGoogleAccount(
    input: GoogleAccountConnectionInput,
  ): Promise<string> {
    const { workspaceId, handle, workspaceMemberId } = input;

    const { scopes, isValid } =
      await this.googleAPIScopesService.getScopesFromGoogleAccessTokenAndCheckIfExpectedScopesArePresent(
        input.accessToken,
      );

    if (!isValid) {
      throw new AuthException(
        'Unable to connect: Please ensure all permissions are granted',
        AuthExceptionCode.INSUFFICIENT_SCOPES,
      );
    }

    const serviceAvailability =
      await this.googleApisServiceAvailabilityService.checkServicesAvailability(
        input.accessToken,
      );

    const authContext = buildSystemAuthContext(workspaceId);

    return this.globalWorkspaceOrmManager.executeInWorkspaceContext(
      async () => {
        const existingAccount = await this.findExistingConnectedAccount(
          workspaceId,
          handle,
          workspaceMemberId,
        );

        if (existingAccount) {
          return this.reconnectExistingAccount(
            input,
            existingAccount,
            scopes,
            serviceAvailability,
          );
        }

        return this.connectNewAccount(input, scopes, serviceAvailability);
      },
      authContext,
    );
  }

  private async findExistingConnectedAccount(
    workspaceId: string,
    handle: string,
    accountOwnerId: string,
  ): Promise<ConnectedAccountWorkspaceEntity | null> {
    const connectedAccountRepository =
      await this.globalWorkspaceOrmManager.getRepository<ConnectedAccountWorkspaceEntity>(
        workspaceId,
        'connectedAccount',
      );

    return connectedAccountRepository.findOne({
      where: { handle, accountOwnerId },
    });
  }

  private async connectNewAccount(
    input: GoogleAccountConnectionInput,
    scopes: string[],
    serviceAvailability: GoogleApisServiceAvailability,
  ): Promise<string> {
    const {
      workspaceId,
      handle,
      workspaceMemberId,
      accessToken,
      refreshToken,
      messageVisibility,
      calendarVisibility,
      skipMessageChannelConfiguration,
    } = input;

    const { isMessagingAvailable, isCalendarAvailable } = serviceAvailability;
    const connectedAccountId = v4();

    const workspaceDataSource =
      await this.globalWorkspaceOrmManager.getGlobalWorkspaceDataSource();

    await workspaceDataSource.transaction(
      async (manager: WorkspaceEntityManager) => {
        await this.createConnectedAccountService.createConnectedAccount({
          workspaceId,
          connectedAccountId,
          handle,
          provider: ConnectedAccountProvider.GOOGLE,
          accessToken,
          refreshToken,
          accountOwnerId: workspaceMemberId,
          scopes,
          manager,
        });

        if (isMessagingAvailable) {
          await this.createMessageChannelService.createMessageChannel({
            workspaceId,
            connectedAccountId,
            handle,
            messageVisibility,
            manager,
            skipMessageChannelConfiguration,
          });
        }

        if (isCalendarAvailable) {
          await this.createCalendarChannelService.createCalendarChannel({
            workspaceId,
            connectedAccountId,
            handle,
            calendarVisibility,
            manager,
            skipMessageChannelConfiguration,
          });
        }
      },
    );

    await this.googleChannelSyncService.scheduleInitialSyncJobs(
      workspaceId,
      connectedAccountId,
      serviceAvailability,
    );

    return connectedAccountId;
  }

  private async reconnectExistingAccount(
    input: GoogleAccountConnectionInput,
    existingAccount: ConnectedAccountWorkspaceEntity,
    scopes: string[],
    serviceAvailability: GoogleApisServiceAvailability,
  ): Promise<string> {
    const { workspaceId, workspaceMemberId, accessToken, refreshToken } = input;
    const connectedAccountId = existingAccount.id;

    const workspaceDataSource =
      await this.globalWorkspaceOrmManager.getGlobalWorkspaceDataSource();

    await workspaceDataSource.transaction(
      async (manager: WorkspaceEntityManager) => {
        await this.updateConnectedAccountOnReconnectService.updateConnectedAccountOnReconnect(
          {
            workspaceId,
            connectedAccountId,
            accessToken,
            refreshToken,
            scopes,
            connectedAccount: existingAccount,
            manager,
          },
        );
      },
    );

    const userId = await this.getUserIdFromWorkspaceMember(
      workspaceId,
      workspaceMemberId,
    );

    await this.accountsToReconnectService.removeAccountToReconnect(
      userId,
      workspaceId,
      connectedAccountId,
    );

    await this.googleChannelSyncService.syncChannelsOnReconnect(
      workspaceId,
      connectedAccountId,
      serviceAvailability,
    );

    return connectedAccountId;
  }

  private async getUserIdFromWorkspaceMember(
    workspaceId: string,
    workspaceMemberId: string,
  ): Promise<string> {
    const workspaceMemberRepository =
      await this.globalWorkspaceOrmManager.getRepository<WorkspaceMemberWorkspaceEntity>(
        workspaceId,
        'workspaceMember',
        { shouldBypassPermissionChecks: true },
      );

    const workspaceMember = await workspaceMemberRepository.findOneOrFail({
      where: { id: workspaceMemberId },
    });

    return workspaceMember.userId;
  }
}
