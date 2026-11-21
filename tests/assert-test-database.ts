export function assertTestDatabase() {
  if (
    process.env.DUKAAN_TEST_ISOLATION !== '1' ||
    !/^dukaan_test_[a-f0-9]{12}$/.test(process.env.MYSQL_DATABASE || '')
  )
    throw new Error(
      'Database-writing tests require pnpm test:disposable. The application database is never a test target.',
    )
}
