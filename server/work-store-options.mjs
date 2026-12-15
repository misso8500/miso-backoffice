// Options for the API's work store (see createSqliteWorkStore). Empty in production. A test entry
// fills it before importing api.mjs, e.g. tests/fixtures/staff-year-roster-api.mjs sets a fake
// staff Drive reader so UI tests never reach Google Drive.
export const workStoreOptions = {};
