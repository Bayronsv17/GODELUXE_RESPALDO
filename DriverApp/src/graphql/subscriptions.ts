export const onUpdateProviderByUserId = /* GraphQL */ `
  subscription OnUpdateProvider($filter: ModelSubscriptionProviderFilterInput) {
    onUpdateProvider(filter: $filter) {
      id status statusIndex userId rejectionReason updatedAt
    }
  }
`;
