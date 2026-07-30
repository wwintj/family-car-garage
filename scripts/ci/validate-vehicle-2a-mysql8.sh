#!/usr/bin/env bash
set -Eeuo pipefail

BASELINE_COMMIT="34b1c74abac1fde0d5d589995da02cc02f347899"
VEHICLE_MIGRATION="20260730013000_vehicle_2a"
TEMP_ROOT="$(mktemp -d)"
BASELINE_DIR="$TEMP_ROOT/baseline"
DRIFT_OUTPUT="$TEMP_ROOT/drift.txt"
TEST_OUTPUT="$TEMP_ROOT/tests.txt"

cleanup() {
  if [[ -n "${TEMP_ROOT:-}" && -d "$TEMP_ROOT" ]]; then
    rm -rf "$TEMP_ROOT"
  fi
}

trap cleanup EXIT INT TERM

for required_variable in \
  CI_MYSQL_CONTAINER_ID \
  CI_MYSQL_HOST \
  CI_MYSQL_PORT \
  CI_MYSQL_DATABASE \
  CI_MYSQL_USER; do
  if [[ -z "${!required_variable:-}" ]]; then
    printf 'Required CI database setting is missing: %s\n' "$required_variable" >&2
    exit 1
  fi
done

CI_MYSQL_PASSWORD="$(openssl rand -hex 24)"
printf '::add-mask::%s\n' "$CI_MYSQL_PASSWORD"

mysql_root_exec() {
  docker exec \
    -i "$CI_MYSQL_CONTAINER_ID" \
    mysql \
    --protocol=TCP \
    --host=127.0.0.1 \
    --user=root \
    --batch \
    --skip-column-names
}

mysql_root_exec <<SQL
SET GLOBAL log_bin_trust_function_creators = 1;
CREATE DATABASE \`$CI_MYSQL_DATABASE\`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;
CREATE USER '$CI_MYSQL_USER'@'%' IDENTIFIED BY '$CI_MYSQL_PASSWORD';
GRANT ALL PRIVILEGES ON \`$CI_MYSQL_DATABASE\`.* TO '$CI_MYSQL_USER'@'%';
FLUSH PRIVILEGES;
SQL

export DATABASE_URL="mysql://${CI_MYSQL_USER}:${CI_MYSQL_PASSWORD}@${CI_MYSQL_HOST}:${CI_MYSQL_PORT}/${CI_MYSQL_DATABASE}"

mysql_exec() {
  docker exec \
    -e MYSQL_PWD="$CI_MYSQL_PASSWORD" \
    -i "$CI_MYSQL_CONTAINER_ID" \
    mysql \
    --protocol=TCP \
    --host=127.0.0.1 \
    --user="$CI_MYSQL_USER" \
    --database="$CI_MYSQL_DATABASE" \
    --batch \
    --skip-column-names
}

mysql_query() {
  local query="$1"
  printf '%s\n' "$query" | mysql_exec
}

assert_equals() {
  local expected="$1"
  local actual="$2"
  local label="$3"

  if [[ "$actual" != "$expected" ]]; then
    printf 'Validation failed: %s (expected %s, got %s)\n' \
      "$label" "$expected" "$actual" >&2
    exit 1
  fi

  printf 'PASS: %s\n' "$label"
}

assert_contains() {
  local value="$1"
  local expected_fragment="$2"
  local label="$3"

  if [[ "$value" != *"$expected_fragment"* ]]; then
    printf 'Validation failed: %s\n' "$label" >&2
    exit 1
  fi

  printf 'PASS: %s\n' "$label"
}

expect_mysql_failure() {
  local label="$1"
  local query="$2"

  if mysql_query "$query" >/dev/null 2>&1; then
    printf 'Validation failed: %s unexpectedly succeeded\n' "$label" >&2
    exit 1
  fi

  printf 'PASS: %s was rejected\n' "$label"
}

old_table_counts() {
  mysql_query "
    SELECT CONCAT(
      (SELECT COUNT(*) FROM \`User\`), ',',
      (SELECT COUNT(*) FROM \`Session\`), ',',
      (SELECT COUNT(*) FROM \`LoginAttempt\`), ',',
      (SELECT COUNT(*) FROM \`AuditLog\`), ',',
      (SELECT COUNT(*) FROM \`SystemState\`)
    );
  "
}

printf 'MySQL version: %s\n' "$(mysql_query 'SELECT VERSION();')"
printf 'Preparing baseline from commit %s\n' "$BASELINE_COMMIT"

mkdir -p "$BASELINE_DIR"
git archive "$BASELINE_COMMIT" | tar -x -C "$BASELINE_DIR"

test -f "$BASELINE_DIR/prisma/schema.prisma"
test -d "$BASELINE_DIR/prisma/migrations"
test ! -e "$BASELINE_DIR/prisma/migrations/$VEHICLE_MIGRATION"
test ! -e "$BASELINE_DIR/.github/workflows/vehicle-2a-mysql8-validation.yml"
test ! -e "$BASELINE_DIR/scripts/ci/validate-vehicle-2a-mysql8.sh"
test ! -e "$BASELINE_DIR/.env"

baseline_migration_files="$(
  find "$BASELINE_DIR/prisma/migrations" \
    -mindepth 2 \
    -maxdepth 2 \
    -type f \
    -name migration.sql \
    | wc -l \
    | tr -d ' '
)"
assert_equals "2" "$baseline_migration_files" "baseline contains two historical migrations"

printf 'Applying historical migration baseline\n'
pnpm exec prisma migrate deploy \
  --schema "$BASELINE_DIR/prisma/schema.prisma"
pnpm exec prisma migrate status \
  --schema "$BASELINE_DIR/prisma/schema.prisma"

applied_before_vehicle="$(
  mysql_query "
    SELECT COUNT(*)
    FROM \`_prisma_migrations\`
    WHERE \`finished_at\` IS NOT NULL
      AND \`rolled_back_at\` IS NULL;
  "
)"
failed_before_vehicle="$(
  mysql_query "
    SELECT COUNT(*)
    FROM \`_prisma_migrations\`
    WHERE \`finished_at\` IS NULL
       OR \`rolled_back_at\` IS NOT NULL;
  "
)"
vehicle_before_count="$(
  mysql_query "
    SELECT COUNT(*)
    FROM \`_prisma_migrations\`
    WHERE \`migration_name\` = '$VEHICLE_MIGRATION';
  "
)"
vehicle_table_before_count="$(
  mysql_query "
    SELECT COUNT(*)
    FROM information_schema.TABLES
    WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE'
      AND TABLE_NAME IN ('Vehicle', 'VehicleAccess');
  "
)"

assert_equals "2" "$applied_before_vehicle" "historical migrations applied"
assert_equals "0" "$failed_before_vehicle" "historical migrations have no failures"
assert_equals "0" "$vehicle_before_count" "Vehicle 2A is absent from baseline history"
assert_equals "0" "$vehicle_table_before_count" "vehicle tables are absent before Vehicle 2A"

printf 'Writing synthetic baseline rows\n'
mysql_exec <<'SQL'
INSERT INTO `User` (
  `id`, `username`, `displayName`, `passwordHash`, `role`, `status`,
  `mustChangePassword`, `failedLoginCount`, `createdAt`, `updatedAt`
) VALUES
  (
    'ci_super_admin', 'ci_super_admin', 'CI Super Admin',
    'ci-placeholder-password-hash-not-for-authentication',
    'SUPER_ADMIN', 'ACTIVE', false, 0,
    CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
  ),
  (
    'ci_family_admin', 'ci_family_admin', 'CI Family Admin',
    'ci-placeholder-password-hash-not-for-authentication',
    'FAMILY_ADMIN', 'ACTIVE', false, 0,
    CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
  ),
  (
    'ci_member', 'ci_member', 'CI Member',
    'ci-placeholder-password-hash-not-for-authentication',
    'MEMBER', 'DISABLED', false, 0,
    CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
  );

UPDATE `SystemState`
SET
  `superAdminBootstrappedAt` = CURRENT_TIMESTAMP(3),
  `superAdminUserId` = 'ci_super_admin',
  `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE `id` = 'global';

INSERT INTO `Session` (
  `id`, `userId`, `tokenHash`, `expiresAt`, `createdAt`, `lastSeenAt`,
  `ipAddress`, `userAgent`
) VALUES (
  'ci_session', 'ci_super_admin',
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  DATE_ADD(CURRENT_TIMESTAMP(3), INTERVAL 1 DAY),
  CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3), '192.0.2.1', 'CI synthetic agent'
);

INSERT INTO `LoginAttempt` (
  `id`, `userId`, `username`, `success`, `createdAt`
) VALUES (
  'ci_login_attempt', 'ci_super_admin', 'ci_super_admin', true,
  CURRENT_TIMESTAMP(3)
);

INSERT INTO `AuditLog` (
  `id`, `actorUserId`, `action`, `targetType`, `targetId`, `createdAt`
) VALUES (
  'ci_audit_baseline', 'ci_super_admin', 'LOGIN_SUCCESS',
  'Session', 'ci_session', CURRENT_TIMESTAMP(3)
);
SQL

counts_before_vehicle="$(old_table_counts)"
assert_equals "3,1,1,1,1" "$counts_before_vehicle" "synthetic baseline row counts"

printf 'Applying Vehicle 2A migration\n'
pnpm exec prisma migrate deploy --schema prisma/schema.prisma
pnpm exec prisma migrate status --schema prisma/schema.prisma

applied_after_vehicle="$(
  mysql_query "
    SELECT COUNT(*)
    FROM \`_prisma_migrations\`
    WHERE \`finished_at\` IS NOT NULL
      AND \`rolled_back_at\` IS NULL;
  "
)"
failed_after_vehicle="$(
  mysql_query "
    SELECT COUNT(*)
    FROM \`_prisma_migrations\`
    WHERE \`finished_at\` IS NULL
       OR \`rolled_back_at\` IS NOT NULL;
  "
)"
vehicle_after_count="$(
  mysql_query "
    SELECT COUNT(*)
    FROM \`_prisma_migrations\`
    WHERE \`migration_name\` = '$VEHICLE_MIGRATION'
      AND \`finished_at\` IS NOT NULL
      AND \`rolled_back_at\` IS NULL;
  "
)"

assert_equals "3" "$applied_after_vehicle" "Vehicle 2A adds one migration"
assert_equals "0" "$failed_after_vehicle" "migration history has no failures"
assert_equals "1" "$vehicle_after_count" "Vehicle 2A has one successful history row"

counts_after_vehicle="$(old_table_counts)"
assert_equals "$counts_before_vehicle" "$counts_after_vehicle" "old table row counts are preserved"

synthetic_rows_preserved="$(
  mysql_query "
    SELECT CONCAT(
      (SELECT COUNT(*) FROM \`User\`
        WHERE \`id\` IN ('ci_super_admin', 'ci_family_admin', 'ci_member')), ',',
      (SELECT COUNT(*) FROM \`Session\` WHERE \`id\` = 'ci_session'), ',',
      (SELECT COUNT(*) FROM \`LoginAttempt\` WHERE \`id\` = 'ci_login_attempt'), ',',
      (SELECT COUNT(*) FROM \`AuditLog\` WHERE \`id\` = 'ci_audit_baseline'), ',',
      (SELECT COUNT(*) FROM \`SystemState\`
        WHERE \`id\` = 'global' AND \`superAdminUserId\` = 'ci_super_admin')
    );
  "
)"
assert_equals "3,1,1,1,1" "$synthetic_rows_preserved" "synthetic baseline rows remain linked"

printf 'Validating AuditAction enum and immutable triggers\n'
audit_action_type="$(
  mysql_query "
    SELECT COLUMN_TYPE
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE'
      AND TABLE_NAME = 'AuditLog'
      AND COLUMN_NAME = 'action';
  "
)"

for audit_action in \
  LOGIN_SUCCESS \
  LOGIN_FAILED \
  LOGOUT \
  PASSWORD_CHANGED \
  SUPER_ADMIN_BOOTSTRAPPED \
  SESSION_REVOKED \
  USER_CREATED \
  USER_UPDATED \
  USER_STATUS_CHANGED \
  USER_PASSWORD_RESET \
  VEHICLE_CREATED \
  VEHICLE_UPDATED \
  VEHICLE_STATUS_CHANGED \
  VEHICLE_ACCESS_GRANTED \
  VEHICLE_ACCESS_REVOKED; do
  assert_contains "$audit_action_type" "'$audit_action'" "AuditAction contains $audit_action"
done

mysql_exec <<'SQL'
INSERT INTO `AuditLog`
  (`id`, `actorUserId`, `action`, `targetType`, `targetId`, `createdAt`)
VALUES
  (
    'ci_audit_vehicle_created', 'ci_super_admin', 'VEHICLE_CREATED',
    'Vehicle', 'ci_vehicle_audit', CURRENT_TIMESTAMP(3)
  ),
  (
    'ci_audit_vehicle_updated', 'ci_super_admin', 'VEHICLE_UPDATED',
    'Vehicle', 'ci_vehicle_audit', CURRENT_TIMESTAMP(3)
  ),
  (
    'ci_audit_vehicle_status', 'ci_super_admin', 'VEHICLE_STATUS_CHANGED',
    'Vehicle', 'ci_vehicle_audit', CURRENT_TIMESTAMP(3)
  ),
  (
    'ci_audit_access_granted', 'ci_super_admin', 'VEHICLE_ACCESS_GRANTED',
    'VehicleAccess', 'ci_vehicle_audit', CURRENT_TIMESTAMP(3)
  ),
  (
    'ci_audit_access_revoked', 'ci_super_admin', 'VEHICLE_ACCESS_REVOKED',
    'VehicleAccess', 'ci_vehicle_audit', CURRENT_TIMESTAMP(3)
  );
SQL

assert_equals \
  "5" \
  "$(mysql_query "SELECT COUNT(*) FROM \`AuditLog\` WHERE \`id\` LIKE 'ci_audit_vehicle_%' OR \`id\` LIKE 'ci_audit_access_%';")" \
  "all five vehicle AuditAction values are writable"

expect_mysql_failure \
  "invalid AuditAction" \
  "INSERT INTO \`AuditLog\`
    (\`id\`, \`actorUserId\`, \`action\`, \`targetType\`, \`createdAt\`)
   VALUES
    ('ci_audit_invalid', 'ci_super_admin', 'VEHICLE_INVALID_TEST_ACTION',
     'Vehicle', CURRENT_TIMESTAMP(3));"

trigger_count="$(
  mysql_query "
    SELECT COUNT(*)
    FROM information_schema.TRIGGERS
    WHERE TRIGGER_SCHEMA = '$CI_MYSQL_DATABASE'
      AND TRIGGER_NAME IN (
        'AuditLog_prevent_update',
        'AuditLog_prevent_delete'
      );
  "
)"
assert_equals "2" "$trigger_count" "both AuditLog immutability triggers remain"

expect_mysql_failure \
  "AuditLog update trigger" \
  "UPDATE \`AuditLog\`
   SET \`targetType\` = 'Changed'
   WHERE \`id\` = 'ci_audit_baseline';"
expect_mysql_failure \
  "AuditLog delete trigger" \
  "DELETE FROM \`AuditLog\` WHERE \`id\` = 'ci_audit_baseline';"

printf 'Validating table definitions, indexes, and foreign keys\n'
mysql_query "SHOW CREATE TABLE \`User\`;" >"$TEMP_ROOT/show-user.txt"
mysql_query "SHOW CREATE TABLE \`Vehicle\`;" >"$TEMP_ROOT/show-vehicle.txt"
mysql_query "SHOW CREATE TABLE \`VehicleAccess\`;" >"$TEMP_ROOT/show-vehicle-access.txt"
mysql_query "SHOW FULL COLUMNS FROM \`User\`;" >"$TEMP_ROOT/columns-user.txt"
mysql_query "SHOW FULL COLUMNS FROM \`Vehicle\`;" >"$TEMP_ROOT/columns-vehicle.txt"
mysql_query "SHOW FULL COLUMNS FROM \`VehicleAccess\`;" >"$TEMP_ROOT/columns-vehicle-access.txt"

user_id_definition="$(
  mysql_query "
    SELECT CONCAT(COLUMN_TYPE, '|', IS_NULLABLE, '|',
      CHARACTER_SET_NAME, '|', COLLATION_NAME)
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE'
      AND TABLE_NAME = 'User'
      AND COLUMN_NAME = 'id';
  "
)"
vehicle_id_definition="$(
  mysql_query "
    SELECT CONCAT(COLUMN_TYPE, '|', IS_NULLABLE, '|',
      CHARACTER_SET_NAME, '|', COLLATION_NAME)
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE'
      AND TABLE_NAME = 'Vehicle'
      AND COLUMN_NAME = 'id';
  "
)"
access_user_id_definition="$(
  mysql_query "
    SELECT CONCAT(COLUMN_TYPE, '|', IS_NULLABLE, '|',
      CHARACTER_SET_NAME, '|', COLLATION_NAME)
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE'
      AND TABLE_NAME = 'VehicleAccess'
      AND COLUMN_NAME = 'userId';
  "
)"
access_vehicle_id_definition="$(
  mysql_query "
    SELECT CONCAT(COLUMN_TYPE, '|', IS_NULLABLE, '|',
      CHARACTER_SET_NAME, '|', COLLATION_NAME)
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE'
      AND TABLE_NAME = 'VehicleAccess'
      AND COLUMN_NAME = 'vehicleId';
  "
)"

assert_equals "$user_id_definition" "$access_user_id_definition" "User.id and VehicleAccess.userId are compatible"
assert_equals "$vehicle_id_definition" "$access_vehicle_id_definition" "Vehicle.id and VehicleAccess.vehicleId are compatible"
assert_equals "varchar(30)|NO|utf8mb4|utf8mb4_unicode_ci" "$vehicle_id_definition" "Vehicle.id definition"

assert_equals \
  "varchar(80)|NO" \
  "$(mysql_query "SELECT CONCAT(COLUMN_TYPE, '|', IS_NULLABLE) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'Vehicle' AND COLUMN_NAME = 'name';")" \
  "Vehicle.name definition"
assert_equals \
  "varchar(80)|NO" \
  "$(mysql_query "SELECT CONCAT(COLUMN_TYPE, '|', IS_NULLABLE) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'Vehicle' AND COLUMN_NAME = 'brand';")" \
  "Vehicle.brand definition"
assert_equals \
  "varchar(100)|NO" \
  "$(mysql_query "SELECT CONCAT(COLUMN_TYPE, '|', IS_NULLABLE) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'Vehicle' AND COLUMN_NAME = 'model';")" \
  "Vehicle.model definition"
assert_equals \
  "int|YES" \
  "$(mysql_query "SELECT CONCAT(COLUMN_TYPE, '|', IS_NULLABLE) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'Vehicle' AND COLUMN_NAME = 'modelYear';")" \
  "Vehicle.modelYear definition"
assert_equals \
  "varchar(32)|YES" \
  "$(mysql_query "SELECT CONCAT(COLUMN_TYPE, '|', IS_NULLABLE) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'Vehicle' AND COLUMN_NAME = 'licensePlate';")" \
  "Vehicle.licensePlate definition"
assert_equals \
  "char(17)|YES" \
  "$(mysql_query "SELECT CONCAT(COLUMN_TYPE, '|', IS_NULLABLE) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'Vehicle' AND COLUMN_NAME = 'vin';")" \
  "Vehicle.vin definition"
assert_equals \
  "date|YES" \
  "$(mysql_query "SELECT CONCAT(COLUMN_TYPE, '|', IS_NULLABLE) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'Vehicle' AND COLUMN_NAME = 'purchaseDate';")" \
  "Vehicle.purchaseDate definition"
assert_equals \
  "text|YES" \
  "$(mysql_query "SELECT CONCAT(COLUMN_TYPE, '|', IS_NULLABLE) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'Vehicle' AND COLUMN_NAME = 'notes';")" \
  "Vehicle.notes definition"
assert_equals \
  "enum('ACTIVE','ARCHIVED')|NO|ACTIVE" \
  "$(mysql_query "SELECT CONCAT(COLUMN_TYPE, '|', IS_NULLABLE, '|', COLUMN_DEFAULT) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'Vehicle' AND COLUMN_NAME = 'status';")" \
  "Vehicle.status definition"
assert_equals \
  "datetime(3)|YES" \
  "$(mysql_query "SELECT CONCAT(COLUMN_TYPE, '|', IS_NULLABLE) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'Vehicle' AND COLUMN_NAME = 'archivedAt';")" \
  "Vehicle.archivedAt definition"
assert_equals \
  "datetime(3)|NO|CURRENT_TIMESTAMP(3)" \
  "$(mysql_query "SELECT CONCAT(COLUMN_TYPE, '|', IS_NULLABLE, '|', COLUMN_DEFAULT) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'Vehicle' AND COLUMN_NAME = 'createdAt';")" \
  "Vehicle.createdAt definition"
assert_equals \
  "datetime(3)|NO" \
  "$(mysql_query "SELECT CONCAT(COLUMN_TYPE, '|', IS_NULLABLE) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'Vehicle' AND COLUMN_NAME = 'updatedAt';")" \
  "Vehicle.updatedAt definition"

table_collations="$(
  mysql_query "
    SELECT GROUP_CONCAT(CONCAT(TABLE_NAME, '=', TABLE_COLLATION)
      ORDER BY TABLE_NAME SEPARATOR ',')
    FROM information_schema.TABLES
    WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE'
      AND TABLE_NAME IN ('User', 'Vehicle', 'VehicleAccess');
  "
)"
assert_equals \
  "User=utf8mb4_unicode_ci,Vehicle=utf8mb4_unicode_ci,VehicleAccess=utf8mb4_unicode_ci" \
  "$table_collations" \
  "table collations are compatible"

for index_name in \
  Vehicle_licensePlate_key \
  Vehicle_vin_key \
  Vehicle_status_idx \
  Vehicle_brand_model_idx; do
  assert_equals \
    "1" \
    "$(mysql_query "SELECT COUNT(DISTINCT INDEX_NAME) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'Vehicle' AND INDEX_NAME = '$index_name';")" \
    "Vehicle index $index_name exists"
done

assert_equals \
  "1" \
  "$(mysql_query "SELECT COUNT(DISTINCT INDEX_NAME) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'VehicleAccess' AND INDEX_NAME = 'VehicleAccess_vehicleId_userId_key' AND NON_UNIQUE = 0;")" \
  "VehicleAccess composite unique index exists"
assert_equals \
  "1" \
  "$(mysql_query "SELECT COUNT(DISTINCT INDEX_NAME) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'VehicleAccess' AND INDEX_NAME = 'VehicleAccess_userId_vehicleId_idx';")" \
  "VehicleAccess lookup index exists"

restrict_foreign_keys="$(
  mysql_query "
    SELECT COUNT(*)
    FROM information_schema.REFERENTIAL_CONSTRAINTS
    WHERE CONSTRAINT_SCHEMA = '$CI_MYSQL_DATABASE'
      AND TABLE_NAME = 'VehicleAccess'
      AND CONSTRAINT_NAME IN (
        'VehicleAccess_vehicleId_fkey',
        'VehicleAccess_userId_fkey'
      )
      AND DELETE_RULE = 'RESTRICT';
  "
)"
assert_equals "2" "$restrict_foreign_keys" "VehicleAccess foreign keys use RESTRICT"

printf 'Validating nullable unique identifiers\n'
mysql_exec <<'SQL'
INSERT INTO `Vehicle` (
  `id`, `name`, `brand`, `model`, `powertrain`, `updatedAt`
) VALUES
  (
    'ci_vehicle_null_1', 'CI Null Vehicle One', 'CI Brand', 'CI Model One',
    'GASOLINE', CURRENT_TIMESTAMP(3)
  ),
  (
    'ci_vehicle_null_2', 'CI Null Vehicle Two', 'CI Brand', 'CI Model Two',
    'DIESEL', CURRENT_TIMESTAMP(3)
  );

INSERT INTO `Vehicle` (
  `id`, `name`, `brand`, `model`, `licensePlate`, `powertrain`, `updatedAt`
) VALUES (
  'ci_vehicle_plate_1', 'CI Plate Vehicle', 'CI Brand', 'CI Model Plate',
  'CI-TEST-001', 'HYBRID', CURRENT_TIMESTAMP(3)
);

INSERT INTO `Vehicle` (
  `id`, `name`, `brand`, `model`, `vin`, `powertrain`, `updatedAt`
) VALUES (
  'ci_vehicle_vin_1', 'CI VIN Vehicle', 'CI Brand', 'CI Model VIN',
  '1CITEST0000000001', 'BATTERY_ELECTRIC', CURRENT_TIMESTAMP(3)
);

INSERT INTO `Vehicle` (
  `id`, `name`, `brand`, `model`, `licensePlate`, `vin`, `powertrain`,
  `updatedAt`
) VALUES (
  'ci_vehicle_distinct', 'CI Distinct Vehicle', 'CI Brand', 'CI Model Distinct',
  'CI-TEST-002', '1CITEST0000000002', 'PLUG_IN_HYBRID',
  CURRENT_TIMESTAMP(3)
);
SQL

assert_equals \
  "2" \
  "$(mysql_query "SELECT COUNT(*) FROM \`Vehicle\` WHERE \`id\` IN ('ci_vehicle_null_1', 'ci_vehicle_null_2') AND \`licensePlate\` IS NULL AND \`vin\` IS NULL;")" \
  "multiple NULL plate and VIN rows are accepted"

expect_mysql_failure \
  "duplicate non-null license plate" \
  "INSERT INTO \`Vehicle\`
    (\`id\`, \`name\`, \`brand\`, \`model\`, \`licensePlate\`,
     \`powertrain\`, \`updatedAt\`)
   VALUES
    ('ci_vehicle_plate_2', 'CI Duplicate Plate', 'CI Brand', 'CI Model',
     'CI-TEST-001', 'GASOLINE', CURRENT_TIMESTAMP(3));"

expect_mysql_failure \
  "duplicate non-null VIN" \
  "INSERT INTO \`Vehicle\`
    (\`id\`, \`name\`, \`brand\`, \`model\`, \`vin\`,
     \`powertrain\`, \`updatedAt\`)
   VALUES
    ('ci_vehicle_vin_2', 'CI Duplicate VIN', 'CI Brand', 'CI Model',
     '1CITEST0000000001', 'GASOLINE', CURRENT_TIMESTAMP(3));"

assert_equals \
  "1" \
  "$(mysql_query "SELECT COUNT(*) FROM \`Vehicle\` WHERE \`id\` = 'ci_vehicle_distinct' AND \`licensePlate\` = 'CI-TEST-002' AND \`vin\` = '1CITEST0000000002';")" \
  "distinct plate and VIN are accepted"

printf 'Validating VehicleAccess constraints\n'
mysql_exec <<'SQL'
INSERT INTO `VehicleAccess` (`id`, `vehicleId`, `userId`, `createdAt`)
VALUES
  (
    'ci_access_member_v1', 'ci_vehicle_null_1', 'ci_member',
    CURRENT_TIMESTAMP(3)
  );

INSERT INTO `VehicleAccess` (`id`, `vehicleId`, `userId`, `createdAt`)
VALUES
  (
    'ci_access_member_v2', 'ci_vehicle_null_2', 'ci_member',
    CURRENT_TIMESTAMP(3)
  );

INSERT INTO `VehicleAccess` (`id`, `vehicleId`, `userId`, `createdAt`)
VALUES
  (
    'ci_access_admin_v1', 'ci_vehicle_null_1', 'ci_family_admin',
    CURRENT_TIMESTAMP(3)
  );
SQL

expect_mysql_failure \
  "duplicate vehicle access" \
  "INSERT INTO \`VehicleAccess\`
    (\`id\`, \`vehicleId\`, \`userId\`, \`createdAt\`)
   VALUES
    ('ci_access_duplicate', 'ci_vehicle_null_1', 'ci_member',
     CURRENT_TIMESTAMP(3));"

assert_equals \
  "2" \
  "$(mysql_query "SELECT COUNT(*) FROM \`VehicleAccess\` WHERE \`userId\` = 'ci_member';")" \
  "one user can access multiple vehicles"
assert_equals \
  "2" \
  "$(mysql_query "SELECT COUNT(*) FROM \`VehicleAccess\` WHERE \`vehicleId\` = 'ci_vehicle_null_1';")" \
  "one vehicle can be shared with multiple ordinary users"

expect_mysql_failure \
  "referenced User delete" \
  "DELETE FROM \`User\` WHERE \`id\` = 'ci_member';"
expect_mysql_failure \
  "referenced Vehicle delete" \
  "DELETE FROM \`Vehicle\` WHERE \`id\` = 'ci_vehicle_null_1';"

printf 'Validating migration idempotency\n'
counts_before_second_deploy="$(old_table_counts)"
vehicles_before_second_deploy="$(mysql_query 'SELECT COUNT(*) FROM `Vehicle`;')"
pnpm exec prisma migrate deploy --schema prisma/schema.prisma
counts_after_second_deploy="$(old_table_counts)"
vehicles_after_second_deploy="$(mysql_query 'SELECT COUNT(*) FROM `Vehicle`;')"

assert_equals \
  "$counts_before_second_deploy" \
  "$counts_after_second_deploy" \
  "second deploy preserves old table counts"
assert_equals \
  "$vehicles_before_second_deploy" \
  "$vehicles_after_second_deploy" \
  "second deploy does not rebuild Vehicle"
assert_equals \
  "1" \
  "$(mysql_query "SELECT COUNT(*) FROM \`_prisma_migrations\` WHERE \`migration_name\` = '$VEHICLE_MIGRATION' AND \`finished_at\` IS NOT NULL AND \`rolled_back_at\` IS NULL;")" \
  "Vehicle 2A still has one successful migration row"
assert_equals \
  "0" \
  "$(mysql_query "SELECT COUNT(*) FROM \`_prisma_migrations\` WHERE \`finished_at\` IS NULL OR \`rolled_back_at\` IS NOT NULL;")" \
  "migration history remains free of failures and rollbacks"

printf 'Checking Prisma 7 migration diff syntax and schema drift\n'
pnpm exec prisma migrate diff --help >/dev/null
set +e
pnpm exec prisma migrate diff \
  --from-config-datasource \
  --to-schema prisma/schema.prisma \
  --exit-code \
  --output "$DRIFT_OUTPUT"
drift_exit_code=$?
set -e

if [[ "$drift_exit_code" -ne 0 ]]; then
  printf 'Schema drift detected (exit code %s)\n' "$drift_exit_code" >&2
  sed -n '1,160p' "$DRIFT_OUTPUT" >&2
  exit 1
fi

printf 'PASS: schema drift check returned exit code 0\n'
printf 'INFO: AuditLog triggers are expected non-Prisma database objects\n'

printf 'Running complete application validation\n'
pnpm prisma:validate
pnpm prisma:generate
pnpm lint
pnpm typecheck
NO_COLOR=1 FORCE_COLOR=0 pnpm test | tee "$TEST_OUTPUT"
grep -Eq 'Test Files[[:space:]]+33 passed' "$TEST_OUTPUT"
grep -Eq 'Tests[[:space:]]+225 passed' "$TEST_OUTPUT"
pnpm format:check
pnpm build
git diff --check

final_status="$(git status --short --untracked-files=all)"
if [[ -n "$final_status" ]]; then
  printf 'Validation changed the repository worktree\n' >&2
  printf '%s\n' "$final_status" >&2
  exit 1
fi

printf 'Vehicle 2A MySQL 8 validation completed successfully\n'
