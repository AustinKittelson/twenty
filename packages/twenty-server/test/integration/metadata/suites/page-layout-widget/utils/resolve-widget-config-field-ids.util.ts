import { isDefined } from 'twenty-shared/utils';

export const resolveWidgetConfigFieldIds = <T>(
  config: T,
  universalIdToRealIdMap: Record<string, string>,
): T => {
  if (typeof config !== 'object' || config === null) {
    return config;
  }

  const result = { ...config } as Record<string, unknown>;

  for (const key of Object.keys(result)) {
    if (
      key.endsWith('FieldMetadataId') &&
      typeof result[key] === 'string'
    ) {
      const realId = universalIdToRealIdMap[result[key] as string];

      if (isDefined(realId)) {
        result[key] = realId;
      }
    }
  }

  return result as T;
};
