import { isDefined } from 'twenty-shared/utils';
import { STANDARD_OBJECTS } from 'twenty-shared/metadata';

import { findManyObjectMetadata } from 'test/integration/metadata/suites/object-metadata/utils/find-many-object-metadata.util';

type StandardObjectName = keyof typeof STANDARD_OBJECTS;

const findObjectNameByUniversalIdentifier = (
  objectUniversalIdentifier: string,
): StandardObjectName => {
  for (const [objectName, objectDefinition] of Object.entries(
    STANDARD_OBJECTS,
  )) {
    if (objectDefinition.universalIdentifier === objectUniversalIdentifier) {
      return objectName as StandardObjectName;
    }
  }

  throw new Error(
    `No standard object found for universal identifier ${objectUniversalIdentifier}`,
  );
};

const findFieldNamesByUniversalIdentifiers = (
  objectName: StandardObjectName,
  fieldUniversalIdentifiers: string[],
): Record<string, string> => {
  const universalIdSet = new Set(fieldUniversalIdentifiers);
  const fieldNameToUniversalId: Record<string, string> = {};
  const objectFields = STANDARD_OBJECTS[objectName].fields;

  for (const [fieldName, fieldDefinition] of Object.entries(objectFields)) {
    if (universalIdSet.has(fieldDefinition.universalIdentifier)) {
      fieldNameToUniversalId[fieldName] = fieldDefinition.universalIdentifier;
    }
  }

  return fieldNameToUniversalId;
};

export const temporaryFindManyStandardFieldsByUniversalIdentifier = async ({
  objectUniversalIdentifier,
  fieldUniversalIdentifiers,
}: {
  objectUniversalIdentifier: string;
  fieldUniversalIdentifiers: string[];
}): Promise<Record<string, string>> => {
  const objectName = findObjectNameByUniversalIdentifier(
    objectUniversalIdentifier,
  );

  const fieldNameToUniversalId = findFieldNamesByUniversalIdentifiers(
    objectName,
    fieldUniversalIdentifiers,
  );

  const { objects: allObjects } = await findManyObjectMetadata({
    input: {
      filter: { isCustom: { is: false } },
      paging: { first: 100 },
    },
    gqlFields: 'id nameSingular',
    expectToFail: false,
  });

  const targetObject = allObjects.find(
    (object) => object.nameSingular === objectName,
  );

  if (!isDefined(targetObject)) {
    throw new Error(`Object metadata not found for ${objectName}`);
  }

  const { objects: objectsWithFields } = await findManyObjectMetadata({
    input: {
      filter: { id: { eq: targetObject.id } },
      paging: { first: 1 },
    },
    gqlFields: 'id fieldsList { id name }',
    expectToFail: false,
  });

  const objectWithFields = objectsWithFields[0];

  if (!isDefined(objectWithFields)) {
    throw new Error(
      `Object metadata with fields not found for ${objectName}`,
    );
  }

  const fieldNames = new Set(Object.keys(fieldNameToUniversalId));
  const universalIdToRealId: Record<string, string> = {};

  for (const field of objectWithFields.fieldsList ?? []) {
    const fieldName = field.name as string;

    if (fieldNames.has(fieldName)) {
      const universalId = fieldNameToUniversalId[fieldName];

      universalIdToRealId[universalId] = field.id;
    }
  }

  return universalIdToRealId;
};
