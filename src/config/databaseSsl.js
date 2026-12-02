function getDatabaseSslOptions() {
  if (process.env.DB_SSL !== 'true') {
    return undefined;
  }

  const ca = process.env.DB_SSL_CA?.replace(/\\n/g, '\n').trim();
  return {
    ...(ca ? { ca } : {}),
    rejectUnauthorized: true,
  };
}

module.exports = getDatabaseSslOptions;
