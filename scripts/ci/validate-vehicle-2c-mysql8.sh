#!/usr/bin/env bash
set -Eeuo pipefail

BASELINE_COMMIT="9fec1070625b6f117d806e109fc0ed0f0fa4932b"
TARGET_MIGRATION="20260730223000_vehicle_2c_service_records"
TEMP_ROOT="$(mktemp -d)"
BASELINE_DIR="$TEMP_ROOT/baseline"
DRIFT_OUTPUT="$TEMP_ROOT/drift.sql"
TEST_OUTPUT="$TEMP_ROOT/tests.txt"
SCALE_OUTPUT="$TEMP_ROOT/scale-test.txt"

cleanup() {
  if [[ -n "${CI_MYSQL_PASSWORD:-}" ]]; then
    unset CI_MYSQL_PASSWORD
  fi
  unset DATABASE_URL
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
  CI_MYSQL_USER \
  CI_MYSQL_ROOT_PASSWORD; do
  if [[ -z "${!required_variable:-}" ]]; then
    printf 'Required CI database setting is missing: %s\n' \
      "$required_variable" >&2
    exit 1
  fi
done

printf '::add-mask::%s\n' "$CI_MYSQL_ROOT_PASSWORD"
CI_MYSQL_PASSWORD="$(openssl rand -hex 24)"
printf '::add-mask::%s\n' "$CI_MYSQL_PASSWORD"

mysql_root_exec() {
  docker exec \
    -e MYSQL_PWD="$CI_MYSQL_ROOT_PASSWORD" \
    -i "$CI_MYSQL_CONTAINER_ID" \
    mysql \
    --no-defaults \
    --protocol=SOCKET \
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

snapshot_table() {
  local table_name="$1"
  local expression="$2"
  local ordering="$3"

  mysql_query "
    SET SESSION group_concat_max_len = 100000;
    SELECT COALESCE(
      GROUP_CONCAT($expression ORDER BY $ordering SEPARATOR ';'),
      '<EMPTY>'
    )
    FROM \`$table_name\`;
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
    SELECT CONCAT(
      MIN(NON_UNIQUE), ':',
      GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX SEPARATOR ',')
    )
    FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE'
      AND TABLE_NAME = '$table_name'
      AND INDEX_NAME = '$index_name';
  "
}

foreign_key_contract() {
  local table_filter="$1"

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
      AND k.TABLE_NAME IN ($table_filter)
      AND k.REFERENCED_TABLE_NAME IS NOT NULL;
  "
}

trigger_contract() {
  local trigger_filter="$1"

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
      AND TRIGGER_NAME IN ($trigger_filter);
  "
}

column_signature() {
  local table_name="$1"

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
      AND TABLE_NAME = '$table_name';
  "
}

column_shape() {
  local table_name="$1"
  local column_name="$2"

  mysql_query "
    SELECT CONCAT(
      COLUMN_TYPE, '|', IS_NULLABLE, '|',
      COALESCE(CHARACTER_SET_NAME, '<NONE>'), '|',
      COALESCE(COLLATION_NAME, '<NONE>')
    )
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE'
      AND TABLE_NAME = '$table_name'
      AND COLUMN_NAME = '$column_name';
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
test ! -e "$BASELINE_DIR/.github/workflows/vehicle-2c-mysql8-validation.yml"
test ! -e "$BASELINE_DIR/scripts/ci/validate-vehicle-2c-mysql8.sh"
test ! -e "$BASELINE_DIR/.env"
test ! -e "$BASELINE_DIR/.env.local"
if grep -Eq 'model (ServiceRecord|ServiceRecordVersion)' \
  "$BASELINE_DIR/prisma/schema.prisma"; then
  printf 'Validation failed: baseline already contains service-record models\n' >&2
  exit 1
fi

baseline_migrations="$(
  find "$BASELINE_DIR/prisma/migrations" \
    -mindepth 2 \
    -maxdepth 2 \
    -type f \
    -name migration.sql \
    -print \
    | sort
)"
expected_baseline_migrations="$(
  printf '%s\n' \
    "$BASELINE_DIR/prisma/migrations/20260729094500_auth_core/migration.sql" \
    "$BASELINE_DIR/prisma/migrations/20260729230000_add_user_management_audit_actions/migration.sql" \
    "$BASELINE_DIR/prisma/migrations/20260730013000_vehicle_2a/migration.sql" \
    "$BASELINE_DIR/prisma/migrations/20260730120000_vehicle_2b_energy_records/migration.sql" \
    "$BASELINE_DIR/prisma/migrations/20260730195000_vehicle_2b1_optional_fuel_fields/migration.sql"
)"
assert_equals "$expected_baseline_migrations" "$baseline_migrations" \
  "baseline contains exactly the five fixed historical migrations"

printf 'Applying five historical migrations\n'
pnpm exec prisma migrate deploy \
  --schema "$BASELINE_DIR/prisma/schema.prisma"
pnpm exec prisma migrate status \
  --schema "$BASELINE_DIR/prisma/schema.prisma"

assert_equals "5" "$(successful_migration_count)" \
  "all five historical migrations applied"
assert_equals "0" "$(failed_migration_count)" \
  "baseline migration history has no failures or rollbacks"
assert_equals \
  "0" \
  "$(mysql_query "SELECT COUNT(*) FROM \`_prisma_migrations\` WHERE \`migration_name\` = '$TARGET_MIGRATION';")" \
  "Vehicle 2C is absent from baseline migration history"

printf 'Writing synthetic pre-migration baseline rows\n'
mysql_exec <<'SQL'
INSERT INTO `User` (
  `id`, `username`, `displayName`, `passwordHash`, `role`, `status`,
  `mustChangePassword`, `failedLoginCount`, `createdAt`, `updatedAt`
) VALUES
  (
    'ci_2c_super_admin', 'ci_2c_super_admin', 'CI 2C Super Admin',
    'ci-placeholder-not-for-authentication',
    'SUPER_ADMIN', 'ACTIVE', false, 0,
    '2026-07-01 00:00:00.000', '2026-07-01 00:00:00.000'
  ),
  (
    'ci_2c_family_admin', 'ci_2c_family_admin', 'CI 2C Family Admin',
    'ci-placeholder-not-for-authentication',
    'FAMILY_ADMIN', 'ACTIVE', false, 0,
    '2026-07-01 00:00:00.000', '2026-07-01 00:00:00.000'
  ),
  (
    'ci_2c_member', 'ci_2c_member', 'CI 2C Member',
    'ci-placeholder-not-for-authentication',
    'MEMBER', 'ACTIVE', false, 0,
    '2026-07-01 00:00:00.000', '2026-07-01 00:00:00.000'
  );

UPDATE `SystemState`
SET
  `superAdminBootstrappedAt` = '2026-07-01 00:00:00.000',
  `superAdminUserId` = 'ci_2c_super_admin',
  `updatedAt` = '2026-07-01 00:00:00.000'
WHERE `id` = 'global';

INSERT INTO `Session` (
  `id`, `userId`, `tokenHash`, `expiresAt`, `createdAt`, `lastSeenAt`,
  `revokedAt`, `ipAddress`, `userAgent`
) VALUES (
  'ci_2c_session', 'ci_2c_super_admin',
  'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
  '2026-12-31 00:00:00.000', '2026-07-01 00:01:00.000',
  '2026-07-01 00:01:00.000', NULL, NULL, 'CI synthetic agent'
);

INSERT INTO `LoginAttempt` (
  `id`, `userId`, `username`, `success`, `failureReason`,
  `ipAddress`, `userAgent`, `createdAt`
) VALUES (
  'ci_2c_login_attempt', 'ci_2c_super_admin', 'ci_2c_super_admin',
  true, NULL, NULL, 'CI synthetic agent', '2026-07-01 00:02:00.000'
);

INSERT INTO `AuditLog` (
  `id`, `actorUserId`, `action`, `targetType`, `targetId`,
  `metadata`, `ipAddress`, `createdAt`
) VALUES (
  'ci_2c_audit_login', 'ci_2c_super_admin', 'LOGIN_SUCCESS',
  'Session', 'ci_2c_session', JSON_OBJECT('source', 'ci-synthetic'),
  NULL, '2026-07-01 00:03:00.000'
);

INSERT INTO `Vehicle` (
  `id`, `name`, `brand`, `model`, `modelYear`, `licensePlate`, `vin`,
  `powertrain`, `color`, `purchaseDate`, `notes`, `status`, `archivedAt`,
  `createdAt`, `updatedAt`
) VALUES
  (
    'ci_2c_vehicle_active', 'CI Active Gasoline', 'CI Brand', 'CI Model A',
    2026, NULL, NULL, 'GASOLINE', 'Blue', NULL, 'CI synthetic only',
    'ACTIVE', NULL, '2026-07-01 01:00:00.000', '2026-07-01 01:00:00.000'
  ),
  (
    'ci_2c_vehicle_archived', 'CI Archived Gasoline', 'CI Brand', 'CI Model B',
    2025, NULL, NULL, 'GASOLINE', 'Gray', NULL, 'CI synthetic only',
    'ARCHIVED', '2026-07-02 00:00:00.000',
    '2026-07-01 01:01:00.000', '2026-07-02 00:00:00.000'
  ),
  (
    'ci_2c_vehicle_bev', 'CI Active Electric', 'CI Brand', 'CI Model C',
    2026, NULL, NULL, 'BATTERY_ELECTRIC', 'White', NULL,
    'CI synthetic only', 'ACTIVE', NULL,
    '2026-07-01 01:02:00.000', '2026-07-01 01:02:00.000'
  );

INSERT INTO `VehicleAccess` (`id`, `vehicleId`, `userId`, `createdAt`) VALUES
  (
    'ci_2c_access_active_member', 'ci_2c_vehicle_active', 'ci_2c_member',
    '2026-07-01 02:00:00.000'
  ),
  (
    'ci_2c_access_archived_member', 'ci_2c_vehicle_archived', 'ci_2c_member',
    '2026-07-01 02:01:00.000'
  ),
  (
    'ci_2c_access_bev_admin', 'ci_2c_vehicle_bev', 'ci_2c_family_admin',
    '2026-07-01 02:02:00.000'
  );

INSERT INTO `EnergyRecord` (
  `id`, `vehicleId`, `type`, `createdByUserId`, `createdAt`
) VALUES
  (
    'ci_2c_energy_fuel', 'ci_2c_vehicle_active', 'FUEL',
    'ci_2c_member', '2026-07-03 00:00:00.000'
  ),
  (
    'ci_2c_energy_charge', 'ci_2c_vehicle_bev', 'CHARGING',
    'ci_2c_family_admin', '2026-07-03 00:01:00.000'
  );

INSERT INTO `EnergyRecordVersion` (
  `id`, `energyRecordId`, `versionNumber`, `occurredAt`, `odometerKm`,
  `quantity`, `totalCost`, `stationName`, `locationName`, `notes`,
  `fuelGrade`, `isFullTank`, `chargingMode`, `startSoc`, `endSoc`,
  `durationMinutes`, `createdByUserId`, `correctionReason`, `createdAt`
) VALUES
  (
    'ci_2c_fuel_v1', 'ci_2c_energy_fuel', 1,
    '2026-07-03 08:00:00.000', NULL, NULL, 200.00,
    'CI Fuel Station', 'CI Test Location', 'CI nullable fuel record',
    '95#汽油', NULL, NULL, NULL, NULL, NULL,
    'ci_2c_member', NULL, '2026-07-03 08:01:00.000'
  ),
  (
    'ci_2c_fuel_v2', 'ci_2c_energy_fuel', 2,
    '2026-07-03 08:00:00.000', NULL, NULL, 200.00,
    'CI Corrected Fuel Station', 'CI Test Location', 'CI retained history',
    '95#汽油', NULL, NULL, NULL, NULL, NULL,
    'ci_2c_super_admin', 'CI synthetic correction',
    '2026-07-03 08:02:00.000'
  ),
  (
    'ci_2c_charge_v1', 'ci_2c_energy_charge', 1,
    '2026-07-03 09:00:00.000', 22345.6, 52.600, 68.50,
    'CI Charging Station', 'CI Test Location', 'CI charging record',
    NULL, NULL, 'DC', 20, 90, 45,
    'ci_2c_family_admin', NULL, '2026-07-03 09:01:00.000'
  );
SQL

pre_counts="$(table_counts)"
assert_equals \
  "User=3,Session=1,LoginAttempt=1,AuditLog=1,SystemState=1,Vehicle=3,VehicleAccess=3,EnergyRecord=2,EnergyRecordVersion=3" \
  "$pre_counts" \
  "pre-migration old-table row counts"
assert_equals \
  "0" \
  "$(mysql_query "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME IN ('ServiceRecord', 'ServiceRecordVersion');")" \
  "service-record tables do not exist before migration"

audit_enum_before="$(column_shape "AuditLog" "action")"
audit_enum_type_before="${audit_enum_before%%|*}"
audit_enum_commas_before="$(printf '%s' "$audit_enum_type_before" | tr -cd ',' | wc -c | tr -d ' ')"
assert_equals "17" "$((audit_enum_commas_before + 1))" \
  "baseline AuditAction contains 17 values"

old_trigger_filter="'AuditLog_prevent_update','AuditLog_prevent_delete','EnergyRecord_prevent_update','EnergyRecord_prevent_delete','EnergyRecordVersion_prevent_update','EnergyRecordVersion_prevent_delete'"
old_trigger_before="$(trigger_contract "$old_trigger_filter")"
assert_equals \
  "6" \
  "$(mysql_query "SELECT COUNT(*) FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = '$CI_MYSQL_DATABASE' AND TRIGGER_NAME IN ($old_trigger_filter);")" \
  "six old immutable triggers exist before migration"

energy_record_indexes_before="$(index_contract "EnergyRecord")"
energy_version_indexes_before="$(index_contract "EnergyRecordVersion")"
energy_foreign_keys_before="$(foreign_key_contract "'EnergyRecord','EnergyRecordVersion'")"

user_snapshot_before="$(snapshot_table "User" "CONCAT_WS('|', id, username, displayName, role, status, mustChangePassword, failedLoginCount, COALESCE(DATE_FORMAT(lockedUntil, '%Y-%m-%d %H:%i:%s.%f'), '<NULL>'), COALESCE(DATE_FORMAT(lastLoginAt, '%Y-%m-%d %H:%i:%s.%f'), '<NULL>'), COALESCE(DATE_FORMAT(passwordChangedAt, '%Y-%m-%d %H:%i:%s.%f'), '<NULL>'), DATE_FORMAT(createdAt, '%Y-%m-%d %H:%i:%s.%f'), DATE_FORMAT(updatedAt, '%Y-%m-%d %H:%i:%s.%f'))" "id")"
session_snapshot_before="$(snapshot_table "Session" "CONCAT_WS('|', id, userId, DATE_FORMAT(expiresAt, '%Y-%m-%d %H:%i:%s.%f'), DATE_FORMAT(createdAt, '%Y-%m-%d %H:%i:%s.%f'), DATE_FORMAT(lastSeenAt, '%Y-%m-%d %H:%i:%s.%f'), COALESCE(DATE_FORMAT(revokedAt, '%Y-%m-%d %H:%i:%s.%f'), '<NULL>'), COALESCE(ipAddress, '<NULL>'), COALESCE(userAgent, '<NULL>'))" "id")"
login_snapshot_before="$(snapshot_table "LoginAttempt" "CONCAT_WS('|', id, COALESCE(userId, '<NULL>'), username, success, COALESCE(failureReason, '<NULL>'), COALESCE(ipAddress, '<NULL>'), COALESCE(userAgent, '<NULL>'), DATE_FORMAT(createdAt, '%Y-%m-%d %H:%i:%s.%f'))" "id")"
audit_snapshot_before="$(snapshot_table "AuditLog" "CONCAT_WS('|', id, COALESCE(actorUserId, '<NULL>'), action, targetType, COALESCE(targetId, '<NULL>'), COALESCE(JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.source')), '<NULL>'), COALESCE(ipAddress, '<NULL>'), DATE_FORMAT(createdAt, '%Y-%m-%d %H:%i:%s.%f'))" "id")"
state_snapshot_before="$(snapshot_table "SystemState" "CONCAT_WS('|', id, COALESCE(DATE_FORMAT(superAdminBootstrappedAt, '%Y-%m-%d %H:%i:%s.%f'), '<NULL>'), COALESCE(superAdminUserId, '<NULL>'), DATE_FORMAT(createdAt, '%Y-%m-%d %H:%i:%s.%f'), DATE_FORMAT(updatedAt, '%Y-%m-%d %H:%i:%s.%f'))" "id")"
vehicle_snapshot_before="$(snapshot_table "Vehicle" "CONCAT_WS('|', id, name, brand, model, COALESCE(modelYear, '<NULL>'), powertrain, COALESCE(color, '<NULL>'), COALESCE(DATE_FORMAT(purchaseDate, '%Y-%m-%d'), '<NULL>'), COALESCE(notes, '<NULL>'), status, COALESCE(DATE_FORMAT(archivedAt, '%Y-%m-%d %H:%i:%s.%f'), '<NULL>'), DATE_FORMAT(createdAt, '%Y-%m-%d %H:%i:%s.%f'), DATE_FORMAT(updatedAt, '%Y-%m-%d %H:%i:%s.%f'))" "id")"
access_snapshot_before="$(snapshot_table "VehicleAccess" "CONCAT_WS('|', id, vehicleId, userId, DATE_FORMAT(createdAt, '%Y-%m-%d %H:%i:%s.%f'))" "id")"
energy_snapshot_before="$(snapshot_table "EnergyRecord" "CONCAT_WS('|', id, vehicleId, type, createdByUserId, DATE_FORMAT(createdAt, '%Y-%m-%d %H:%i:%s.%f'))" "id")"
energy_version_snapshot_before="$(snapshot_table "EnergyRecordVersion" "CONCAT_WS('|', id, energyRecordId, versionNumber, DATE_FORMAT(occurredAt, '%Y-%m-%d %H:%i:%s.%f'), COALESCE(CAST(odometerKm AS CHAR), '<NULL>'), COALESCE(CAST(quantity AS CHAR), '<NULL>'), CAST(totalCost AS CHAR), COALESCE(stationName, '<NULL>'), COALESCE(locationName, '<NULL>'), COALESCE(notes, '<NULL>'), COALESCE(fuelGrade, '<NULL>'), COALESCE(isFullTank, '<NULL>'), COALESCE(chargingMode, '<NULL>'), COALESCE(startSoc, '<NULL>'), COALESCE(endSoc, '<NULL>'), COALESCE(durationMinutes, '<NULL>'), createdByUserId, COALESCE(correctionReason, '<NULL>'), DATE_FORMAT(createdAt, '%Y-%m-%d %H:%i:%s.%f'))" "id")"
migration_snapshot_before="$(snapshot_table "_prisma_migrations" "CONCAT_WS('|', migration_name, COALESCE(DATE_FORMAT(finished_at, '%Y-%m-%d %H:%i:%s.%f'), '<NULL>'), COALESCE(DATE_FORMAT(rolled_back_at, '%Y-%m-%d %H:%i:%s.%f'), '<NULL>'), applied_steps_count)" "migration_name")"

printf 'Applying Vehicle 2C migration\n'
pnpm exec prisma migrate deploy --schema prisma/schema.prisma
pnpm exec prisma migrate status --schema prisma/schema.prisma

assert_equals "6" "$(successful_migration_count)" \
  "six total migrations applied after Vehicle 2C"
assert_equals "0" "$(failed_migration_count)" \
  "migration history remains free of failures or rollbacks"
assert_equals \
  "1" \
  "$(mysql_query "SELECT COUNT(*) FROM \`_prisma_migrations\` WHERE \`migration_name\` = '$TARGET_MIGRATION' AND \`finished_at\` IS NOT NULL AND \`rolled_back_at\` IS NULL;")" \
  "Vehicle 2C has one successful migration record"

post_counts="$(table_counts)"
assert_equals "$pre_counts" "$post_counts" \
  "all old-table row counts are unchanged"
assert_equals "$user_snapshot_before" "$(snapshot_table "User" "CONCAT_WS('|', id, username, displayName, role, status, mustChangePassword, failedLoginCount, COALESCE(DATE_FORMAT(lockedUntil, '%Y-%m-%d %H:%i:%s.%f'), '<NULL>'), COALESCE(DATE_FORMAT(lastLoginAt, '%Y-%m-%d %H:%i:%s.%f'), '<NULL>'), COALESCE(DATE_FORMAT(passwordChangedAt, '%Y-%m-%d %H:%i:%s.%f'), '<NULL>'), DATE_FORMAT(createdAt, '%Y-%m-%d %H:%i:%s.%f'), DATE_FORMAT(updatedAt, '%Y-%m-%d %H:%i:%s.%f'))" "id")" "User fields remain unchanged"
assert_equals "$session_snapshot_before" "$(snapshot_table "Session" "CONCAT_WS('|', id, userId, DATE_FORMAT(expiresAt, '%Y-%m-%d %H:%i:%s.%f'), DATE_FORMAT(createdAt, '%Y-%m-%d %H:%i:%s.%f'), DATE_FORMAT(lastSeenAt, '%Y-%m-%d %H:%i:%s.%f'), COALESCE(DATE_FORMAT(revokedAt, '%Y-%m-%d %H:%i:%s.%f'), '<NULL>'), COALESCE(ipAddress, '<NULL>'), COALESCE(userAgent, '<NULL>'))" "id")" "Session non-secret fields remain unchanged"
assert_equals "$login_snapshot_before" "$(snapshot_table "LoginAttempt" "CONCAT_WS('|', id, COALESCE(userId, '<NULL>'), username, success, COALESCE(failureReason, '<NULL>'), COALESCE(ipAddress, '<NULL>'), COALESCE(userAgent, '<NULL>'), DATE_FORMAT(createdAt, '%Y-%m-%d %H:%i:%s.%f'))" "id")" "LoginAttempt fields remain unchanged"
assert_equals "$audit_snapshot_before" "$(snapshot_table "AuditLog" "CONCAT_WS('|', id, COALESCE(actorUserId, '<NULL>'), action, targetType, COALESCE(targetId, '<NULL>'), COALESCE(JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.source')), '<NULL>'), COALESCE(ipAddress, '<NULL>'), DATE_FORMAT(createdAt, '%Y-%m-%d %H:%i:%s.%f'))" "id")" "AuditLog fields remain unchanged"
assert_equals "$state_snapshot_before" "$(snapshot_table "SystemState" "CONCAT_WS('|', id, COALESCE(DATE_FORMAT(superAdminBootstrappedAt, '%Y-%m-%d %H:%i:%s.%f'), '<NULL>'), COALESCE(superAdminUserId, '<NULL>'), DATE_FORMAT(createdAt, '%Y-%m-%d %H:%i:%s.%f'), DATE_FORMAT(updatedAt, '%Y-%m-%d %H:%i:%s.%f'))" "id")" "SystemState fields remain unchanged"
assert_equals "$vehicle_snapshot_before" "$(snapshot_table "Vehicle" "CONCAT_WS('|', id, name, brand, model, COALESCE(modelYear, '<NULL>'), powertrain, COALESCE(color, '<NULL>'), COALESCE(DATE_FORMAT(purchaseDate, '%Y-%m-%d'), '<NULL>'), COALESCE(notes, '<NULL>'), status, COALESCE(DATE_FORMAT(archivedAt, '%Y-%m-%d %H:%i:%s.%f'), '<NULL>'), DATE_FORMAT(createdAt, '%Y-%m-%d %H:%i:%s.%f'), DATE_FORMAT(updatedAt, '%Y-%m-%d %H:%i:%s.%f'))" "id")" "Vehicle fields remain unchanged"
assert_equals "$access_snapshot_before" "$(snapshot_table "VehicleAccess" "CONCAT_WS('|', id, vehicleId, userId, DATE_FORMAT(createdAt, '%Y-%m-%d %H:%i:%s.%f'))" "id")" "VehicleAccess fields remain unchanged"
assert_equals "$energy_snapshot_before" "$(snapshot_table "EnergyRecord" "CONCAT_WS('|', id, vehicleId, type, createdByUserId, DATE_FORMAT(createdAt, '%Y-%m-%d %H:%i:%s.%f'))" "id")" "EnergyRecord fields remain unchanged"
assert_equals "$energy_version_snapshot_before" "$(snapshot_table "EnergyRecordVersion" "CONCAT_WS('|', id, energyRecordId, versionNumber, DATE_FORMAT(occurredAt, '%Y-%m-%d %H:%i:%s.%f'), COALESCE(CAST(odometerKm AS CHAR), '<NULL>'), COALESCE(CAST(quantity AS CHAR), '<NULL>'), CAST(totalCost AS CHAR), COALESCE(stationName, '<NULL>'), COALESCE(locationName, '<NULL>'), COALESCE(notes, '<NULL>'), COALESCE(fuelGrade, '<NULL>'), COALESCE(isFullTank, '<NULL>'), COALESCE(chargingMode, '<NULL>'), COALESCE(startSoc, '<NULL>'), COALESCE(endSoc, '<NULL>'), COALESCE(durationMinutes, '<NULL>'), createdByUserId, COALESCE(correctionReason, '<NULL>'), DATE_FORMAT(createdAt, '%Y-%m-%d %H:%i:%s.%f'))" "id")" "EnergyRecordVersion fields and nullable decimals remain unchanged"
assert_contains "$(snapshot_table "_prisma_migrations" "CONCAT_WS('|', migration_name, COALESCE(DATE_FORMAT(finished_at, '%Y-%m-%d %H:%i:%s.%f'), '<NULL>'), COALESCE(DATE_FORMAT(rolled_back_at, '%Y-%m-%d %H:%i:%s.%f'), '<NULL>'), applied_steps_count)" "migration_name")" "$migration_snapshot_before" "historical migration rows remain present"

assert_equals "$energy_record_indexes_before" "$(index_contract "EnergyRecord")" \
  "EnergyRecord indexes remain byte-for-byte equivalent"
assert_equals "$energy_version_indexes_before" "$(index_contract "EnergyRecordVersion")" \
  "EnergyRecordVersion indexes remain byte-for-byte equivalent"
assert_equals "$energy_foreign_keys_before" "$(foreign_key_contract "'EnergyRecord','EnergyRecordVersion'")" \
  "old energy foreign keys remain unchanged"
assert_equals "$old_trigger_before" "$(trigger_contract "$old_trigger_filter")" \
  "old AuditLog and Energy trigger contracts remain unchanged"

audit_enum_after="$(column_shape "AuditLog" "action")"
audit_enum_type_after="${audit_enum_after%%|*}"
audit_enum_commas_after="$(printf '%s' "$audit_enum_type_after" | tr -cd ',' | wc -c | tr -d ' ')"
assert_equals "19" "$((audit_enum_commas_after + 1))" \
  "final AuditAction contains exactly 19 values"
for old_action in \
  LOGIN_SUCCESS LOGIN_FAILED LOGOUT PASSWORD_CHANGED SUPER_ADMIN_BOOTSTRAPPED \
  SESSION_REVOKED USER_CREATED USER_UPDATED USER_STATUS_CHANGED \
  USER_PASSWORD_RESET VEHICLE_CREATED VEHICLE_UPDATED VEHICLE_STATUS_CHANGED \
  VEHICLE_ACCESS_GRANTED VEHICLE_ACCESS_REVOKED ENERGY_RECORD_CREATED \
  ENERGY_RECORD_CORRECTED; do
  assert_contains "$audit_enum_type_after" "'$old_action'" \
    "AuditAction retains $old_action"
done
assert_contains "$audit_enum_type_after" "'SERVICE_RECORD_CREATED'" \
  "AuditAction adds SERVICE_RECORD_CREATED"
assert_contains "$audit_enum_type_after" "'SERVICE_RECORD_CORRECTED'" \
  "AuditAction adds SERVICE_RECORD_CORRECTED"

mysql_exec <<'SQL'
INSERT INTO `AuditLog` (
  `id`, `actorUserId`, `action`, `targetType`, `targetId`,
  `metadata`, `ipAddress`, `createdAt`
) VALUES
  (
    'ci_2c_audit_service_create', 'ci_2c_super_admin',
    'SERVICE_RECORD_CREATED', 'ServiceRecord', 'ci_2c_service_a',
    JSON_OBJECT('source', 'ci-synthetic'), NULL, '2026-07-04 00:00:00.000'
  ),
  (
    'ci_2c_audit_service_correct', 'ci_2c_super_admin',
    'SERVICE_RECORD_CORRECTED', 'ServiceRecord', 'ci_2c_service_a',
    JSON_OBJECT('source', 'ci-synthetic'), NULL, '2026-07-04 00:01:00.000'
  );
SQL
assert_equals "2" "$(mysql_query "SELECT COUNT(*) FROM \`AuditLog\` WHERE \`action\` IN ('SERVICE_RECORD_CREATED', 'SERVICE_RECORD_CORRECTED');")" \
  "both new AuditAction values accept real inserts"
expect_mysql_failure \
  "invalid AuditAction" \
  "INSERT INTO \`AuditLog\` (\`id\`, \`action\`, \`targetType\`, \`createdAt\`) VALUES ('ci_2c_invalid_audit', 'SERVICE_RECORD_UNKNOWN', 'CI', '2026-07-04 00:02:00.000');"

printf 'ServiceRecord DDL contract:\n'
mysql_query "SHOW CREATE TABLE \`ServiceRecord\`;"
printf 'ServiceRecordVersion DDL contract:\n'
mysql_query "SHOW CREATE TABLE \`ServiceRecordVersion\`;"
printf 'ServiceRecord full columns:\n'
mysql_query "SHOW FULL COLUMNS FROM \`ServiceRecord\`;"
printf 'ServiceRecordVersion full columns:\n'
mysql_query "SHOW FULL COLUMNS FROM \`ServiceRecordVersion\`;"

service_parent_signature="$(column_signature "ServiceRecord")"
service_version_signature="$(column_signature "ServiceRecordVersion")"
assert_contains "$service_parent_signature" "1:id|varchar(30)|NO" "ServiceRecord.id contract"
assert_contains "$service_parent_signature" "2:vehicleId|varchar(30)|NO" "ServiceRecord.vehicleId contract"
assert_contains "$service_parent_signature" "3:createdByUserId|varchar(30)|NO" "ServiceRecord.createdByUserId contract"
assert_contains "$service_parent_signature" "4:createdAt|datetime(3)|NO" "ServiceRecord.createdAt contract"
assert_contains "$service_version_signature" "1:id|varchar(30)|NO" "ServiceRecordVersion.id contract"
assert_contains "$service_version_signature" "2:serviceRecordId|varchar(30)|NO" "ServiceRecordVersion.serviceRecordId contract"
assert_contains "$service_version_signature" "3:versionNumber|int|NO" "ServiceRecordVersion.versionNumber contract"
assert_contains "$service_version_signature" "4:type|enum('MAINTENANCE','REPAIR')|NO" "ServiceRecordVersion.type contract"
assert_contains "$service_version_signature" "5:occurredAt|datetime(3)|NO" "ServiceRecordVersion.occurredAt contract"
assert_contains "$service_version_signature" "6:odometerKm|decimal(10,1)|YES" "ServiceRecordVersion.odometerKm contract"
assert_contains "$service_version_signature" "7:title|varchar(120)|NO" "ServiceRecordVersion.title contract"
assert_contains "$service_version_signature" "8:totalCost|decimal(12,2)|NO" "ServiceRecordVersion.totalCost contract"
assert_contains "$service_version_signature" "9:providerName|varchar(120)|YES" "ServiceRecordVersion.providerName contract"
assert_contains "$service_version_signature" "10:locationName|varchar(160)|YES" "ServiceRecordVersion.locationName contract"
assert_contains "$service_version_signature" "11:description|text|YES" "ServiceRecordVersion.description contract"
assert_contains "$service_version_signature" "12:notes|text|YES" "ServiceRecordVersion.notes contract"
assert_contains "$service_version_signature" "13:createdByUserId|varchar(30)|NO" "ServiceRecordVersion creator contract"
assert_contains "$service_version_signature" "14:correctionReason|varchar(500)|YES" "ServiceRecordVersion correction reason contract"
assert_contains "$service_version_signature" "15:createdAt|datetime(3)|NO" "ServiceRecordVersion.createdAt contract"
assert_equals "utf8mb4_unicode_ci" "$(mysql_query "SELECT TABLE_COLLATION FROM information_schema.TABLES WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'ServiceRecord';")" "ServiceRecord collation"
assert_equals "utf8mb4_unicode_ci" "$(mysql_query "SELECT TABLE_COLLATION FROM information_schema.TABLES WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'ServiceRecordVersion';")" "ServiceRecordVersion collation"

assert_equals "3" "$(mysql_query "SELECT COUNT(DISTINCT INDEX_NAME) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'ServiceRecord';")" \
  "ServiceRecord has exactly three indexes"
assert_equals "0:id" "$(index_columns "ServiceRecord" "PRIMARY")" \
  "ServiceRecord primary key"
assert_equals "1:vehicleId,createdAt" "$(index_columns "ServiceRecord" "ServiceRecord_vehicleId_createdAt_idx")" \
  "ServiceRecord vehicle index"
assert_equals "1:createdByUserId,createdAt" "$(index_columns "ServiceRecord" "ServiceRecord_createdByUserId_createdAt_idx")" \
  "ServiceRecord creator index"
assert_equals "5" "$(mysql_query "SELECT COUNT(DISTINCT INDEX_NAME) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'ServiceRecordVersion';")" \
  "ServiceRecordVersion has exactly five indexes"
assert_equals "0:id" "$(index_columns "ServiceRecordVersion" "PRIMARY")" \
  "ServiceRecordVersion primary key"
assert_equals "0:serviceRecordId,versionNumber" "$(index_columns "ServiceRecordVersion" "ServiceRecordVersion_serviceRecordId_versionNumber_key")" \
  "ServiceRecordVersion unique version index"
assert_equals "1:serviceRecordId,createdAt" "$(index_columns "ServiceRecordVersion" "ServiceRecordVersion_serviceRecordId_createdAt_idx")" \
  "ServiceRecordVersion parent history index"
assert_equals "1:type,occurredAt" "$(index_columns "ServiceRecordVersion" "ServiceRecordVersion_type_occurredAt_idx")" \
  "ServiceRecordVersion type/date index"
assert_equals "1:createdByUserId,createdAt" "$(index_columns "ServiceRecordVersion" "ServiceRecordVersion_createdByUserId_createdAt_idx")" \
  "ServiceRecordVersion creator index"

service_fks="$(foreign_key_contract "'ServiceRecord','ServiceRecordVersion'")"
assert_equals "4" "$(mysql_query "SELECT COUNT(*) FROM information_schema.KEY_COLUMN_USAGE WHERE CONSTRAINT_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME IN ('ServiceRecord', 'ServiceRecordVersion') AND REFERENCED_TABLE_NAME IS NOT NULL;")" \
  "exactly four service-record foreign keys"
assert_contains "$service_fks" "ServiceRecord.ServiceRecord_vehicleId_fkey|vehicleId|Vehicle.id|RESTRICT|CASCADE" "ServiceRecord vehicle foreign key"
assert_contains "$service_fks" "ServiceRecord.ServiceRecord_createdByUserId_fkey|createdByUserId|User.id|RESTRICT|CASCADE" "ServiceRecord creator foreign key"
assert_contains "$service_fks" "ServiceRecordVersion.ServiceRecordVersion_serviceRecordId_fkey|serviceRecordId|ServiceRecord.id|RESTRICT|CASCADE" "ServiceRecordVersion parent foreign key"
assert_contains "$service_fks" "ServiceRecordVersion.ServiceRecordVersion_createdByUserId_fkey|createdByUserId|User.id|RESTRICT|CASCADE" "ServiceRecordVersion creator foreign key"

new_trigger_filter="'ServiceRecord_prevent_update','ServiceRecord_prevent_delete','ServiceRecordVersion_prevent_update','ServiceRecordVersion_prevent_delete'"
new_triggers="$(trigger_contract "$new_trigger_filter")"
assert_equals "4" "$(mysql_query "SELECT COUNT(*) FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = '$CI_MYSQL_DATABASE' AND TRIGGER_NAME IN ($new_trigger_filter);")" \
  "exactly four new immutable triggers"
for trigger_name in \
  ServiceRecord_prevent_update \
  ServiceRecord_prevent_delete \
  ServiceRecordVersion_prevent_update \
  ServiceRecordVersion_prevent_delete; do
  assert_contains "$new_triggers" "$trigger_name|" "$trigger_name exists"
done
assert_contains "$new_triggers" "|BEFORE|UPDATE|" "new UPDATE triggers run BEFORE"
assert_contains "$new_triggers" "|BEFORE|DELETE|" "new DELETE triggers run BEFORE"
assert_contains "$new_triggers" "SIGNAL SQLSTATE '45000'" "new triggers signal SQLSTATE 45000"

printf 'Writing service-record parents and immutable versions\n'
mysql_exec <<'SQL'
INSERT INTO `User` (
  `id`, `username`, `displayName`, `passwordHash`, `role`, `status`,
  `mustChangePassword`, `failedLoginCount`, `createdAt`, `updatedAt`
) VALUES
  (
    'ci_2c_parent_owner', 'ci_2c_parent_owner', 'CI Parent Owner',
    'ci-placeholder-not-for-authentication',
    'MEMBER', 'ACTIVE', false, 0,
    '2026-07-04 01:00:00.000', '2026-07-04 01:00:00.000'
  ),
  (
    'ci_2c_version_owner', 'ci_2c_version_owner', 'CI Version Owner',
    'ci-placeholder-not-for-authentication',
    'SUPER_ADMIN', 'ACTIVE', false, 0,
    '2026-07-04 01:01:00.000', '2026-07-04 01:01:00.000'
  );

INSERT INTO `ServiceRecord` (
  `id`, `vehicleId`, `createdByUserId`, `createdAt`
) VALUES
  (
    'ci_2c_service_a', 'ci_2c_vehicle_active',
    'ci_2c_parent_owner', '2026-07-05 00:00:00.000'
  ),
  (
    'ci_2c_service_b', 'ci_2c_vehicle_active',
    'ci_2c_parent_owner', '2026-07-05 00:01:00.000'
  ),
  (
    'ci_2c_service_c', 'ci_2c_vehicle_active',
    'ci_2c_parent_owner', '2026-07-05 00:02:00.000'
  );

INSERT INTO `ServiceRecordVersion` (
  `id`, `serviceRecordId`, `versionNumber`, `type`, `occurredAt`,
  `odometerKm`, `title`, `totalCost`, `providerName`, `locationName`,
  `description`, `notes`, `createdByUserId`, `correctionReason`, `createdAt`
) VALUES
  (
    'ci_2c_service_a_v1', 'ci_2c_service_a', 1, 'MAINTENANCE',
    '2026-07-05 08:00:00.000', NULL, '更换机油', 500.00,
    'CI Service Center', 'CI Test Location', 'CI synthetic maintenance',
    NULL, 'ci_2c_version_owner', NULL, '2026-07-05 08:01:00.000'
  ),
  (
    'ci_2c_service_a_v2', 'ci_2c_service_a', 2, 'REPAIR',
    '2026-07-06 08:00:00.000', 12345.6, '发动机维修', 650.00,
    'CI Repair Center', 'CI Test Location', '中文维修说明',
    NULL, 'ci_2c_version_owner', 'CI synthetic correction',
    '2026-07-06 08:01:00.000'
  ),
  (
    'ci_2c_service_b_v1', 'ci_2c_service_b', 1, 'MAINTENANCE',
    '2026-07-07 08:00:00.000', 13000.0, 'CI Maintenance B', 300.00,
    'CI Service Center', NULL, 'CI synthetic maintenance B',
    NULL, 'ci_2c_version_owner', NULL, '2026-07-07 08:01:00.000'
  ),
  (
    'ci_2c_service_c_v1', 'ci_2c_service_c', 1, 'REPAIR',
    '2026-07-08 08:00:00.000', 14000.0, 'CI Repair C', 1000.00,
    'CI Repair Center', NULL, 'CI synthetic repair C',
    NULL, 'ci_2c_version_owner', NULL, '2026-07-08 08:01:00.000'
  );
SQL

assert_equals "3" "$(mysql_query "SELECT COUNT(*) FROM \`ServiceRecord\` WHERE \`id\` IN ('ci_2c_service_a','ci_2c_service_b','ci_2c_service_c');")" \
  "three service-record parents inserted"
assert_equals "2" "$(mysql_query "SELECT COUNT(*) FROM \`ServiceRecordVersion\` WHERE \`serviceRecordId\` = 'ci_2c_service_a';")" \
  "ServiceRecord A retains Version 1 and Version 2"
assert_equals "MAINTENANCE,REPAIR" "$(mysql_query "SELECT GROUP_CONCAT(\`type\` ORDER BY \`versionNumber\`) FROM \`ServiceRecordVersion\` WHERE \`serviceRecordId\` = 'ci_2c_service_a';")" \
  "ServiceRecord A type changes across versions"
assert_equals "NULL|500.00|更换机油|CI Service Center|CI synthetic maintenance" "$(mysql_query "SELECT CONCAT(COALESCE(CAST(\`odometerKm\` AS CHAR), 'NULL'), '|', CAST(\`totalCost\` AS CHAR), '|', \`title\`, '|', \`providerName\`, '|', \`description\`) FROM \`ServiceRecordVersion\` WHERE \`id\` = 'ci_2c_service_a_v1';")" \
  "Version 1 nullable odometer and Chinese text are exact"
assert_equals "12345.6|650.00|发动机维修|CI Repair Center|中文维修说明" "$(mysql_query "SELECT CONCAT(CAST(\`odometerKm\` AS CHAR), '|', CAST(\`totalCost\` AS CHAR), '|', \`title\`, '|', \`providerName\`, '|', \`description\`) FROM \`ServiceRecordVersion\` WHERE \`id\` = 'ci_2c_service_a_v2';")" \
  "Version 2 decimal precision and Chinese text are exact"

expect_mysql_failure \
  "duplicate ServiceRecord A version number 2" \
  "INSERT INTO \`ServiceRecordVersion\` (\`id\`,\`serviceRecordId\`,\`versionNumber\`,\`type\`,\`occurredAt\`,\`title\`,\`totalCost\`,\`createdByUserId\`,\`createdAt\`) VALUES ('ci_2c_service_a_dup', 'ci_2c_service_a', 2, 'REPAIR', '2026-07-09 00:00:00.000', 'CI duplicate', 1.00, 'ci_2c_version_owner', '2026-07-09 00:00:00.000');"

mysql_query "
  INSERT INTO \`ServiceRecordVersion\` (
    \`id\`, \`serviceRecordId\`, \`versionNumber\`, \`type\`, \`occurredAt\`,
    \`odometerKm\`, \`title\`, \`totalCost\`, \`providerName\`,
    \`createdByUserId\`, \`correctionReason\`, \`createdAt\`
  ) VALUES (
    'ci_2c_service_a_v3', 'ci_2c_service_a', 3, 'REPAIR',
    '2026-07-06 08:00:00.000', 12345.6, '发动机维修', 650.00,
    'CI Repair Center', 'ci_2c_version_owner', 'CI sequence validation',
    '2026-07-09 00:01:00.000'
  );
"
assert_equals "3" "$(mysql_query "SELECT MAX(\`versionNumber\`) FROM \`ServiceRecordVersion\` WHERE \`serviceRecordId\` = 'ci_2c_service_a';")" \
  "normal Version 3 insert succeeds"
assert_equals "1" "$(mysql_query "SELECT COUNT(*) FROM \`ServiceRecordVersion\` WHERE \`id\` = 'ci_2c_service_a_v1' AND \`type\` = 'MAINTENANCE' AND \`totalCost\` = 500.00;")" \
  "Version 1 remains unchanged after later corrections"

expect_mysql_failure "ServiceRecord UPDATE trigger" \
  "UPDATE \`ServiceRecord\` SET \`vehicleId\` = 'ci_2c_vehicle_bev' WHERE \`id\` = 'ci_2c_service_a';"
expect_mysql_failure "ServiceRecord DELETE trigger" \
  "DELETE FROM \`ServiceRecord\` WHERE \`id\` = 'ci_2c_service_a';"
expect_mysql_failure "ServiceRecordVersion UPDATE trigger" \
  "UPDATE \`ServiceRecordVersion\` SET \`title\` = 'mutated' WHERE \`id\` = 'ci_2c_service_a_v1';"
expect_mysql_failure "ServiceRecordVersion DELETE trigger" \
  "DELETE FROM \`ServiceRecordVersion\` WHERE \`id\` = 'ci_2c_service_a_v1';"
expect_mysql_failure "old AuditLog UPDATE trigger" \
  "UPDATE \`AuditLog\` SET \`targetType\` = 'mutated' WHERE \`id\` = 'ci_2c_audit_login';"
expect_mysql_failure "old AuditLog DELETE trigger" \
  "DELETE FROM \`AuditLog\` WHERE \`id\` = 'ci_2c_audit_login';"
expect_mysql_failure "old EnergyRecord UPDATE trigger" \
  "UPDATE \`EnergyRecord\` SET \`type\` = 'CHARGING' WHERE \`id\` = 'ci_2c_energy_fuel';"
expect_mysql_failure "old EnergyRecord DELETE trigger" \
  "DELETE FROM \`EnergyRecord\` WHERE \`id\` = 'ci_2c_energy_fuel';"
expect_mysql_failure "old EnergyRecordVersion UPDATE trigger" \
  "UPDATE \`EnergyRecordVersion\` SET \`totalCost\` = 1.00 WHERE \`id\` = 'ci_2c_fuel_v1';"
expect_mysql_failure "old EnergyRecordVersion DELETE trigger" \
  "DELETE FROM \`EnergyRecordVersion\` WHERE \`id\` = 'ci_2c_fuel_v1';"

expect_mysql_failure "Vehicle DELETE RESTRICT" \
  "DELETE FROM \`Vehicle\` WHERE \`id\` = 'ci_2c_vehicle_active';"
expect_mysql_failure "ServiceRecord creator User DELETE RESTRICT" \
  "DELETE FROM \`User\` WHERE \`id\` = 'ci_2c_parent_owner';"
expect_mysql_failure "ServiceRecordVersion creator User DELETE RESTRICT" \
  "DELETE FROM \`User\` WHERE \`id\` = 'ci_2c_version_owner';"

mysql_exec <<'SQL'
INSERT INTO `ServiceRecord` (
  `id`, `vehicleId`, `createdByUserId`, `createdAt`
) VALUES (
  'ci_2c_service_free', 'ci_2c_vehicle_active',
  'ci_2c_parent_owner', '2026-07-10 00:00:00.000'
);
INSERT INTO `ServiceRecordVersion` (
  `id`, `serviceRecordId`, `versionNumber`, `type`, `occurredAt`,
  `odometerKm`, `title`, `totalCost`, `providerName`, `description`,
  `createdByUserId`, `createdAt`
) VALUES (
  'ci_2c_service_free_v1', 'ci_2c_service_free', 1, 'MAINTENANCE',
  '2026-07-10 08:00:00.000', NULL, '免费首保', 0.00,
  '中文服务中心', '中文描述保持测试', 'ci_2c_version_owner',
  '2026-07-10 08:01:00.000'
);
SQL
assert_equals "0.00|免费首保|中文服务中心|中文描述保持测试" "$(mysql_query "SELECT CONCAT(CAST(\`totalCost\` AS CHAR), '|', \`title\`, '|', \`providerName\`, '|', \`description\`) FROM \`ServiceRecordVersion\` WHERE \`id\` = 'ci_2c_service_free_v1';")" \
  "free cost and Chinese text persist exactly"
expect_mysql_failure "out-of-range odometer decimal" \
  "INSERT INTO \`ServiceRecordVersion\` (\`id\`,\`serviceRecordId\`,\`versionNumber\`,\`type\`,\`occurredAt\`,\`odometerKm\`,\`title\`,\`totalCost\`,\`createdByUserId\`,\`createdAt\`) VALUES ('ci_2c_decimal_overflow', 'ci_2c_service_free', 2, 'MAINTENANCE', '2026-07-10 09:00:00.000', 1234567890.1, 'CI overflow', 1.00, 'ci_2c_version_owner', '2026-07-10 09:01:00.000');"

set +e
mysql_query "
  INSERT INTO \`ServiceRecordVersion\` (
    \`id\`, \`serviceRecordId\`, \`versionNumber\`, \`type\`, \`occurredAt\`,
    \`title\`, \`totalCost\`, \`createdByUserId\`, \`createdAt\`
  ) VALUES (
    'ci_2c_scale_probe', 'ci_2c_service_free', 2, 'MAINTENANCE',
    '2026-07-10 10:00:00.000', 'CI scale probe', 1.239,
    'ci_2c_version_owner', '2026-07-10 10:01:00.000'
  );
" >"$SCALE_OUTPUT" 2>&1
scale_exit_code=$?
set -e
if [[ "$scale_exit_code" -eq 0 ]]; then
  assert_equals "1.24" "$(mysql_query "SELECT CAST(\`totalCost\` AS CHAR) FROM \`ServiceRecordVersion\` WHERE \`id\` = 'ci_2c_scale_probe';")" \
    "MySQL direct SQL rounds over-scale decimal under current SQL mode"
  printf 'MySQL over-scale behavior: accepted and rounded\n'
else
  printf 'MySQL over-scale behavior: rejected under current SQL mode\n'
fi

summary_rows="$(mysql_query "
  SELECT CONCAT(
    SUM(latest.type = 'MAINTENANCE'), '|',
    CAST(SUM(CASE WHEN latest.type = 'MAINTENANCE' THEN latest.totalCost ELSE 0 END) AS CHAR), '|',
    SUM(latest.type = 'REPAIR'), '|',
    CAST(SUM(CASE WHEN latest.type = 'REPAIR' THEN latest.totalCost ELSE 0 END) AS CHAR), '|',
    COUNT(*), '|', CAST(SUM(latest.totalCost) AS CHAR)
  )
  FROM \`ServiceRecordVersion\` latest
  JOIN (
    SELECT \`serviceRecordId\`, MAX(\`versionNumber\`) AS \`latestVersion\`
    FROM \`ServiceRecordVersion\`
    WHERE \`serviceRecordId\` IN (
      'ci_2c_service_a', 'ci_2c_service_b', 'ci_2c_service_c'
    )
    GROUP BY \`serviceRecordId\`
  ) selected
    ON selected.\`serviceRecordId\` = latest.\`serviceRecordId\`
    AND selected.\`latestVersion\` = latest.\`versionNumber\`;
")"
assert_equals "1|300.00|2|1650.00|3|1950.00" "$summary_rows" \
  "latest-version SQL summary matches the fixed 1/300, 2/1650, 3/1950 scenario"

pnpm prisma:generate
printf 'Running hard-gate service policy and transaction tests\n'
pnpm exec vitest run src/test/service-record-*.test.ts

printf 'Re-running migration deploy for idempotency\n'
pnpm exec prisma migrate deploy --schema prisma/schema.prisma
assert_equals "6" "$(successful_migration_count)" \
  "idempotent deploy keeps six successful migrations"
assert_equals "1" "$(mysql_query "SELECT COUNT(*) FROM \`_prisma_migrations\` WHERE \`migration_name\` = '$TARGET_MIGRATION' AND \`finished_at\` IS NOT NULL AND \`rolled_back_at\` IS NULL;")" \
  "idempotent deploy keeps one Vehicle 2C migration record"
assert_equals "0" "$(failed_migration_count)" \
  "idempotent deploy leaves no failed or rolled-back migrations"

printf 'Checking Prisma migrate diff CLI and schema drift\n'
pnpm exec prisma migrate diff --help >/dev/null
set +e
pnpm exec prisma migrate diff \
  --from-config-datasource \
  --to-schema prisma/schema.prisma \
  --exit-code \
  --output "$DRIFT_OUTPUT"
drift_exit_code=$?
set -e
assert_equals "0" "$drift_exit_code" \
  "Prisma reports no schema drift"
if [[ -s "$DRIFT_OUTPUT" ]]; then
  drift_message="$(tr -d '\r\n' <"$DRIFT_OUTPUT")"
  if [[ "$drift_message" != "No difference detected." ]]; then
    printf 'Validation failed: drift output contains DDL\n' >&2
    sed -n '1,120p' "$DRIFT_OUTPUT" >&2
    exit 1
  fi
  printf 'PASS: drift output reports no difference\n'
else
  printf 'PASS: drift output is empty\n'
fi
assert_equals "10" "$(mysql_query "SELECT COUNT(*) FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = '$CI_MYSQL_DATABASE' AND TRIGGER_NAME IN ($old_trigger_filter, $new_trigger_filter);")" \
  "all ten immutable triggers pass independent SQL validation"

printf 'Running complete application validation\n'
pnpm prisma:validate
pnpm prisma:generate
pnpm lint
pnpm typecheck
NO_COLOR=1 FORCE_COLOR=0 pnpm test 2>&1 | tee "$TEST_OUTPUT"
pnpm format:check
pnpm build
git diff --check

if ! grep -Eq 'Test Files[[:space:]]+49 passed' "$TEST_OUTPUT"; then
  printf 'Validation failed: expected 49 passing test files\n' >&2
  exit 1
fi
printf 'PASS: full suite passes 49 test files\n'
if ! grep -Eq 'Tests[[:space:]]+369 passed' "$TEST_OUTPUT"; then
  printf 'Validation failed: expected 369 passing tests\n' >&2
  exit 1
fi
printf 'PASS: full suite passes 369 tests\n'
assert_equals "" "$(git status --short --untracked-files=all)" \
  "validation leaves the repository clean"

for output_file in "$TEST_OUTPUT" "$DRIFT_OUTPUT" "$SCALE_OUTPUT"; do
  if grep -Eqi \
    'mysql://[^[:space:]]+:[^[:space:]@]+@|DATABASE_URL=|BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY|fcg_session=|passwordHash[=:]|tokenHash[=:]|Cookie:' \
    "$output_file"; then
    printf 'Validation failed: sensitive output pattern found in temporary output\n' >&2
    exit 1
  fi
done

printf 'PASS: temporary outputs contain no sensitive patterns\n'
printf 'Vehicle 2C MySQL 8 validation completed successfully\n'
