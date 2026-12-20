-- Vyavora PostgreSQL 17 dual-role initialization
-- Runs once on fresh container volume creation as superuser/owner (vyavora_migrator)

-- Create unprivileged runtime application role (MUST NEVER bypass RLS)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vyavora_app') THEN
    CREATE ROLE vyavora_app WITH
      LOGIN
      PASSWORD 'vyavora_app_dev_pass'
      NOSUPERUSER
      NOBYPASSRLS
      NOCREATEDB
      NOCREATEROLE
      NOINHERIT;
  END IF;
END
$$;

-- Create pgcrypto / uuid extension in primary DB
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Grant basic schema access in primary DB
GRANT CONNECT ON DATABASE vyavora TO vyavora_app;
GRANT USAGE ON SCHEMA public TO vyavora_app;

ALTER DEFAULT PRIVILEGES FOR ROLE vyavora_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO vyavora_app;
ALTER DEFAULT PRIVILEGES FOR ROLE vyavora_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO vyavora_app;
ALTER DEFAULT PRIVILEGES FOR ROLE vyavora_migrator IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO vyavora_app;

-- Create dedicated E2E test database
SELECT 'CREATE DATABASE vyavora_test OWNER vyavora_migrator'
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'vyavora_test')\gexec

\connect vyavora_test

CREATE EXTENSION IF NOT EXISTS pgcrypto;
GRANT CONNECT ON DATABASE vyavora_test TO vyavora_app;
GRANT USAGE ON SCHEMA public TO vyavora_app;

ALTER DEFAULT PRIVILEGES FOR ROLE vyavora_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO vyavora_app;
ALTER DEFAULT PRIVILEGES FOR ROLE vyavora_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO vyavora_app;
ALTER DEFAULT PRIVILEGES FOR ROLE vyavora_migrator IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO vyavora_app;
