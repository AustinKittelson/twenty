import { findGmailMessagePartByMimeType } from 'src/modules/messaging/message-import-manager/drivers/gmail/utils/find-gmail-message-part-by-mime-type.util';

describe('findGmailMessagePartByMimeType', () => {
  it('returns undefined when parts is undefined', () => {
    const result = findGmailMessagePartByMimeType(undefined, 'text/plain');

    expect(result).toBeUndefined();
  });

  it('returns undefined when parts array is empty', () => {
    const result = findGmailMessagePartByMimeType([], 'text/plain');

    expect(result).toBeUndefined();
  });

  it('finds text/plain part at top level', () => {
    const parts = [
      { mimeType: 'text/plain', body: { data: 'SGVsbG8gV29ybGQ=' } },
    ];

    const result = findGmailMessagePartByMimeType(parts, 'text/plain');

    expect(result).toBe('SGVsbG8gV29ybGQ=');
  });

  it('finds text/html part at top level', () => {
    const parts = [
      { mimeType: 'text/html', body: { data: 'PGh0bWw+PC9odG1sPg==' } },
    ];

    const result = findGmailMessagePartByMimeType(parts, 'text/html');

    expect(result).toBe('PGh0bWw+PC9odG1sPg==');
  });

  it('returns undefined when mime type not found', () => {
    const parts = [
      { mimeType: 'text/html', body: { data: 'PGh0bWw+PC9odG1sPg==' } },
    ];

    const result = findGmailMessagePartByMimeType(parts, 'text/plain');

    expect(result).toBeUndefined();
  });

  it('finds part in nested multipart/alternative structure', () => {
    const parts = [
      {
        mimeType: 'multipart/alternative',
        parts: [
          { mimeType: 'text/plain', body: { data: 'cGxhaW4gdGV4dA==' } },
          { mimeType: 'text/html', body: { data: 'PGh0bWw+PC9odG1sPg==' } },
        ],
      },
    ];

    const result = findGmailMessagePartByMimeType(parts, 'text/plain');

    expect(result).toBe('cGxhaW4gdGV4dA==');
  });

  it('finds part in deeply nested structure', () => {
    const parts = [
      {
        mimeType: 'multipart/mixed',
        parts: [
          {
            mimeType: 'multipart/alternative',
            parts: [
              {
                mimeType: 'text/plain',
                body: { data: 'ZGVlcGx5IG5lc3RlZA==' },
              },
            ],
          },
        ],
      },
    ];

    const result = findGmailMessagePartByMimeType(parts, 'text/plain');

    expect(result).toBe('ZGVlcGx5IG5lc3RlZA==');
  });

  it('returns first matching part when multiple exist', () => {
    const parts = [
      { mimeType: 'text/plain', body: { data: 'Zmlyc3Q=' } },
      { mimeType: 'text/plain', body: { data: 'c2Vjb25k' } },
    ];

    const result = findGmailMessagePartByMimeType(parts, 'text/plain');

    expect(result).toBe('Zmlyc3Q=');
  });

  it('skips parts without body data', () => {
    const parts = [
      { mimeType: 'text/plain', body: {} },
      { mimeType: 'text/plain', body: { data: 'd2l0aCBkYXRh' } },
    ];

    const result = findGmailMessagePartByMimeType(parts, 'text/plain');

    expect(result).toBe('d2l0aCBkYXRh');
  });

  it('skips parts without body', () => {
    const parts = [
      { mimeType: 'text/plain' },
      { mimeType: 'text/plain', body: { data: 'd2l0aCBib2R5' } },
    ];

    const result = findGmailMessagePartByMimeType(parts, 'text/plain');

    expect(result).toBe('d2l0aCBib2R5');
  });
});
