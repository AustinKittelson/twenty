import { ApiService } from '@/cli/utilities/api/api-service';
import { ConfigService } from '@/cli/utilities/config/config-service';
import { generate } from '@genql/cli';
import chalk from 'chalk';
import * as fs from 'fs-extra';
import { join, resolve } from 'path';

export const GENERATED_FOLDER_NAME = 'generated';

export class ClientService {
  private configService: ConfigService;
  private apiService: ApiService;

  constructor() {
    this.configService = new ConfigService();
    this.apiService = new ApiService();
  }

  async generate(appPath: string): Promise<void> {
    const outputPath = join(appPath, GENERATED_FOLDER_NAME);

    console.log(chalk.blue('📦 Generating Twenty client...'));
    console.log(chalk.gray(`📁 Output Path: ${outputPath}`));
    console.log('');
    const config = await this.configService.getConfig();

    const url = config.apiUrl;
    const token = config.apiKey;

    if (!url || !token) {
      console.log(
        chalk.yellow(
          '⚠️  Skipping Client generation: API URL or token not configured',
        ),
      );
      return;
    }

    console.log(chalk.gray(`API URL: ${url}`));
    console.log(chalk.gray(`Output: ${outputPath}`));

    const getSchemaResponse = await this.apiService.getSchema();

    if (!getSchemaResponse.success) {
      return;
    }

    const { data: schema } = getSchemaResponse;

    const output = resolve(outputPath);

    await generate({
      schema,
      output,
      scalarTypes: {
        DateTime: 'string',
        JSON: 'Record<string, unknown>',
        UUID: 'string',
      },
    });

    await this.injectTwentyClient(output);

    console.log(chalk.green('✓ Client generated successfully!'));
    console.log(chalk.gray(`Generated files at: ${outputPath}`));
  }

  private async injectTwentyClient(output: string) {
    const twentyClientContent = `

// ----------------------------------------------------
// ✨ Typed Twenty client (auto-injected)
// Uses the generic TwentyClient from twenty-sdk with generated types
// ----------------------------------------------------

import {
  TwentyClient as BaseTwentyClient,
  TwentyClientError,
  type TwentyClientOptions,
} from 'twenty-sdk';

// Re-export the error class and options type for convenience
export { TwentyClientError, type TwentyClientOptions };

// Typed client using generated types from this schema
export type TypedTwentyClient = BaseTwentyClient<
  QueryGenqlSelection,
  MutationGenqlSelection,
  FieldsSelection<Query, QueryGenqlSelection>,
  FieldsSelection<Mutation, MutationGenqlSelection>
>;

// Twenty client class that wraps the genql client with full type safety
export default class Twenty extends BaseTwentyClient<
  QueryGenqlSelection,
  MutationGenqlSelection,
  FieldsSelection<Query, QueryGenqlSelection>,
  FieldsSelection<Mutation, MutationGenqlSelection>
> {
  constructor(options?: TwentyClientOptions) {
    // Create the genql client with the options
    const genqlClientOptions: ClientOptions = {
      url: options?.url
        ? (options.url.endsWith('/graphql') ? options.url : \`\${options.url}/graphql\`)
        : \`\${process.env.TWENTY_API_URL}/graphql\`,
      headers: {
        'Content-Type': 'application/json',
        ...(options?.apiKey
          ? { Authorization: \`Bearer \${options.apiKey}\` }
          : process.env.TWENTY_API_KEY
            ? { Authorization: \`Bearer \${process.env.TWENTY_API_KEY}\` }
            : {}),
        ...(options?.headers ?? {}),
      },
    };

    const genqlClient = createClient(genqlClientOptions);

    super(options, genqlClient);
  }
}

// Factory function to create a typed Twenty client
export const createTypedTwentyClient = (options?: TwentyClientOptions): Twenty => {
  return new Twenty(options);
};
`;

    await fs.appendFile(join(output, 'index.ts'), twentyClientContent);
  }
}
