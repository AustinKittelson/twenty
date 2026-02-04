import { Injectable } from '@nestjs/common';

import { type GoogleApisServiceAvailability } from 'src/engine/core-modules/auth/services/google-apis-service-availability.service';
import { InjectMessageQueue } from 'src/engine/core-modules/message-queue/decorators/message-queue.decorator';
import { MessageQueue } from 'src/engine/core-modules/message-queue/message-queue.constants';
import { MessageQueueService } from 'src/engine/core-modules/message-queue/services/message-queue.service';
import { GlobalWorkspaceOrmManager } from 'src/engine/twenty-orm/global-workspace-datasource/global-workspace-orm.manager';
import {
  CalendarEventListFetchJob,
  type CalendarEventListFetchJobData,
} from 'src/modules/calendar/calendar-event-import-manager/jobs/calendar-event-list-fetch.job';
import { CalendarChannelSyncStatusService } from 'src/modules/calendar/common/services/calendar-channel-sync-status.service';
import {
  CalendarChannelSyncStage,
  type CalendarChannelWorkspaceEntity,
} from 'src/modules/calendar/common/standard-objects/calendar-channel.workspace-entity';
import { MessageChannelSyncStatusService } from 'src/modules/messaging/common/services/message-channel-sync-status.service';
import {
  MessageChannelSyncStage,
  MessageChannelSyncStatus,
  type MessageChannelWorkspaceEntity,
} from 'src/modules/messaging/common/standard-objects/message-channel.workspace-entity';
import {
  MessagingMessageListFetchJob,
  type MessagingMessageListFetchJobData,
} from 'src/modules/messaging/message-import-manager/jobs/messaging-message-list-fetch.job';

@Injectable()
export class GoogleChannelSyncService {
  constructor(
    private readonly globalWorkspaceOrmManager: GlobalWorkspaceOrmManager,
    @InjectMessageQueue(MessageQueue.messagingQueue)
    private readonly messageQueueService: MessageQueueService,
    @InjectMessageQueue(MessageQueue.calendarQueue)
    private readonly calendarQueueService: MessageQueueService,
    private readonly messagingChannelSyncStatusService: MessageChannelSyncStatusService,
    private readonly calendarChannelSyncStatusService: CalendarChannelSyncStatusService,
  ) {}

  async scheduleInitialSyncJobs(
    workspaceId: string,
    connectedAccountId: string,
    serviceAvailability: GoogleApisServiceAvailability,
  ): Promise<void> {
    const { isMessagingAvailable, isCalendarAvailable } = serviceAvailability;

    if (isMessagingAvailable) {
      const messageChannels = await this.getMessageChannels(
        workspaceId,
        connectedAccountId,
      );

      await this.queueMessagingSyncJobs(workspaceId, messageChannels);
    }

    if (isCalendarAvailable) {
      const calendarChannels = await this.getCalendarChannels(
        workspaceId,
        connectedAccountId,
      );

      await this.queueCalendarSyncJobs(workspaceId, calendarChannels);
    }
  }

  async syncChannelsOnReconnect(
    workspaceId: string,
    connectedAccountId: string,
    serviceAvailability: GoogleApisServiceAvailability,
  ): Promise<void> {
    const { isMessagingAvailable, isCalendarAvailable } = serviceAvailability;

    const messageChannels = await this.getMessageChannels(
      workspaceId,
      connectedAccountId,
    );
    const calendarChannels = await this.getCalendarChannels(
      workspaceId,
      connectedAccountId,
    );

    const messageChannelIds = messageChannels.map((channel) => channel.id);
    const calendarChannelIds = calendarChannels.map((channel) => channel.id);

    if (isMessagingAvailable) {
      await this.messagingChannelSyncStatusService.resetAndMarkAsMessagesListFetchPending(
        messageChannelIds,
        workspaceId,
      );
      await this.queueMessagingSyncJobs(workspaceId, messageChannels);
    } else {
      await this.messagingChannelSyncStatusService.markAsFailed(
        messageChannelIds,
        workspaceId,
        MessageChannelSyncStatus.FAILED_INSUFFICIENT_PERMISSIONS,
      );
    }

    if (isCalendarAvailable) {
      await this.calendarChannelSyncStatusService.resetAndMarkAsCalendarEventListFetchPending(
        calendarChannelIds,
        workspaceId,
      );
      await this.queueCalendarSyncJobs(workspaceId, calendarChannels);
    } else {
      await this.calendarChannelSyncStatusService.markAsFailedInsufficientPermissionsAndFlushCalendarEventsToImport(
        calendarChannelIds,
        workspaceId,
      );
    }
  }

  private async getMessageChannels(
    workspaceId: string,
    connectedAccountId: string,
  ): Promise<MessageChannelWorkspaceEntity[]> {
    const repository =
      await this.globalWorkspaceOrmManager.getRepository<MessageChannelWorkspaceEntity>(
        workspaceId,
        'messageChannel',
      );

    return repository.find({ where: { connectedAccountId } });
  }

  private async getCalendarChannels(
    workspaceId: string,
    connectedAccountId: string,
  ): Promise<CalendarChannelWorkspaceEntity[]> {
    const repository =
      await this.globalWorkspaceOrmManager.getRepository<CalendarChannelWorkspaceEntity>(
        workspaceId,
        'calendarChannel',
      );

    return repository.find({ where: { connectedAccountId } });
  }

  private async queueMessagingSyncJobs(
    workspaceId: string,
    messageChannels: MessageChannelWorkspaceEntity[],
  ): Promise<void> {
    for (const channel of messageChannels) {
      if (channel.syncStage !== MessageChannelSyncStage.PENDING_CONFIGURATION) {
        await this.messageQueueService.add<MessagingMessageListFetchJobData>(
          MessagingMessageListFetchJob.name,
          { workspaceId, messageChannelId: channel.id },
        );
      }
    }
  }

  private async queueCalendarSyncJobs(
    workspaceId: string,
    calendarChannels: CalendarChannelWorkspaceEntity[],
  ): Promise<void> {
    for (const channel of calendarChannels) {
      if (
        channel.syncStage !== CalendarChannelSyncStage.PENDING_CONFIGURATION
      ) {
        await this.calendarQueueService.add<CalendarEventListFetchJobData>(
          CalendarEventListFetchJob.name,
          { workspaceId, calendarChannelId: channel.id },
        );
      }
    }
  }
}
