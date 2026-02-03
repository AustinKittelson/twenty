import { Injectable } from '@nestjs/common';

import createDOMPurify from 'dompurify';
import { convert } from 'html-to-text';
import { JSDOM } from 'jsdom';
import * as planer from 'planer';
import { safeDecodeURIComponent } from 'twenty-shared/utils';

export type MessageBodyContent = {
  text?: string;
  html?: string;
};

@Injectable()
export class MessageTextExtractorService {
  private readonly jsdomInstance: JSDOM;
  private readonly purify: ReturnType<typeof createDOMPurify>;

  constructor() {
    this.jsdomInstance = new JSDOM('');
    this.purify = createDOMPurify(this.jsdomInstance.window);
  }

  extractTextWithoutReplyQuotations(content: MessageBodyContent): string {
    if (content.text) {
      const extractedText = planer.extractFrom(content.text, 'text/plain');

      return safeDecodeURIComponent(extractedText);
    }

    if (content.html) {
      const sanitizedHtml = this.purify.sanitize(content.html);

      const cleanedHtml = planer.extractFromHtml(
        sanitizedHtml,
        this.jsdomInstance.window.document,
      );

      const text = convert(cleanedHtml, {
        wordwrap: false,
        preserveNewlines: true,
      }).trim();

      const processedText = text.replace(/\u00A0/g, ' ');

      return safeDecodeURIComponent(processedText);
    }

    return '';
  }
}
