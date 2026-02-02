import { type gmail_v1 as gmailV1 } from 'googleapis';

import { type MessageBodyContent } from 'src/modules/messaging/common/services/message-text-extractor.service';
import { findGmailMessagePartByMimeType } from 'src/modules/messaging/message-import-manager/drivers/gmail/utils/find-gmail-message-part-by-mime-type.util';

export const getBodyData = (
  message: gmailV1.Schema$Message,
): MessageBodyContent => {
  const payload = message.payload;

  if (payload?.mimeType === 'text/plain' && payload?.body?.data) {
    return { text: Buffer.from(payload.body.data, 'base64').toString() };
  }

  if (payload?.mimeType === 'text/html' && payload?.body?.data) {
    return { html: Buffer.from(payload.body.data, 'base64').toString() };
  }

  const parts = payload?.parts;

  const textData = findGmailMessagePartByMimeType(parts, 'text/plain');

  if (textData) {
    return { text: Buffer.from(textData, 'base64').toString() };
  }

  const htmlData = findGmailMessagePartByMimeType(parts, 'text/html');

  if (htmlData) {
    return { html: Buffer.from(htmlData, 'base64').toString() };
  }

  return {};
};
