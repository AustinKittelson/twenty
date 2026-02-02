import { type gmail_v1 as gmailV1 } from 'googleapis';

export const findGmailMessagePartByMimeType = (
  parts: gmailV1.Schema$MessagePart[] | undefined,
  mimeType: string,
): string | undefined => {
  if (!parts) {
    return undefined;
  }

  for (const part of parts) {
    if (part.mimeType === mimeType && part.body?.data) {
      return part.body.data;
    }

    if (part.parts) {
      const nestedResult = findGmailMessagePartByMimeType(part.parts, mimeType);

      if (nestedResult) {
        return nestedResult;
      }
    }
  }

  return undefined;
};
