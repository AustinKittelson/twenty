import {
  DEFAULT_API_KEY_NAME,
  DEFAULT_API_URL_NAME,
} from 'twenty-shared/application';

import type {
  TwentyClientOptions,
  ResolvedTwentyClientOptions,
} from './twenty-client-options';

// GraphQL error structure returned by the server
export type GraphQLError = {
  message: string;
  locations?: Array<{ line: number; column: number }>;
  path?: Array<string | number>;
  extensions?: Record<string, unknown>;
};

// Custom error class for GraphQL errors
export class TwentyClientError extends Error {
  errors: GraphQLError[];
  data: unknown;

  constructor(errors: GraphQLError[], data?: unknown) {
    const message = errors.map((e) => e.message).join(', ');

    super(message);
    this.errors = errors;
    this.data = data;
    this.name = 'TwentyClientError';
  }
}

// Generic GraphQL client interface that matches genql's Client
export type GenqlClient<
  TQuerySelection = Record<string, unknown>,
  TMutationSelection = Record<string, unknown>,
  TQueryResult = unknown,
  TMutationResult = unknown,
> = {
  query<R extends TQuerySelection>(
    request: R & { __name?: string },
  ): Promise<TQueryResult>;
  mutation<R extends TMutationSelection>(
    request: R & { __name?: string },
  ): Promise<TMutationResult>;
};

// Base TwentyClient class that can be used standalone or with generated types
// TQuerySelection and TMutationSelection are the genql selection types (request shape)
// TQueryResult and TMutationResult are the result types based on selection
export class TwentyClient<
  TQuerySelection = Record<string, unknown>,
  TMutationSelection = Record<string, unknown>,
  TQueryResult = unknown,
  TMutationResult = unknown,
> {
  private options: ResolvedTwentyClientOptions;
  private genqlClient?: GenqlClient<
    TQuerySelection,
    TMutationSelection,
    TQueryResult,
    TMutationResult
  >;

  constructor(
    options?: TwentyClientOptions,
    genqlClient?: GenqlClient<
      TQuerySelection,
      TMutationSelection,
      TQueryResult,
      TMutationResult
    >,
  ) {
    const apiUrl = options?.url ?? process.env[DEFAULT_API_URL_NAME];
    const apiKey = options?.apiKey ?? process.env[DEFAULT_API_KEY_NAME];

    if (!apiUrl) {
      throw new Error(
        `Twenty API URL is required. Set ${DEFAULT_API_URL_NAME} environment variable or pass url option.`,
      );
    }

    this.options = {
      url: apiUrl.endsWith('/graphql') ? apiUrl : `${apiUrl}/graphql`,
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        ...(options?.headers ?? {}),
      },
      fetch: options?.fetch ?? globalThis.fetch,
    };

    this.genqlClient = genqlClient;
  }

  // Raw GraphQL query - works without any type generation
  // Use this for quick prototyping or when you don't need type safety
  async queryRaw<TData = unknown>(
    query: string,
    variables?: Record<string, unknown>,
  ): Promise<TData> {
    return this.executeGraphQL<TData>(query, variables);
  }

  // Raw GraphQL mutation - works without any type generation
  async mutationRaw<TData = unknown>(
    mutation: string,
    variables?: Record<string, unknown>,
  ): Promise<TData> {
    return this.executeGraphQL<TData>(mutation, variables);
  }

  // Typed query using genql declarative syntax
  // Only available when the client is created with a genql client
  query<R extends TQuerySelection>(
    request: R & { __name?: string },
  ): Promise<TQueryResult> {
    if (!this.genqlClient) {
      throw new Error(
        'Typed queries require a generated client. Use queryRaw() for raw GraphQL, or run `twenty app:generate` to generate typed client.',
      );
    }

    return this.genqlClient.query(request);
  }

  // Typed mutation using genql declarative syntax
  // Only available when the client is created with a genql client
  mutation<R extends TMutationSelection>(
    request: R & { __name?: string },
  ): Promise<TMutationResult> {
    if (!this.genqlClient) {
      throw new Error(
        'Typed mutations require a generated client. Use mutationRaw() for raw GraphQL, or run `twenty app:generate` to generate typed client.',
      );
    }

    return this.genqlClient.mutation(request);
  }

  // Upload a file to Twenty
  async uploadFile(
    fileBuffer: Blob | ArrayBuffer | Uint8Array,
    filename: string,
    contentType = 'application/octet-stream',
    fileFolder = 'Attachment',
  ): Promise<{ path: string; token: string }> {
    const form = new FormData();

    form.append(
      'operations',
      JSON.stringify({
        query: `mutation UploadFile($file: Upload!, $fileFolder: FileFolder) {
          uploadFile(file: $file, fileFolder: $fileFolder) { path token }
        }`,
        variables: { file: null, fileFolder },
      }),
    );
    form.append('map', JSON.stringify({ '0': ['variables.file'] }));

    let blob: Blob;

    if (fileBuffer instanceof Blob) {
      blob = fileBuffer;
    } else {
      // ArrayBuffer or Uint8Array - create blob from the raw bytes
      blob = new Blob([fileBuffer as BlobPart], { type: contentType });
    }

    form.append('0', blob, filename);

    const response = await this.options.fetch(this.options.url, {
      method: 'POST',
      headers: {
        Authorization: this.options.headers.Authorization,
      },
      body: form,
    });

    const result = await response.json();

    if (result.errors?.length) {
      throw new TwentyClientError(result.errors, result.data);
    }

    return result.data.uploadFile;
  }

  // Get the API URL (useful for debugging)
  getApiUrl(): string {
    return this.options.url;
  }

  // Execute a raw GraphQL operation
  private async executeGraphQL<TData>(
    query: string,
    variables?: Record<string, unknown>,
  ): Promise<TData> {
    const response = await this.options.fetch(this.options.url, {
      method: 'POST',
      headers: this.options.headers,
      body: JSON.stringify({ query, variables }),
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${await response.text()}`);
    }

    const result = await response.json();

    if (result.errors?.length) {
      throw new TwentyClientError(result.errors, result.data);
    }

    return result.data as TData;
  }
}

// Factory function to create a TwentyClient with a genql client
// This is used by the generated code to create a fully typed client
export const createTwentyClient = <
  TQuerySelection = Record<string, unknown>,
  TMutationSelection = Record<string, unknown>,
  TQueryResult = unknown,
  TMutationResult = unknown,
>(
  options?: TwentyClientOptions,
  genqlClient?: GenqlClient<
    TQuerySelection,
    TMutationSelection,
    TQueryResult,
    TMutationResult
  >,
): TwentyClient<
  TQuerySelection,
  TMutationSelection,
  TQueryResult,
  TMutationResult
> => {
  return new TwentyClient(options, genqlClient);
};
