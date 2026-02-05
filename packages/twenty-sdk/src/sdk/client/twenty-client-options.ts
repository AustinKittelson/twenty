// Options for configuring the TwentyClient
export type TwentyClientOptions = {
  // The Twenty API URL (defaults to TWENTY_API_URL env var)
  url?: string;
  // The API key for authentication (defaults to TWENTY_API_KEY env var)
  apiKey?: string;
  // Additional headers to include in requests
  headers?: Record<string, string>;
  // Custom fetch implementation (for environments without global fetch)
  fetch?: typeof fetch;
};

// Internal resolved options after merging defaults
export type ResolvedTwentyClientOptions = {
  url: string;
  headers: Record<string, string>;
  fetch: typeof fetch;
};
