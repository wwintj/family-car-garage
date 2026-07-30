#!/usr/bin/env bash
set -Eeuo pipefail

BASELINE_COMMIT="083870f02f6c6a499ef64274fd5c36b3b2866a38"
TARGET_MIGRATION="20260730195000_vehicle_2b1_optional_fuel_fields"
TEMP_ROOT="$(mktemp -d)"
BASELINE_DIR="$TEMP_ROOT/baseline"
DRIFT_OUTPUT="$TEMP_ROOT/drift.sql"
TEST_OUTPUT="$TEMP_ROOT/tests.txt"
SCALE_OUTPUT="$TEMP_ROOT/scale-test.txt"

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
    printf 'Required CI database setting is missing: %s\n' \
      "$required_variable" >&2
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
GRANT
  CREATE,
  ALTER,
  INDEX,
  REFERENCES,
  TRIGGER,
  SELECT,
  INSERT,
  UPDATE,
  DELETE,
  CREATE TEMPORARY TABLES
ON \`$CI_MYSQL_DATABASE\`.* TO '$CI_MYSQL_USER'@'%';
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

table_counts() {
  mysql_query "
    SELECT CONCAT(
      'User=', (SELECT COUNT(*) FROM \`User\`), ',',
      'Session=', (SELECT COUNT(*) FROM \`Session\`), ',',
      'LoginAttempt=', (SELECT COUNT(*) FROM \`LoginAttempt\`), ',',
      'AuditLog=', (SELECT COUNT(*) FROM \`AuditLog\`), ',',
      'SystemState=', (SELECT COUNT(*) FROM \`SystemState\`), ',',
      'Vehicle=', (SELECT COUNT(*) FROM \`Vehicle\`), ',',
      'VehicleAccess=', (SELECT COUNT(*) FROM \`VehicleAccess\`), ',',
      'EnergyRecord=', (SELECT COUNT(*) FROM \`EnergyRecord\`), ',',
      'EnergyRecordVersion=', (SELECT COUNT(*) FROM \`EnergyRecordVersion\`)
    );
  "
}

column_contract() {
  mysql_query "
    SET SESSION group_concat_max_len = 100000;
    SELECT GROUP_CONCAT(
      CONCAT(
        ORDINAL_POSITION, ':', COLUMN_NAME, '|', COLUMN_TYPE, '|',
        IS_NULLABLE, '|', COALESCE(COLUMN_DEFAULT, '<NULL>'), '|',
        COALESCE(CHARACTER_SET_NAME, '<NONE>'), '|',
        COALESCE(COLLATION_NAME, '<NONE>'), '|', EXTRA
      )
      ORDER BY ORDINAL_POSITION SEPARATOR ';'
    )
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE'
      AND TABLE_NAME = 'EnergyRecordVersion';
  "
}

column_shape_without_nullability() {
  mysql_query "
    SET SESSION group_concat_max_len = 100000;
    SELECT GROUP_CONCAT(
      CONCAT(
        ORDINAL_POSITION, ':', COLUMN_NAME, '|', COLUMN_TYPE, '|',
        COALESCE(COLUMN_DEFAULT, '<NULL>'), '|',
        COALESCE(CHARACTER_SET_NAME, '<NONE>'), '|',
        COALESCE(COLLATION_NAME, '<NONE>'), '|', EXTRA
      )
      ORDER BY ORDINAL_POSITION SEPARATOR ';'
    )
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE'
      AND TABLE_NAME = 'EnergyRecordVersion';
  "
}

index_contract() {
  local table_name="$1"

  mysql_query "
    SET SESSION group_concat_max_len = 100000;
    SELECT GROUP_CONCAT(
      CONCAT(
        INDEX_NAME, '|', NON_UNIQUE, '|', SEQ_IN_INDEX, '|', COLUMN_NAME, '|',
        COALESCE(COLLATION, '<NULL>'), '|', COALESCE(SUB_PART, '<NULL>')
      )
      ORDER BY INDEX_NAME, SEQ_IN_INDEX SEPARATOR ';'
    )
    FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE'
      AND TABLE_NAME = '$table_name';
  "
}

index_columns() {
  local table_name="$1"
  local index_name="$2"

  mysql_query "
    SELECT GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX SEPARATOR ',')
    FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE'
      AND TABLE_NAME = '$table_name'
      AND INDEX_NAME = '$index_name';
  "
}

foreign_key_contract() {
  mysql_query "
    SET SESSION group_concat_max_len = 100000;
    SELECT GROUP_CONCAT(
      CONCAT(
        k.TABLE_NAME, '.', k.CONSTRAINT_NAME, '|', k.COLUMN_NAME, '|',
        k.REFERENCED_TABLE_NAME, '.', k.REFERENCED_COLUMN_NAME, '|',
        r.DELETE_RULE, '|', r.UPDATE_RULE
      )
      ORDER BY k.TABLE_NAME, k.CONSTRAINT_NAME, k.ORDINAL_POSITION
      SEPARATOR ';'
    )
    FROM information_schema.KEY_COLUMN_USAGE k
    JOIN information_schema.REFERENTIAL_CONSTRAINTS r
      ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA
      AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME
    WHERE k.CONSTRAINT_SCHEMA = '$CI_MYSQL_DATABASE'
      AND k.TABLE_NAME IN ('EnergyRecord', 'EnergyRecordVersion')
      AND k.REFERENCED_TABLE_NAME IS NOT NULL;
  "
}

trigger_contract() {
  mysql_query "
    SET SESSION group_concat_max_len = 100000;
    SELECT GROUP_CONCAT(
      CONCAT(
        TRIGGER_NAME, '|', EVENT_OBJECT_TABLE, '|', ACTION_TIMING, '|',
        EVENT_MANIPULATION, '|',
        REPLACE(REPLACE(ACTION_STATEMENT, CHAR(10), ' '), CHAR(13), ' ')
      )
      ORDER BY TRIGGER_NAME SEPARATOR ';;'
    )
    FROM information_schema.TRIGGERS
    WHERE TRIGGER_SCHEMA = '$CI_MYSQL_DATABASE'
      AND TRIGGER_NAME IN (
        'AuditLog_prevent_update',
        'AuditLog_prevent_delete',
        'EnergyRecord_prevent_update',
        'EnergyRecord_prevent_delete',
        'EnergyRecordVersion_prevent_update',
        'EnergyRecordVersion_prevent_delete'
      );
  "
}

successful_migration_count() {
  mysql_query "
    SELECT COUNT(*)
    FROM \`_prisma_migrations\`
    WHERE \`finished_at\` IS NOT NULL
      AND \`rolled_back_at\` IS NULL;
  "
}

failed_migration_count() {
  mysql_query "
    SELECT COUNT(*)
    FROM \`_prisma_migrations\`
    WHERE \`finished_at\` IS NULL
       OR \`rolled_back_at\` IS NOT NULL;
  "
}

printf 'MySQL version: %s\n' "$(mysql_query 'SELECT VERSION();')"
printf 'lower_case_table_names: %s\n' \
  "$(mysql_query "SHOW VARIABLES LIKE 'lower_case_table_names';" | cut -f2)"
printf 'Preparing fixed baseline commit: %s\n' "$BASELINE_COMMIT"

mkdir -p "$BASELINE_DIR"
git archive "$BASELINE_COMMIT" | tar -x -C "$BASELINE_DIR"

test -f "$BASELINE_DIR/prisma/schema.prisma"
test -d "$BASELINE_DIR/prisma/migrations"
test ! -e "$BASELINE_DIR/prisma/migrations/$TARGET_MIGRATION"
test ! -e "$BASELINE_DIR/.github/workflows/vehicle-2b1-mysql8-validation.yml"
test ! -e "$BASELINE_DIR/scripts/ci/validate-vehicle-2b1-mysql8.sh"
test ! -e "$BASELINE_DIR/.env"
test ! -e "$BASELINE_DIR/.env.local"
grep -Eq \
  'odometerKm[[:space:]]+Decimal[[:space:]]+@db\.Decimal\(10, 1\)' \
  "$BASELINE_DIR/prisma/schema.prisma"
grep -Eq \
  'quantity[[:space:]]+Decimal[[:space:]]+@db\.Decimal\(10, 3\)' \
  "$BASELINE_DIR/prisma/schema.prisma"
if grep -Eq \
  'odometerKm[[:space:]]+Decimal\?|quantity[[:space:]]+Decimal\?' \
  "$BASELINE_DIR/prisma/schema.prisma"; then
  printf 'Validation failed: baseline already contains nullable energy fields\n' >&2
  exit 1
fi

baseline_migration_files="$(
  find "$BASELINE_DIR/prisma/migrations" \
    -mindepth 2 \
    -maxdepth 2 \
    -type f \
    -name migration.sql \
    | wc -l \
    | tr -d ' '
)"
assert_equals "4" "$baseline_migration_files" \
  "baseline contains exactly four historical migrations"

printf 'Applying four historical migrations\n'
pnpm exec prisma migrate deploy \
  --schema "$BASELINE_DIR/prisma/schema.prisma"
pnpm exec prisma migrate status \
  --schema "$BASELINE_DIR/prisma/schema.prisma"

assert_equals "4" "$(successful_migration_count)" \
  "all four historical migrations applied"
assert_equals "0" "$(failed_migration_count)" \
  "baseline migration history has no failures or rollbacks"
assert_equals \
  "0" \
  "$(mysql_query "SELECT COUNT(*) FROM \`_prisma_migrations\` WHERE \`migration_name\` = '$TARGET_MIGRATION';")" \
  "Vehicle 2B.1 is absent from baseline migration history"

printf 'Writing synthetic pre-migration baseline rows\n'
mysql_exec <<'SQL'
INSERT INTO `User` (
  `id`, `username`, `displayName`, `passwordHash`, `role`, `status`,
  `mustChangePassword`, `failedLoginCount`, `createdAt`, `updatedAt`
) VALUES
  (
    'ci_2b1_super_admin', 'ci_2b1_super_admin', 'CI 2B1 Super Admin',
    'ci-placeholder-not-for-authentication',
    'SUPER_ADMIN', 'ACTIVE', false, 0,
    '2026-07-01 00:00:00.000', '2026-07-01 00:00:00.000'
  ),
  (
    'ci_2b1_family_admin', 'ci_2b1_family_admin', 'CI 2B1 Family Admin',
    'ci-placeholder-not-for-authentication',
    'FAMILY_ADMIN', 'ACTIVE', false, 0,
    '2026-07-01 00:00:00.000', '2026-07-01 00:00:00.000'
  ),
  (
    'ci_2b1_member', 'ci_2b1_member', 'CI 2B1 Member',
    'ci-placeholder-not-for-authentication',
    'MEMBER', 'ACTIVE', false, 0,
    '2026-07-01 00:00:00.000', '2026-07-01 00:00:00.000'
  );

UPDATE `SystemState`
SET
  `superAdminBootstrappedAt` = '2026-07-01 00:00:00.000',
  `superAdminUserId` = 'ci_2b1_super_admin',
  `updatedAt` = '2026-07-01 00:00:00.000'
WHERE `id` = 'global';

INSERT INTO `Session` (
  `id`, `userId`, `tokenHash`, `expiresAt`, `createdAt`, `lastSeenAt`
) VALUES (
  'ci_2b1_session', 'ci_2b1_super_admin',
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  '2027-07-01 00:00:00.000',
  '2026-07-01 00:00:00.000', '2026-07-01 00:00:00.000'
);

INSERT INTO `LoginAttempt` (
  `id`, `userId`, `username`, `success`, `createdAt`
) VALUES (
  'ci_2b1_login', 'ci_2b1_super_admin', 'ci_2b1_super_admin', true,
  '2026-07-01 00:00:00.000'
);

INSERT INTO `AuditLog` (
  `id`, `actorUserId`, `action`, `targetType`, `targetId`, `createdAt`
) VALUES (
  'ci_2b1_audit', 'ci_2b1_super_admin', 'LOGIN_SUCCESS',
  'Session', 'ci_2b1_session', '2026-07-01 00:00:00.000'
);

INSERT INTO `Vehicle` (
  `id`, `name`, `brand`, `model`, `licensePlate`, `vin`, `powertrain`,
  `status`, `archivedAt`, `createdAt`, `updatedAt`
) VALUES
  (
    'ci_2b1_vehicle_gas', 'CI 2B1 Gasoline', 'CI Brand', 'CI Gas Model',
    NULL, NULL, 'GASOLINE', 'ACTIVE', NULL,
    '2026-07-01 00:00:00.000', '2026-07-01 00:00:00.000'
  ),
  (
    'ci_2b1_vehicle_diesel', 'CI 2B1 Diesel', 'CI Brand', 'CI Diesel Model',
    NULL, NULL, 'DIESEL', 'ACTIVE', NULL,
    '2026-07-01 00:00:00.000', '2026-07-01 00:00:00.000'
  ),
  (
    'ci_2b1_vehicle_bev', 'CI 2B1 Electric', 'CI Brand', 'CI EV Model',
    NULL, NULL, 'BATTERY_ELECTRIC', 'ACTIVE', NULL,
    '2026-07-01 00:00:00.000', '2026-07-01 00:00:00.000'
  );

INSERT INTO `VehicleAccess` (`id`, `vehicleId`, `userId`, `createdAt`)
VALUES
  (
    'ci_2b1_access_family', 'ci_2b1_vehicle_gas', 'ci_2b1_family_admin',
    '2026-07-01 00:00:00.000'
  ),
  (
    'ci_2b1_access_member', 'ci_2b1_vehicle_bev', 'ci_2b1_member',
    '2026-07-01 00:00:00.000'
  );

INSERT INTO `EnergyRecord` (
  `id`, `vehicleId`, `type`, `createdByUserId`, `createdAt`
) VALUES
  (
    'ci_2b1_old_fuel', 'ci_2b1_vehicle_gas', 'FUEL',
    'ci_2b1_super_admin', '2026-07-01 01:00:00.000'
  ),
  (
    'ci_2b1_old_charge', 'ci_2b1_vehicle_bev', 'CHARGING',
    'ci_2b1_super_admin', '2026-07-01 02:00:00.000'
  );

INSERT INTO `EnergyRecordVersion` (
  `id`, `energyRecordId`, `versionNumber`, `occurredAt`, `odometerKm`,
  `quantity`, `totalCost`, `stationName`, `locationName`, `notes`,
  `fuelGrade`, `isFullTank`, `chargingMode`, `startSoc`, `endSoc`,
  `durationMinutes`, `createdByUserId`, `correctionReason`, `createdAt`
) VALUES
  (
    'ci_2b1_old_fuel_v1', 'ci_2b1_old_fuel', 1,
    '2026-07-01 01:10:00.000', 12345.6, 45.320, 360.00,
    'CI Existing Fuel Station', 'CI Synthetic Location', 'CI original',
    '95#汽油', true, NULL, NULL, NULL, NULL,
    'ci_2b1_family_admin', NULL, '2026-07-01 01:11:00.000'
  ),
  (
    'ci_2b1_old_fuel_v2', 'ci_2b1_old_fuel', 2,
    '2026-07-02 01:10:00.000', 12346.0, 44.800, 358.40,
    'CI Existing Fuel Station', 'CI Synthetic Location', 'CI corrected',
    '98#汽油', false, NULL, NULL, NULL, NULL,
    'ci_2b1_family_admin', 'CI synthetic correction',
    '2026-07-02 01:11:00.000'
  ),
  (
    'ci_2b1_old_charge_v1', 'ci_2b1_old_charge', 1,
    '2026-07-03 02:10:00.000', 22345.6, 52.600, 68.50,
    'CI Charging Operator', 'CI Synthetic Location', 'CI charging',
    NULL, NULL, 'DC', 18, 92, 45,
    'ci_2b1_member', NULL, '2026-07-03 02:11:00.000'
  );
SQL

counts_before="$(table_counts)"
printf 'Migration-before table counts: %s\n' "$counts_before"
assert_equals \
  "User=3,Session=1,LoginAttempt=1,AuditLog=1,SystemState=1,Vehicle=3,VehicleAccess=2,EnergyRecord=2,EnergyRecordVersion=3" \
  "$counts_before" \
  "synthetic baseline table counts"

old_versions_before="$(
  mysql_query "
    SELECT GROUP_CONCAT(
      CONCAT_WS(
        '|', er.id, er.type, erv.versionNumber,
        DATE_FORMAT(erv.occurredAt, '%Y-%m-%d %H:%i:%s.%f'),
        erv.odometerKm, erv.quantity, erv.totalCost,
        COALESCE(erv.fuelGrade, '<NULL>'),
        COALESCE(erv.chargingMode, '<NULL>'),
        COALESCE(erv.correctionReason, '<NULL>')
      )
      ORDER BY er.id, erv.versionNumber SEPARATOR ';'
    )
    FROM \`EnergyRecord\` er
    JOIN \`EnergyRecordVersion\` erv ON erv.energyRecordId = er.id;
  "
)"
printf 'Migration-before energy snapshot: %s\n' "$old_versions_before"
assert_contains "$old_versions_before" \
  "ci_2b1_old_fuel|FUEL|1|2026-07-01 01:10:00.000000|12345.6|45.320|360.00|95#汽油|<NULL>|<NULL>" \
  "old FUEL Version 1 snapshot exists"
assert_contains "$old_versions_before" \
  "ci_2b1_old_fuel|FUEL|2|2026-07-02 01:10:00.000000|12346.0|44.800|358.40|98#汽油|<NULL>|CI synthetic correction" \
  "old FUEL Version 2 snapshot exists"
assert_contains "$old_versions_before" \
  "ci_2b1_old_charge|CHARGING|1|2026-07-03 02:10:00.000000|22345.6|52.600|68.50|<NULL>|DC|<NULL>" \
  "old CHARGING Version 1 snapshot exists"
assert_equals \
  "0" \
  "$(mysql_query "SELECT COUNT(*) FROM \`EnergyRecordVersion\` WHERE \`odometerKm\` IS NULL OR \`quantity\` IS NULL;")" \
  "all pre-migration energy versions have complete Decimal values"

printf 'Migration-before SHOW CREATE TABLE EnergyRecordVersion\n'
mysql_query "SHOW CREATE TABLE \`EnergyRecordVersion\`;"
printf 'Migration-before SHOW FULL COLUMNS EnergyRecordVersion\n'
mysql_query "SHOW FULL COLUMNS FROM \`EnergyRecordVersion\`;"

columns_before="$(column_contract)"
column_shape_before="$(column_shape_without_nullability)"
energy_indexes_before="$(index_contract EnergyRecord)"
version_indexes_before="$(index_contract EnergyRecordVersion)"
foreign_keys_before="$(foreign_key_contract)"
triggers_before="$(trigger_contract)"
printf 'Migration-before column contract: %s\n' "$columns_before"
printf 'Migration-before EnergyRecord indexes: %s\n' "$energy_indexes_before"
printf 'Migration-before EnergyRecordVersion indexes: %s\n' \
  "$version_indexes_before"
printf 'Migration-before energy foreign keys: %s\n' "$foreign_keys_before"
printf 'Migration-before immutable triggers: %s\n' "$triggers_before"

assert_equals \
  "decimal(10,1)|NO" \
  "$(mysql_query "SELECT CONCAT(COLUMN_TYPE, '|', IS_NULLABLE) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'EnergyRecordVersion' AND COLUMN_NAME = 'odometerKm';")" \
  "baseline odometerKm is NOT NULL"
assert_equals \
  "decimal(10,3)|NO" \
  "$(mysql_query "SELECT CONCAT(COLUMN_TYPE, '|', IS_NULLABLE) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'EnergyRecordVersion' AND COLUMN_NAME = 'quantity';")" \
  "baseline quantity is NOT NULL"

printf 'Applying Vehicle 2B.1 migration\n'
pnpm exec prisma migrate deploy --schema prisma/schema.prisma
pnpm exec prisma migrate status --schema prisma/schema.prisma

assert_equals "5" "$(successful_migration_count)" \
  "Vehicle 2B.1 adds exactly one successful migration"
assert_equals "0" "$(failed_migration_count)" \
  "migration history remains free of failures and rollbacks"
assert_equals \
  "1" \
  "$(mysql_query "SELECT COUNT(*) FROM \`_prisma_migrations\` WHERE \`migration_name\` = '$TARGET_MIGRATION' AND \`finished_at\` IS NOT NULL AND \`rolled_back_at\` IS NULL;")" \
  "Vehicle 2B.1 has one successful migration history row"

counts_after="$(table_counts)"
printf 'Migration-after table counts: %s\n' "$counts_after"
assert_equals "$counts_before" "$counts_after" \
  "all pre-existing table row counts are preserved"

old_versions_after="$(
  mysql_query "
    SELECT GROUP_CONCAT(
      CONCAT_WS(
        '|', er.id, er.type, erv.versionNumber,
        DATE_FORMAT(erv.occurredAt, '%Y-%m-%d %H:%i:%s.%f'),
        erv.odometerKm, erv.quantity, erv.totalCost,
        COALESCE(erv.fuelGrade, '<NULL>'),
        COALESCE(erv.chargingMode, '<NULL>'),
        COALESCE(erv.correctionReason, '<NULL>')
      )
      ORDER BY er.id, erv.versionNumber SEPARATOR ';'
    )
    FROM \`EnergyRecord\` er
    JOIN \`EnergyRecordVersion\` erv ON erv.energyRecordId = er.id;
  "
)"
printf 'Migration-after energy snapshot: %s\n' "$old_versions_after"
assert_equals "$old_versions_before" "$old_versions_after" \
  "all old energy parents and versions remain byte-for-byte equivalent"

printf 'Migration-after SHOW CREATE TABLE EnergyRecordVersion\n'
mysql_query "SHOW CREATE TABLE \`EnergyRecordVersion\`;"
printf 'Migration-after SHOW FULL COLUMNS EnergyRecordVersion\n'
mysql_query "SHOW FULL COLUMNS FROM \`EnergyRecordVersion\`;"

columns_after="$(column_contract)"
column_shape_after="$(column_shape_without_nullability)"
energy_indexes_after="$(index_contract EnergyRecord)"
version_indexes_after="$(index_contract EnergyRecordVersion)"
foreign_keys_after="$(foreign_key_contract)"
triggers_after="$(trigger_contract)"
printf 'Migration-after column contract: %s\n' "$columns_after"
printf 'Migration-after EnergyRecord indexes: %s\n' "$energy_indexes_after"
printf 'Migration-after EnergyRecordVersion indexes: %s\n' \
  "$version_indexes_after"
printf 'Migration-after energy foreign keys: %s\n' "$foreign_keys_after"
printf 'Migration-after immutable triggers: %s\n' "$triggers_after"

assert_equals "$column_shape_before" "$column_shape_after" \
  "all column properties except nullability remain unchanged"
assert_equals \
  "decimal(10,1)|YES" \
  "$(mysql_query "SELECT CONCAT(COLUMN_TYPE, '|', IS_NULLABLE) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'EnergyRecordVersion' AND COLUMN_NAME = 'odometerKm';")" \
  "odometerKm is DECIMAL(10,1) NULL"
assert_equals \
  "decimal(10,3)|YES" \
  "$(mysql_query "SELECT CONCAT(COLUMN_TYPE, '|', IS_NULLABLE) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'EnergyRecordVersion' AND COLUMN_NAME = 'quantity';")" \
  "quantity is DECIMAL(10,3) NULL"

for required_definition in \
  "id|varchar(30)|NO" \
  "energyRecordId|varchar(30)|NO" \
  "versionNumber|int|NO" \
  "occurredAt|datetime(3)|NO" \
  "totalCost|decimal(12,2)|NO" \
  "createdByUserId|varchar(30)|NO" \
  "createdAt|datetime(3)|NO"; do
  field_name="${required_definition%%|*}"
  expected_definition="${required_definition#*|}"
  actual_definition="$(
    mysql_query "
      SELECT CONCAT(COLUMN_TYPE, '|', IS_NULLABLE)
      FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE'
        AND TABLE_NAME = 'EnergyRecordVersion'
        AND COLUMN_NAME = '$field_name';
    "
  )"
  assert_equals "$expected_definition" "$actual_definition" \
    "EnergyRecordVersion.$field_name remains NOT NULL"
done

assert_equals \
  "utf8mb4_unicode_ci" \
  "$(mysql_query "SELECT TABLE_COLLATION FROM information_schema.TABLES WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'EnergyRecordVersion';")" \
  "EnergyRecordVersion collation remains utf8mb4_unicode_ci"

assert_equals "$energy_indexes_before" "$energy_indexes_after" \
  "EnergyRecord index contract is unchanged"
assert_equals "$version_indexes_before" "$version_indexes_after" \
  "EnergyRecordVersion index contract is unchanged"
assert_equals "id" "$(index_columns EnergyRecordVersion PRIMARY)" \
  "EnergyRecordVersion primary index"
assert_equals \
  "energyRecordId,versionNumber" \
  "$(index_columns EnergyRecordVersion EnergyRecordVersion_energyRecordId_versionNumber_key)" \
  "EnergyRecordVersion unique version index"
assert_equals \
  "0" \
  "$(mysql_query "SELECT NON_UNIQUE FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'EnergyRecordVersion' AND INDEX_NAME = 'EnergyRecordVersion_energyRecordId_versionNumber_key' LIMIT 1;")" \
  "EnergyRecordVersion version index remains unique"
assert_equals \
  "energyRecordId,createdAt" \
  "$(index_columns EnergyRecordVersion EnergyRecordVersion_energyRecordId_createdAt_idx)" \
  "EnergyRecordVersion record/time index"
assert_equals \
  "occurredAt" \
  "$(index_columns EnergyRecordVersion EnergyRecordVersion_occurredAt_idx)" \
  "EnergyRecordVersion occurredAt index"
assert_equals \
  "createdByUserId,createdAt" \
  "$(index_columns EnergyRecordVersion EnergyRecordVersion_createdByUserId_createdAt_idx)" \
  "EnergyRecordVersion creator/time index"

assert_equals "$foreign_keys_before" "$foreign_keys_after" \
  "all four energy foreign keys are unchanged"
assert_contains "$foreign_keys_after" \
  "EnergyRecord.EnergyRecord_vehicleId_fkey|vehicleId|Vehicle.id|RESTRICT|CASCADE" \
  "EnergyRecord vehicle foreign key uses RESTRICT/CASCADE"
assert_contains "$foreign_keys_after" \
  "EnergyRecord.EnergyRecord_createdByUserId_fkey|createdByUserId|User.id|RESTRICT|CASCADE" \
  "EnergyRecord creator foreign key uses RESTRICT/CASCADE"
assert_contains "$foreign_keys_after" \
  "EnergyRecordVersion.EnergyRecordVersion_energyRecordId_fkey|energyRecordId|EnergyRecord.id|RESTRICT|CASCADE" \
  "EnergyRecordVersion parent foreign key uses RESTRICT/CASCADE"
assert_contains "$foreign_keys_after" \
  "EnergyRecordVersion.EnergyRecordVersion_createdByUserId_fkey|createdByUserId|User.id|RESTRICT|CASCADE" \
  "EnergyRecordVersion creator foreign key uses RESTRICT/CASCADE"

assert_equals "$triggers_before" "$triggers_after" \
  "all six immutable trigger contracts are unchanged"
assert_equals \
  "6" \
  "$(mysql_query "SELECT COUNT(*) FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = '$CI_MYSQL_DATABASE' AND TRIGGER_NAME IN ('AuditLog_prevent_update', 'AuditLog_prevent_delete', 'EnergyRecord_prevent_update', 'EnergyRecord_prevent_delete', 'EnergyRecordVersion_prevent_update', 'EnergyRecordVersion_prevent_delete');")" \
  "all six immutable triggers remain installed"

printf 'Writing post-migration nullable and custom fuel rows\n'
mysql_exec <<'SQL'
INSERT INTO `User` (
  `id`, `username`, `displayName`, `passwordHash`, `role`, `status`,
  `mustChangePassword`, `failedLoginCount`, `createdAt`, `updatedAt`
) VALUES
  (
    'ci_2b1_parent_owner', 'ci_2b1_parent_owner', 'CI Parent Owner',
    'ci-placeholder-not-for-authentication',
    'MEMBER', 'ACTIVE', false, 0,
    '2026-07-04 00:00:00.000', '2026-07-04 00:00:00.000'
  ),
  (
    'ci_2b1_version_owner', 'ci_2b1_version_owner', 'CI Version Owner',
    'ci-placeholder-not-for-authentication',
    'MEMBER', 'ACTIVE', false, 0,
    '2026-07-04 00:00:00.000', '2026-07-04 00:00:00.000'
  );

INSERT INTO `EnergyRecord` (
  `id`, `vehicleId`, `type`, `createdByUserId`, `createdAt`
) VALUES
  (
    'ci_2b1_nullable_fuel', 'ci_2b1_vehicle_gas', 'FUEL',
    'ci_2b1_parent_owner', '2026-07-04 01:00:00.000'
  ),
  (
    'ci_2b1_custom_fuel', 'ci_2b1_vehicle_diesel', 'FUEL',
    'ci_2b1_parent_owner', '2026-07-04 02:00:00.000'
  ),
  (
    'ci_2b1_new_charge', 'ci_2b1_vehicle_bev', 'CHARGING',
    'ci_2b1_parent_owner', '2026-07-04 03:00:00.000'
  );

INSERT INTO `EnergyRecordVersion` (
  `id`, `energyRecordId`, `versionNumber`, `occurredAt`, `odometerKm`,
  `quantity`, `totalCost`, `stationName`, `locationName`, `notes`,
  `fuelGrade`, `isFullTank`, `chargingMode`, `startSoc`, `endSoc`,
  `durationMinutes`, `createdByUserId`, `correctionReason`, `createdAt`
) VALUES
  (
    'ci_2b1_nullable_fuel_v1', 'ci_2b1_nullable_fuel', 1,
    '2026-07-04 01:10:00.000', NULL, NULL, 200.00,
    NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
    'ci_2b1_version_owner', NULL, '2026-07-04 01:11:00.000'
  ),
  (
    'ci_2b1_custom_fuel_v1', 'ci_2b1_custom_fuel', 1,
    '2026-07-04 02:10:00.000', 30000.0, 10.000, 100.00,
    'CI Optional Fuel Station', NULL, NULL, 'E10 95#', false,
    NULL, NULL, NULL, NULL,
    'ci_2b1_version_owner', NULL, '2026-07-04 02:11:00.000'
  ),
  (
    'ci_2b1_new_charge_v1', 'ci_2b1_new_charge', 1,
    '2026-07-04 03:10:00.000', 23000.0, 30.000, 45.00,
    'CI Charging Operator', NULL, NULL, NULL, NULL, 'AC', 30, 80, 60,
    'ci_2b1_version_owner', NULL, '2026-07-04 03:11:00.000'
  );
SQL

assert_equals \
  "NULL|NULL|200.00|NULL|NULL|2026-07-04 01:10:00.000" \
  "$(mysql_query "SELECT CONCAT_WS('|', COALESCE(CAST(odometerKm AS CHAR), 'NULL'), COALESCE(CAST(quantity AS CHAR), 'NULL'), totalCost, COALESCE(fuelGrade, 'NULL'), COALESCE(CAST(isFullTank AS CHAR), 'NULL'), DATE_FORMAT(occurredAt, '%Y-%m-%d %H:%i:%s.%f')) FROM \`EnergyRecordVersion\` WHERE id = 'ci_2b1_nullable_fuel_v1';" | sed 's/000000$/000/')" \
  "nullable FUEL Version stores all optional values as NULL"
assert_equals \
  "E10 95#" \
  "$(mysql_query "SELECT fuelGrade FROM \`EnergyRecordVersion\` WHERE id = 'ci_2b1_custom_fuel_v1';")" \
  "arbitrary custom fuel grade is stored exactly"
assert_equals \
  "0" \
  "$(mysql_query "SELECT COUNT(*) FROM \`EnergyRecordVersion\` WHERE fuelGrade = 'OTHER';")" \
  "UI sentinel OTHER is never stored"
assert_equals \
  "CHARGING|23000.0|30.000|45.00|AC" \
  "$(mysql_query "SELECT CONCAT_WS('|', er.type, erv.odometerKm, erv.quantity, erv.totalCost, erv.chargingMode) FROM \`EnergyRecord\` er JOIN \`EnergyRecordVersion\` erv ON erv.energyRecordId = er.id WHERE erv.id = 'ci_2b1_new_charge_v1';")" \
  "complete CHARGING record remains writable"

expect_mysql_failure \
  "duplicate energy version number" \
  "INSERT INTO \`EnergyRecordVersion\`
    (\`id\`, \`energyRecordId\`, \`versionNumber\`, \`occurredAt\`,
     \`odometerKm\`, \`quantity\`, \`totalCost\`, \`createdByUserId\`,
     \`createdAt\`)
   VALUES
    ('ci_2b1_duplicate_v2', 'ci_2b1_old_fuel', 2,
     '2026-07-05 00:00:00.000', NULL, NULL, 1.00,
     'ci_2b1_version_owner', '2026-07-05 00:00:00.000');"

mysql_exec <<'SQL'
INSERT INTO `EnergyRecordVersion` (
  `id`, `energyRecordId`, `versionNumber`, `occurredAt`, `odometerKm`,
  `quantity`, `totalCost`, `fuelGrade`, `isFullTank`, `createdByUserId`,
  `correctionReason`, `createdAt`
) VALUES (
  'ci_2b1_old_fuel_v3', 'ci_2b1_old_fuel', 3,
  '2026-07-05 01:00:00.000', NULL, NULL, 359.00,
  '95#汽油', NULL, 'ci_2b1_version_owner',
  'CI next version', '2026-07-05 01:01:00.000'
);
SQL
assert_equals \
  "3" \
  "$(mysql_query "SELECT COUNT(*) FROM \`EnergyRecordVersion\` WHERE energyRecordId = 'ci_2b1_old_fuel';")" \
  "normal next version append succeeds"
assert_equals \
  "2" \
  "$(mysql_query "SELECT COUNT(*) FROM \`EnergyRecordVersion\` WHERE id IN ('ci_2b1_old_fuel_v1', 'ci_2b1_old_fuel_v2');")" \
  "old Version 1 and Version 2 remain present"

printf 'Validating immutable triggers with real rejected writes\n'
expect_mysql_failure \
  "EnergyRecord update trigger" \
  "UPDATE \`EnergyRecord\` SET \`type\` = 'CHARGING' WHERE \`id\` = 'ci_2b1_old_fuel';"
expect_mysql_failure \
  "EnergyRecord delete trigger" \
  "DELETE FROM \`EnergyRecord\` WHERE \`id\` = 'ci_2b1_old_fuel';"
expect_mysql_failure \
  "EnergyRecordVersion update trigger" \
  "UPDATE \`EnergyRecordVersion\` SET \`totalCost\` = 1.00 WHERE \`id\` = 'ci_2b1_old_fuel_v1';"
expect_mysql_failure \
  "EnergyRecordVersion delete trigger" \
  "DELETE FROM \`EnergyRecordVersion\` WHERE \`id\` = 'ci_2b1_old_fuel_v1';"
expect_mysql_failure \
  "AuditLog update trigger" \
  "UPDATE \`AuditLog\` SET \`targetType\` = 'Changed' WHERE \`id\` = 'ci_2b1_audit';"
expect_mysql_failure \
  "AuditLog delete trigger" \
  "DELETE FROM \`AuditLog\` WHERE \`id\` = 'ci_2b1_audit';"

printf 'Validating runtime RESTRICT behavior\n'
expect_mysql_failure \
  "Vehicle delete with energy records" \
  "DELETE FROM \`Vehicle\` WHERE \`id\` = 'ci_2b1_vehicle_gas';"
expect_mysql_failure \
  "EnergyRecord creator User delete" \
  "DELETE FROM \`User\` WHERE \`id\` = 'ci_2b1_parent_owner';"
expect_mysql_failure \
  "EnergyRecordVersion creator User delete" \
  "DELETE FROM \`User\` WHERE \`id\` = 'ci_2b1_version_owner';"

printf 'Validating Decimal precision, NULL coexistence, sums, and limits\n'
assert_equals \
  "12345.6|45.320|360.00" \
  "$(mysql_query "SELECT CONCAT_WS('|', odometerKm, quantity, totalCost) FROM \`EnergyRecordVersion\` WHERE \`id\` = 'ci_2b1_old_fuel_v1';")" \
  "ordinary Decimal values remain exact"
assert_equals \
  "2" \
  "$(mysql_query "SELECT COUNT(DISTINCT CASE WHEN quantity IS NULL THEN 'NULL' ELSE 'DECIMAL' END) FROM \`EnergyRecordVersion\` WHERE id IN ('ci_2b1_nullable_fuel_v1', 'ci_2b1_custom_fuel_v1');")" \
  "NULL and Decimal quantity values coexist"
assert_equals \
  "10.000" \
  "$(mysql_query "SELECT SUM(quantity) FROM \`EnergyRecordVersion\` WHERE id IN ('ci_2b1_nullable_fuel_v1', 'ci_2b1_custom_fuel_v1');")" \
  "SUM(quantity) ignores NULL and preserves Decimal scale"
assert_equals \
  "300.00" \
  "$(mysql_query "SELECT SUM(totalCost) FROM \`EnergyRecordVersion\` WHERE id IN ('ci_2b1_nullable_fuel_v1', 'ci_2b1_custom_fuel_v1');")" \
  "SUM(totalCost) includes nullable-quantity record costs"

expect_mysql_failure \
  "odometer Decimal integer overflow" \
  "INSERT INTO \`EnergyRecordVersion\`
    (\`id\`, \`energyRecordId\`, \`versionNumber\`, \`occurredAt\`,
     \`odometerKm\`, \`quantity\`, \`totalCost\`, \`createdByUserId\`,
     \`createdAt\`)
   VALUES
    ('ci_2b1_bad_odometer', 'ci_2b1_custom_fuel', 2,
     '2026-07-06 00:00:00.000', 1000000000.0, 1.000, 1.00,
     'ci_2b1_version_owner', '2026-07-06 00:00:00.000');"
expect_mysql_failure \
  "quantity Decimal integer overflow" \
  "INSERT INTO \`EnergyRecordVersion\`
    (\`id\`, \`energyRecordId\`, \`versionNumber\`, \`occurredAt\`,
     \`odometerKm\`, \`quantity\`, \`totalCost\`, \`createdByUserId\`,
     \`createdAt\`)
   VALUES
    ('ci_2b1_bad_quantity', 'ci_2b1_custom_fuel', 2,
     '2026-07-06 00:00:00.000', 1.0, 10000000.000, 1.00,
     'ci_2b1_version_owner', '2026-07-06 00:00:00.000');"
expect_mysql_failure \
  "total cost Decimal integer overflow" \
  "INSERT INTO \`EnergyRecordVersion\`
    (\`id\`, \`energyRecordId\`, \`versionNumber\`, \`occurredAt\`,
     \`odometerKm\`, \`quantity\`, \`totalCost\`, \`createdByUserId\`,
     \`createdAt\`)
   VALUES
    ('ci_2b1_bad_cost', 'ci_2b1_custom_fuel', 2,
     '2026-07-06 00:00:00.000', 1.0, 1.000, 10000000000.00,
     'ci_2b1_version_owner', '2026-07-06 00:00:00.000');"

set +e
mysql_query "
  INSERT INTO \`EnergyRecordVersion\`
    (\`id\`, \`energyRecordId\`, \`versionNumber\`, \`occurredAt\`,
     \`odometerKm\`, \`quantity\`, \`totalCost\`, \`createdByUserId\`,
     \`createdAt\`)
  VALUES
    ('ci_2b1_scale_behavior', 'ci_2b1_custom_fuel', 2,
     '2026-07-06 00:00:00.000', 1.25, 1.0009, 1.999,
     'ci_2b1_version_owner', '2026-07-06 00:00:00.000');
" >"$SCALE_OUTPUT" 2>&1
scale_exit_code=$?
set -e

if [[ "$scale_exit_code" -eq 0 ]]; then
  stored_scale_values="$(
    mysql_query "
      SELECT CONCAT_WS('|', odometerKm, quantity, totalCost)
      FROM \`EnergyRecordVersion\`
      WHERE \`id\` = 'ci_2b1_scale_behavior';
    "
  )"
  printf 'INFO: MySQL accepted direct over-scale SQL and stored rounded values %s\n' \
    "$stored_scale_values"
else
  printf 'INFO: MySQL rejected direct over-scale SQL under its active SQL mode\n'
fi

printf 'Validating migration idempotency\n'
counts_before_second_deploy="$(table_counts)"
pnpm exec prisma migrate deploy --schema prisma/schema.prisma
assert_equals "$counts_before_second_deploy" "$(table_counts)" \
  "second deploy preserves all table counts"
assert_equals \
  "1" \
  "$(mysql_query "SELECT COUNT(*) FROM \`_prisma_migrations\` WHERE \`migration_name\` = '$TARGET_MIGRATION' AND \`finished_at\` IS NOT NULL AND \`rolled_back_at\` IS NULL;")" \
  "Vehicle 2B.1 still has one successful migration row"
assert_equals "0" "$(failed_migration_count)" \
  "second deploy leaves no failed or rolled-back migrations"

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

printf 'Drift command: prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code\n'
printf 'Drift exit code: %s\n' "$drift_exit_code"
if [[ "$drift_exit_code" -ne 0 ]]; then
  printf 'Schema drift detected\n' >&2
  sed -n '1,160p' "$DRIFT_OUTPUT" >&2
  exit 1
fi

if [[ -s "$DRIFT_OUTPUT" ]]; then
  drift_message="$(tr -d '\r\n' <"$DRIFT_OUTPUT")"
  if [[ "$drift_message" != "No difference detected." ]]; then
    printf 'Validation failed: drift output contains structural changes\n' >&2
    sed -n '1,160p' "$DRIFT_OUTPUT" >&2
    exit 1
  fi
fi
printf 'PASS: schema drift check found no structural differences\n'
printf 'PASS: six non-Prisma immutable triggers were independently verified\n'

printf 'Running complete application validation\n'
pnpm prisma:validate
pnpm prisma:generate
pnpm lint
pnpm typecheck
NO_COLOR=1 FORCE_COLOR=0 pnpm test | tee "$TEST_OUTPUT"
grep -Eq 'Test Files[[:space:]]+41 passed' "$TEST_OUTPUT"
grep -Eq 'Tests[[:space:]]+305 passed' "$TEST_OUTPUT"
pnpm format:check
pnpm build
git diff --check

if grep -Eqi \
  'mysql://[^[:space:]]+:[^[:space:]@]+@|DATABASE_URL=|BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY|fcg_session=|passwordHash[=:]|tokenHash[=:]|Cookie:' \
  "$TEST_OUTPUT" "$DRIFT_OUTPUT"; then
  printf 'Validation failed: sensitive output pattern detected\n' >&2
  exit 1
fi
printf 'PASS: captured test and drift output contains no sensitive patterns\n'

final_status="$(git status --short --untracked-files=all)"
if [[ -n "$final_status" ]]; then
  printf 'Validation changed the repository worktree\n' >&2
  printf '%s\n' "$final_status" >&2
  exit 1
fi

printf 'Vehicle 2B.1 MySQL 8 validation completed successfully\n'
