import { MessageTextExtractorService } from 'src/modules/messaging/common/services/message-text-extractor.service';

describe('MessageTextExtractorService', () => {
  let service: MessageTextExtractorService;

  beforeEach(() => {
    service = new MessageTextExtractorService();
  });

  describe('extractTextWithoutReplyQuotations', () => {
    it('should extract text from plain text emails with reply quotations', () => {
      const content = {
        text: `Hi John,

Thank you for contacting Developer Support, this is Erica again. I hope you are having a good day.

I understand that you are unable to contact finance. Despite your account being expired, you should still be able to contact our finance team.

Follow the link below the link for contacting our finance team.

https://idmsa.apple.com/IDMSWebAuth/signin.html?path=/contact/finance/

Best Regards,

Erica
Developer Support

>On Mar 26, 2025 at 6:59 PM, zef<john@gmail.com> wrote:
>
>Just bumping this incase you missed my last message
>
>On Thu, Mar 20, 2025 at 5:50 AM zef <john@gmail.com> wrote:
>
>> About that I can't contact the finance department
`,
      };

      const result = service.extractTextWithoutReplyQuotations(content);

      expect(result).toBe(`Hi John,

Thank you for contacting Developer Support, this is Erica again. I hope you are having a good day.

I understand that you are unable to contact finance. Despite your account being expired, you should still be able to contact our finance team.

Follow the link below the link for contacting our finance team.

https://idmsa.apple.com/IDMSWebAuth/signin.html?path=/contact/finance/

Best Regards,

Erica
Developer Support`);
    });

    it('should extract text from HTML-only emails', () => {
      const content = {
        html: `<html><body><p>Hello World</p><p>This is a test email.</p></body></html>`,
      };

      const result = service.extractTextWithoutReplyQuotations(content);

      expect(result).toContain('Hello World');
      expect(result).toContain('This is a test email.');
    });

    it('should handle HTML email with reply quotations', () => {
      const content = {
        html: `<div>just a follow up</div><br><div class="gmail_quote">
        <br>
        <div dir="ltr">
          On Aug 18 2025, at 4:06 pm, neo@example.com wrote:
          <br>
        </div>
        <blockquote class="gmail_quote" style="margin:0 0 0 .8ex;border-left:1px #ccc solid;padding-left:1ex">
           <div>Original message content</div>
        </blockquote>
      </div>`,
      };

      const result = service.extractTextWithoutReplyQuotations(content);

      expect(result).toBe('just a follow up');
    });

    it('should return empty string when no text or html content', () => {
      const content = {};

      const result = service.extractTextWithoutReplyQuotations(content);

      expect(result).toBe('');
    });

    it('should prefer text over html when both are available', () => {
      const content = {
        text: 'Plain text content\n\nOn 2023-01-01, user@example.com wrote:\n> Reply',
        html: '<html><body><p>HTML content</p></body></html>',
      };

      const result = service.extractTextWithoutReplyQuotations(content);

      expect(result).toBe('Plain text content');
    });

    it('should handle FedEx-style HTML notification emails', () => {
      const content = {
        html: `<!DOCTYPE html>
<html>
<head>
<title>FedEx Shipment Notification</title>
</head>
<body>
<table>
<tr><td><h1>FedEx</h1></td></tr>
<tr><td>
<p>Your shipment is on its way!</p>
<p>Tracking Number: 123456789012</p>
<p>Estimated Delivery: Monday, February 3</p>
</td></tr>
</table>
</body>
</html>`,
      };

      const result = service.extractTextWithoutReplyQuotations(content);

      expect(result.toLowerCase()).toContain('fedex');
      expect(result).toContain('Your shipment is on its way!');
      expect(result).toContain('Tracking Number: 123456789012');
      expect(result).toContain('Estimated Delivery: Monday, February 3');
    });

    it('should convert HTML entities and special characters', () => {
      const content = {
        html: `<html><body><p>Hello&nbsp;World</p><p>Special chars: &amp; &lt; &gt;</p></body></html>`,
      };

      const result = service.extractTextWithoutReplyQuotations(content);

      expect(result).toContain('Hello World');
      expect(result).toContain('&');
      expect(result).toContain('<');
      expect(result).toContain('>');
    });

    it('should preserve newlines in HTML email', () => {
      const content = {
        html: `<html><body>
<div>Hi Sarah,</div>
<div><br></div>
<div>I wanted to quickly follow up regarding the Q3 marketing campaign results.</div>
<div>We've seen a 14% increase in engagement compared to last quarter.</div>
<div><br></div>
<div>Best regards,</div>
<div>John</div>
</body></html>`,
      };

      const result = service.extractTextWithoutReplyQuotations(content);

      expect(result).toContain('Hi Sarah,');
      expect(result).toContain('Best regards,');
      expect(result).toContain('John');
    });

    it('should sanitize malicious HTML content', () => {
      const content = {
        html: `<html><body>
<p>Hello World</p>
<script>alert('malicious')</script>
<p onclick="alert('click')">Click me</p>
</body></html>`,
      };

      const result = service.extractTextWithoutReplyQuotations(content);

      expect(result).toContain('Hello World');
      expect(result).toContain('Click me');
      expect(result).not.toContain('script');
      expect(result).not.toContain('alert');
    });
  });
});
