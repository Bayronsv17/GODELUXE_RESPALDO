/**
 * Reads available drivers from the canonical Car table consumed by AppSync.
 */
export function createNearbyRepository(_config, repository) {
  return {
    async listNearbyDrivers(query) {
      return repository.listActiveCars(query);
    },
  };
}
