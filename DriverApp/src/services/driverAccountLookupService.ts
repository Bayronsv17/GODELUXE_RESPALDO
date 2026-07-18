import { client } from './amplifyConfig';

const LIST_PROVIDERS_FOR_PHONE = /* GraphQL */ `
  query ListProvidersForPhone(
    $filter: ModelProviderFilterInput
    $limit: Int
    $nextToken: String
  ) {
    listProviders(filter: $filter, limit: $limit, nextToken: $nextToken) {
      items {
        id
        phone
      }
      nextToken
    }
  }
`;

/**
 * Checks for an application-level driver account before requesting an OTP.
 * A Cognito identity alone is not considered a driver account because an
 * interrupted registration can leave that identity without a Provider row.
 */
export const driverAccountExistsForPhone = async (normalizedPhone: string): Promise<boolean> => {
  const localPhone = normalizedPhone.replace(/^\+52/, '');
  let nextToken: string | null = null;

  do {
    const response: any = await client.graphql({
      query: LIST_PROVIDERS_FOR_PHONE,
      variables: {
        filter: {
          or: [
            { phone: { eq: normalizedPhone } },
            { phone: { eq: localPhone } },
          ],
        },
        limit: 100,
        nextToken,
      },
    });

    const page = response?.data?.listProviders;
    const items = page?.items ?? [];
    if (items.some((item: { id?: string | null }) => Boolean(item?.id))) return true;

    nextToken = page?.nextToken ?? null;
  } while (nextToken);

  return false;
};
