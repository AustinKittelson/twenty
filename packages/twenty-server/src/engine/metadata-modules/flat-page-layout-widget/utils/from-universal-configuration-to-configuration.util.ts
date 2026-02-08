const renameUniversalIdentifierKeysToIdKeys = (
  obj: Record<string, unknown>,
): Record<string, unknown> => {
  const result: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(obj)) {
    const normalizedKey = key.endsWith('UniversalIdentifier')
      ? key.replace(/UniversalIdentifier$/, 'Id')
      : key;

    result[normalizedKey] =
      typeof value === 'object' && value !== null && !Array.isArray(value)
        ? renameUniversalIdentifierKeysToIdKeys(
            value as Record<string, unknown>,
          )
        : value;
  }

  return result;
};

export const fromUniversalConfigurationToConfiguration = (
  universalConfiguration: Record<string, unknown>,
): Record<string, unknown> => {
  return renameUniversalIdentifierKeysToIdKeys(universalConfiguration);
};
