import { Injectable, Logger } from '@nestjs/common';
import * as https from 'https';
import * as tls from 'tls';

// Result of scraping a single domain
export type DomainScrapeResult = {
  domain: string;
  isActive: boolean;
  httpStatus: number | null;
  finalUrl: string | null;
  redirectChain: string[];
  pageTitle: string | null;
  metaDescription: string | null;
  discoveredName: string | null;
  sslValid: boolean | null;
  sslExpiry: string | null;
  parentDomainDetected: string | null;
  error: string | null;
};

@Injectable()
export class DomainScraperWorkspaceService {
  private readonly logger = new Logger(DomainScraperWorkspaceService.name);

  private readonly MAX_REDIRECTS = 10;
  private readonly REQUEST_TIMEOUT_MS = 15000;

  async scrapeDomain(domain: string): Promise<DomainScrapeResult> {
    const result: DomainScrapeResult = {
      domain,
      isActive: false,
      httpStatus: null,
      finalUrl: null,
      redirectChain: [],
      pageTitle: null,
      metaDescription: null,
      discoveredName: null,
      sslValid: null,
      sslExpiry: null,
      parentDomainDetected: null,
      error: null,
    };

    try {
      // Step 1: Follow redirects and get final response
      const httpResult = await this.followRedirects(`https://${domain}`);

      result.httpStatus = httpResult.statusCode;
      result.finalUrl = httpResult.finalUrl;
      result.redirectChain = httpResult.redirectChain;
      result.isActive = httpResult.statusCode >= 200 && httpResult.statusCode < 400;

      // Step 2: Detect parent domain from redirects
      const finalDomain = this.extractDomain(httpResult.finalUrl);

      if (finalDomain && finalDomain !== domain) {
        result.parentDomainDetected = finalDomain;
      }

      // Step 3: Parse HTML for title and meta
      if (httpResult.body) {
        const parsed = this.parseHtml(httpResult.body);

        result.pageTitle = parsed.title;
        result.metaDescription = parsed.metaDescription;
        result.discoveredName = parsed.ogSiteName || parsed.title;
      }

      // Step 4: Check SSL certificate
      const sslResult = await this.checkSsl(domain);

      result.sslValid = sslResult.valid;
      result.sslExpiry = sslResult.expiry;
    } catch (error) {
      result.error =
        error instanceof Error ? error.message : 'Unknown error';
      result.isActive = false;

      this.logger.warn(`Failed to scrape domain ${domain}: ${result.error}`);
    }

    return result;
  }

  private async followRedirects(
    url: string,
  ): Promise<{
    statusCode: number;
    finalUrl: string;
    redirectChain: string[];
    body: string | null;
  }> {
    const redirectChain: string[] = [];
    let currentUrl = url;

    for (let hop = 0; hop < this.MAX_REDIRECTS; hop++) {
      const response = await this.makeRequest(currentUrl);

      redirectChain.push(currentUrl);

      if (
        response.statusCode >= 300 &&
        response.statusCode < 400 &&
        response.location
      ) {
        // Resolve relative redirects
        currentUrl = new URL(response.location, currentUrl).toString();
        continue;
      }

      return {
        statusCode: response.statusCode,
        finalUrl: currentUrl,
        redirectChain,
        body: response.body,
      };
    }

    // Too many redirects
    return {
      statusCode: 0,
      finalUrl: currentUrl,
      redirectChain,
      body: null,
    };
  }

  private makeRequest(
    url: string,
  ): Promise<{
    statusCode: number;
    location: string | null;
    body: string | null;
  }> {
    return new Promise((resolve, reject) => {
      const parsedUrl = new URL(url);
      const protocol = parsedUrl.protocol === 'https:' ? https : require('http');

      const request = protocol.get(
        url,
        {
          timeout: this.REQUEST_TIMEOUT_MS,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (compatible; TwentyCRM DomainEnrichment/1.0)',
            Accept: 'text/html,application/xhtml+xml',
          },
          // Don't follow redirects automatically — we track them ourselves
          maxRedirects: 0,
          followRedirect: false,
        },
        (response: {
          statusCode?: number;
          headers: Record<string, string | string[] | undefined>;
          on: (event: string, handler: (...args: unknown[]) => void) => void;
        }) => {
          const statusCode = response.statusCode ?? 0;

          // For redirects, don't download body
          if (statusCode >= 300 && statusCode < 400) {
            const location = response.headers['location'];

            resolve({
              statusCode,
              location: Array.isArray(location) ? location[0] : location ?? null,
              body: null,
            });

            return;
          }

          // Collect body (limit to 500KB to avoid huge pages)
          const chunks: Buffer[] = [];
          let totalSize = 0;
          const maxSize = 500 * 1024;

          response.on('data', (chunk: Buffer) => {
            totalSize += chunk.length;

            if (totalSize <= maxSize) {
              chunks.push(chunk);
            }
          });

          response.on('end', () => {
            const body = Buffer.concat(chunks).toString('utf-8');

            resolve({
              statusCode,
              location: null,
              body,
            });
          });

          response.on('error', (error: Error) => {
            reject(error);
          });
        },
      );

      request.on('timeout', () => {
        request.destroy();
        reject(new Error(`Request timeout after ${this.REQUEST_TIMEOUT_MS}ms`));
      });

      request.on('error', (error: Error) => {
        // Connection refused, DNS failure, etc.
        resolve({
          statusCode: 0,
          location: null,
          body: null,
        });
      });
    });
  }

  private parseHtml(html: string): {
    title: string | null;
    metaDescription: string | null;
    ogSiteName: string | null;
  } {
    // Extract <title>
    const titleMatch = html.match(/<title[^>]*>([^<]*)<\/title>/i);
    const title = titleMatch ? this.decodeHtmlEntities(titleMatch[1].trim()) : null;

    // Extract <meta name="description">
    const descMatch = html.match(
      /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i,
    );
    const metaDescription = descMatch
      ? this.decodeHtmlEntities(descMatch[1].trim())
      : null;

    // Extract <meta property="og:site_name">
    const ogMatch = html.match(
      /<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']*)["']/i,
    );
    const ogSiteName = ogMatch
      ? this.decodeHtmlEntities(ogMatch[1].trim())
      : null;

    return { title, metaDescription, ogSiteName };
  }

  private decodeHtmlEntities(text: string): string {
    return text
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&#x27;/g, "'")
      .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(parseInt(code)));
  }

  private checkSsl(
    domain: string,
  ): Promise<{ valid: boolean; expiry: string | null }> {
    return new Promise((resolve) => {
      try {
        const socket = tls.connect(
          {
            host: domain,
            port: 443,
            servername: domain,
            timeout: 5000,
          },
          () => {
            const cert = socket.getPeerCertificate();

            if (cert && cert.valid_to) {
              const expiryDate = new Date(cert.valid_to);

              resolve({
                valid: expiryDate > new Date(),
                expiry: expiryDate.toISOString(),
              });
            } else {
              resolve({ valid: false, expiry: null });
            }

            socket.end();
          },
        );

        socket.on('error', () => {
          resolve({ valid: false, expiry: null });
        });

        socket.on('timeout', () => {
          socket.destroy();
          resolve({ valid: false, expiry: null });
        });
      } catch {
        resolve({ valid: false, expiry: null });
      }
    });
  }

  extractDomain(url: string | null): string | null {
    if (!url) {
      return null;
    }

    try {
      const parsed = new URL(url);

      return parsed.hostname.replace(/^www\./, '').toLowerCase();
    } catch {
      return null;
    }
  }

  // Simple string similarity for fuzzy matching company names (Levenshtein-based)
  computeStringSimilarity(stringA: string, stringB: string): number {
    const normalizedA = stringA.toLowerCase().trim();
    const normalizedB = stringB.toLowerCase().trim();

    if (normalizedA === normalizedB) {
      return 1.0;
    }

    const lengthA = normalizedA.length;
    const lengthB = normalizedB.length;

    if (lengthA === 0 || lengthB === 0) {
      return 0;
    }

    // Simple Levenshtein distance
    const matrix: number[][] = [];

    for (let indexI = 0; indexI <= lengthA; indexI++) {
      matrix[indexI] = [indexI];
    }

    for (let indexJ = 0; indexJ <= lengthB; indexJ++) {
      matrix[0][indexJ] = indexJ;
    }

    for (let indexI = 1; indexI <= lengthA; indexI++) {
      for (let indexJ = 1; indexJ <= lengthB; indexJ++) {
        const cost = normalizedA[indexI - 1] === normalizedB[indexJ - 1] ? 0 : 1;

        matrix[indexI][indexJ] = Math.min(
          matrix[indexI - 1][indexJ] + 1,
          matrix[indexI][indexJ - 1] + 1,
          matrix[indexI - 1][indexJ - 1] + cost,
        );
      }
    }

    const maxLength = Math.max(lengthA, lengthB);

    return 1 - matrix[lengthA][lengthB] / maxLength;
  }
}
