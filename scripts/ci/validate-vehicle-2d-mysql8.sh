#!/usr/bin/env bash
set -Eeuo pipefail

BASELINE_COMMIT="f7e0eb4680957cab8ab1c01e43df207f10e269eb"
TARGET_MIGRATION="20260805143600_vehicle_2d_service_items"
TEMP_ROOT="$(mktemp -d)"
BASELINE_DIR="$TEMP_ROOT/baseline"
OLD_DATA_BEFORE="$TEMP_ROOT/old-data-before.sql"
OLD_DATA_AFTER="$TEMP_ROOT/old-data-after.sql"
MIGRATIONS_BEFORE="$TEMP_ROOT/migrations-before.txt"
MIGRATIONS_AFTER="$TEMP_ROOT/migrations-after.txt"
DRIFT_OUTPUT="$TEMP_ROOT/drift.sql"
TEST_OUTPUT="$TEMP_ROOT/tests.txt"
SCALE_OUTPUT="$TEMP_ROOT/scale-tests.txt"

cleanup() {
  unset DATABASE_URL
  unset CI_MYSQL_PASSWORD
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
  CI_MYSQL_PASSWORD; do
  if [[ -z "${!required_variable:-}" ]]; then
    printf 'Required CI database setting is missing: %s\n' \
      "$required_variable" >&2
    exit 1
  fi
done

printf '::add-mask::%s\n' "$CI_MYSQL_PASSWORD"
export DATABASE_URL="mysql://${CI_MYSQL_USER}:${CI_MYSQL_PASSWORD}@${CI_MYSQL_HOST}:${CI_MYSQL_PORT}/${CI_MYSQL_DATABASE}"

mysql_exec() {
  docker exec \
    -e MYSQL_PWD="$CI_MYSQL_PASSWORD" \
    -i "$CI_MYSQL_CONTAINER_ID" \
    mysql \
    --no-defaults \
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
      'EnergyRecordVersion=', (SELECT COUNT(*) FROM \`EnergyRecordVersion\`), ',',
      'ServiceRecord=', (SELECT COUNT(*) FROM \`ServiceRecord\`), ',',
      'ServiceRecordVersion=', (SELECT COUNT(*) FROM \`ServiceRecordVersion\`)
    );
  "
}

snapshot_old_tables() {
  local output_file="$1"
  docker exec \
    -e MYSQL_PWD="$CI_MYSQL_PASSWORD" \
    -i "$CI_MYSQL_CONTAINER_ID" \
    mysqldump \
    --no-defaults \
    --protocol=TCP \
    --host=127.0.0.1 \
    --user="$CI_MYSQL_USER" \
    --no-create-info \
    --compact \
    --skip-comments \
    --skip-extended-insert \
    --skip-lock-tables \
    --skip-triggers \
    --no-tablespaces \
    --order-by-primary \
    "$CI_MYSQL_DATABASE" \
    User Session LoginAttempt AuditLog SystemState Vehicle VehicleAccess \
    EnergyRecord EnergyRecordVersion ServiceRecord ServiceRecordVersion \
    >"$output_file"
  chmod 600 "$output_file"
}

index_contract() {
  local table_name="$1"
  mysql_query "
    SET SESSION group_concat_max_len = 100000;
    SELECT GROUP_CONCAT(
      CONCAT(INDEX_NAME, '|', NON_UNIQUE, '|', SEQ_IN_INDEX, '|', COLUMN_NAME)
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
        IS_NULLABLE, '|', COALESCE(CHARACTER_SET_NAME, '<NONE>'), '|',
        COALESCE(COLLATION_NAME, '<NONE>')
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

printf 'MySQL version: %s\n' "$(mysql_query 'SELECT VERSION();')"
printf 'lower_case_table_names: %s\n' \
  "$(mysql_query "SHOW VARIABLES LIKE 'lower_case_table_names';" | cut -f2)"
printf 'Preparing fixed baseline commit: %s\n' "$BASELINE_COMMIT"

mkdir -p "$BASELINE_DIR"
git archive "$BASELINE_COMMIT" | tar -x -C "$BASELINE_DIR"

test -f "$BASELINE_DIR/prisma/schema.prisma"
test -d "$BASELINE_DIR/prisma/migrations"
test ! -e "$BASELINE_DIR/prisma/migrations/$TARGET_MIGRATION"
test ! -e "$BASELINE_DIR/.github/workflows/vehicle-2d-mysql8-validation.yml"
test ! -e "$BASELINE_DIR/scripts/ci/validate-vehicle-2d-mysql8.sh"
test ! -e "$BASELINE_DIR/.env"
test ! -e "$BASELINE_DIR/.env.local"
if grep -Eq 'model (ServiceItem|ServiceItemVersion)' \
  "$BASELINE_DIR/prisma/schema.prisma"; then
  printf 'Validation failed: baseline already contains service-item models\n' >&2
  exit 1
fi

baseline_migrations="$(
  find "$BASELINE_DIR/prisma/migrations" \
    -mindepth 2 -maxdepth 2 -type f -name migration.sql -print | sort
)"
expected_baseline_migrations="$(
  printf '%s\n' \
    "$BASELINE_DIR/prisma/migrations/20260729094500_auth_core/migration.sql" \
    "$BASELINE_DIR/prisma/migrations/20260729230000_add_user_management_audit_actions/migration.sql" \
    "$BASELINE_DIR/prisma/migrations/20260730013000_vehicle_2a/migration.sql" \
    "$BASELINE_DIR/prisma/migrations/20260730120000_vehicle_2b_energy_records/migration.sql" \
    "$BASELINE_DIR/prisma/migrations/20260730195000_vehicle_2b1_optional_fuel_fields/migration.sql" \
    "$BASELINE_DIR/prisma/migrations/20260730223000_vehicle_2c_service_records/migration.sql"
)"
assert_equals "$expected_baseline_migrations" "$baseline_migrations" \
  "baseline contains exactly six fixed historical migrations"

printf 'Applying six historical migrations\n'
pnpm exec prisma migrate deploy --schema "$BASELINE_DIR/prisma/schema.prisma"
pnpm exec prisma migrate status --schema "$BASELINE_DIR/prisma/schema.prisma"
assert_equals "6" "$(successful_migration_count)" \
  "all six historical migrations applied"
assert_equals "0" "$(failed_migration_count)" \
  "baseline migration history has no failures or rollbacks"
assert_equals "0" "$(mysql_query "SELECT COUNT(*) FROM \`_prisma_migrations\` WHERE \`migration_name\` = '$TARGET_MIGRATION';")" \
  "Vehicle 2D is absent from baseline migration history"

printf 'Writing synthetic pre-migration baseline rows\n'
mysql_exec <<'SQL'
INSERT INTO `User` (
  `id`, `username`, `displayName`, `passwordHash`, `role`, `status`,
  `mustChangePassword`, `failedLoginCount`, `createdAt`, `updatedAt`
) VALUES
  ('ci2d_super_admin', 'ci_2d_super_admin', 'CI 2D Super Admin',
   'ci-placeholder-not-for-authentication', 'SUPER_ADMIN', 'ACTIVE', false, 0,
   '2026-08-01 00:00:00.000', '2026-08-01 00:00:00.000'),
  ('ci2d_family_admin', 'ci_2d_family_admin', 'CI 2D Family Admin',
   'ci-placeholder-not-for-authentication', 'FAMILY_ADMIN', 'ACTIVE', false, 0,
   '2026-08-01 00:00:00.000', '2026-08-01 00:00:00.000'),
  ('ci2d_member', 'ci_2d_member', 'CI 2D Member',
   'ci-placeholder-not-for-authentication', 'MEMBER', 'ACTIVE', false, 0,
   '2026-08-01 00:00:00.000', '2026-08-01 00:00:00.000');

UPDATE `SystemState`
SET `superAdminBootstrappedAt` = '2026-08-01 00:00:00.000',
    `superAdminUserId` = 'ci2d_super_admin',
    `updatedAt` = '2026-08-01 00:00:00.000'
WHERE `id` = 'global';

INSERT INTO `Session` (
  `id`, `userId`, `tokenHash`, `expiresAt`, `createdAt`, `lastSeenAt`,
  `revokedAt`, `ipAddress`, `userAgent`
) VALUES (
  'ci2d_session', 'ci2d_super_admin',
  'dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd',
  '2026-12-31 00:00:00.000', '2026-08-01 00:01:00.000',
  '2026-08-01 00:01:00.000', NULL, NULL, 'CI synthetic agent'
);

INSERT INTO `LoginAttempt` (
  `id`, `userId`, `username`, `success`, `failureReason`,
  `ipAddress`, `userAgent`, `createdAt`
) VALUES (
  'ci2d_login', 'ci2d_super_admin', 'ci_2d_super_admin', true, NULL,
  NULL, 'CI synthetic agent', '2026-08-01 00:02:00.000'
);

INSERT INTO `AuditLog` (
  `id`, `actorUserId`, `action`, `targetType`, `targetId`,
  `metadata`, `ipAddress`, `createdAt`
) VALUES (
  'ci2d_audit_login', 'ci2d_super_admin', 'LOGIN_SUCCESS',
  'Session', 'ci2d_session', JSON_OBJECT('source', 'ci-synthetic'),
  NULL, '2026-08-01 00:03:00.000'
);

INSERT INTO `Vehicle` (
  `id`, `name`, `brand`, `model`, `modelYear`, `licensePlate`, `vin`,
  `powertrain`, `color`, `purchaseDate`, `notes`, `status`, `archivedAt`,
  `createdAt`, `updatedAt`
) VALUES
  ('ci2d_vehicle_active', 'CI Active Gasoline', 'CI Brand', 'CI Model A',
   2026, NULL, NULL, 'GASOLINE', 'Blue', NULL, 'CI synthetic only',
   'ACTIVE', NULL, '2026-08-01 01:00:00.000', '2026-08-01 01:00:00.000'),
  ('ci2d_vehicle_archived', 'CI Archived Gasoline', 'CI Brand', 'CI Model B',
   2025, NULL, NULL, 'GASOLINE', 'Gray', NULL, 'CI synthetic only',
   'ARCHIVED', '2026-08-02 00:00:00.000',
   '2026-08-01 01:01:00.000', '2026-08-02 00:00:00.000'),
  ('ci2d_vehicle_bev', 'CI Active Electric', 'CI Brand', 'CI Model C',
   2026, NULL, NULL, 'BATTERY_ELECTRIC', 'White', NULL, 'CI synthetic only',
   'ACTIVE', NULL, '2026-08-01 01:02:00.000', '2026-08-01 01:02:00.000');

INSERT INTO `VehicleAccess` (`id`, `vehicleId`, `userId`, `createdAt`) VALUES
  ('ci2d_access_active', 'ci2d_vehicle_active', 'ci2d_member', '2026-08-01 02:00:00.000'),
  ('ci2d_access_archive', 'ci2d_vehicle_archived', 'ci2d_member', '2026-08-01 02:01:00.000'),
  ('ci2d_access_bev', 'ci2d_vehicle_bev', 'ci2d_family_admin', '2026-08-01 02:02:00.000');

INSERT INTO `EnergyRecord` (
  `id`, `vehicleId`, `type`, `createdByUserId`, `createdAt`
) VALUES
  ('ci2d_energy_fuel', 'ci2d_vehicle_active', 'FUEL', 'ci2d_member', '2026-08-03 00:00:00.000'),
  ('ci2d_energy_charge', 'ci2d_vehicle_bev', 'CHARGING', 'ci2d_family_admin', '2026-08-03 00:01:00.000');

INSERT INTO `EnergyRecordVersion` (
  `id`, `energyRecordId`, `versionNumber`, `occurredAt`, `odometerKm`,
  `quantity`, `totalCost`, `stationName`, `locationName`, `notes`,
  `fuelGrade`, `isFullTank`, `chargingMode`, `startSoc`, `endSoc`,
  `durationMinutes`, `createdByUserId`, `correctionReason`, `createdAt`
) VALUES
  ('ci2d_fuel_v1', 'ci2d_energy_fuel', 1, '2026-08-03 08:00:00.000',
   NULL, NULL, 200.00, 'CI Fuel Station', 'CI Test Location',
   'CI nullable fuel record', '95#汽油', NULL, NULL, NULL, NULL, NULL,
   'ci2d_member', NULL, '2026-08-03 08:01:00.000'),
  ('ci2d_fuel_v2', 'ci2d_energy_fuel', 2, '2026-08-03 08:00:00.000',
   NULL, NULL, 200.00, 'CI Corrected Fuel Station', 'CI Test Location',
   'CI retained history', '95#汽油', NULL, NULL, NULL, NULL, NULL,
   'ci2d_super_admin', 'CI synthetic correction', '2026-08-03 08:02:00.000'),
  ('ci2d_charge_v1', 'ci2d_energy_charge', 1, '2026-08-03 09:00:00.000',
   22345.6, 52.600, 68.50, 'CI Charging Station', 'CI Test Location',
   'CI charging record', NULL, NULL, 'DC', 20, 90, 45,
   'ci2d_family_admin', NULL, '2026-08-03 09:01:00.000');

INSERT INTO `ServiceRecord` (
  `id`, `vehicleId`, `createdByUserId`, `createdAt`
) VALUES
  ('ci2d_service_active', 'ci2d_vehicle_active', 'ci2d_member', '2026-08-04 00:00:00.000'),
  ('ci2d_service_archive', 'ci2d_vehicle_archived', 'ci2d_member', '2026-08-04 00:01:00.000');

INSERT INTO `ServiceRecordVersion` (
  `id`, `serviceRecordId`, `versionNumber`, `type`, `occurredAt`,
  `odometerKm`, `title`, `totalCost`, `providerName`, `locationName`,
  `description`, `notes`, `createdByUserId`, `correctionReason`, `createdAt`
) VALUES
  ('ci2d_service_a_v1', 'ci2d_service_active', 1, 'MAINTENANCE',
   '2026-08-04 08:00:00.000', NULL, '更换机油', 500.00,
   'CI Service Center', 'CI Test Location', 'CI synthetic maintenance',
   NULL, 'ci2d_member', NULL, '2026-08-04 08:01:00.000'),
  ('ci2d_service_a_v2', 'ci2d_service_active', 2, 'REPAIR',
   '2026-08-05 08:00:00.000', 12345.6, '发动机维修', 650.00,
   'CI Repair Center', 'CI Test Location', '中文维修说明',
   NULL, 'ci2d_super_admin', 'CI synthetic correction', '2026-08-05 08:01:00.000'),
  ('ci2d_service_b_v1', 'ci2d_service_archive', 1, 'MAINTENANCE',
   '2026-08-06 08:00:00.000', 13000.0, '常规保养', 300.00,
   'CI Service Center', NULL, 'CI archived service record',
   NULL, 'ci2d_member', NULL, '2026-08-06 08:01:00.000');
SQL

expected_old_counts="User=3,Session=1,LoginAttempt=1,AuditLog=1,SystemState=1,Vehicle=3,VehicleAccess=3,EnergyRecord=2,EnergyRecordVersion=3,ServiceRecord=2,ServiceRecordVersion=3"
assert_equals "$expected_old_counts" "$(table_counts)" \
  "pre-migration old-table row counts"
assert_equals "0" "$(mysql_query "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME IN ('ServiceItem','ServiceItemVersion');")" \
  "service-item tables do not exist before migration"

audit_enum_before="$(column_shape "AuditLog" "action")"
audit_enum_type_before="${audit_enum_before%%|*}"
audit_enum_commas_before="$(printf '%s' "$audit_enum_type_before" | tr -cd ',' | wc -c | tr -d ' ')"
assert_equals "19" "$((audit_enum_commas_before + 1))" \
  "baseline AuditAction contains 19 values"

old_trigger_filter="'AuditLog_prevent_update','AuditLog_prevent_delete','EnergyRecord_prevent_update','EnergyRecord_prevent_delete','EnergyRecordVersion_prevent_update','EnergyRecordVersion_prevent_delete','ServiceRecord_prevent_update','ServiceRecord_prevent_delete','ServiceRecordVersion_prevent_update','ServiceRecordVersion_prevent_delete'"
old_trigger_before="$(trigger_contract "$old_trigger_filter")"
assert_equals "10" "$(mysql_query "SELECT COUNT(*) FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = '$CI_MYSQL_DATABASE' AND TRIGGER_NAME IN ($old_trigger_filter);")" \
  "ten old immutable triggers exist before migration"

energy_record_indexes_before="$(index_contract "EnergyRecord")"
energy_version_indexes_before="$(index_contract "EnergyRecordVersion")"
service_record_indexes_before="$(index_contract "ServiceRecord")"
service_version_indexes_before="$(index_contract "ServiceRecordVersion")"
energy_fks_before="$(foreign_key_contract "'EnergyRecord','EnergyRecordVersion'")"
service_fks_before="$(foreign_key_contract "'ServiceRecord','ServiceRecordVersion'")"

snapshot_old_tables "$OLD_DATA_BEFORE"
mysql_query "
  SELECT CONCAT_WS(
    '|', id, checksum,
    COALESCE(DATE_FORMAT(finished_at, '%Y-%m-%d %H:%i:%s.%f'), '<NULL>'),
    migration_name, COALESCE(logs, '<NULL>'),
    COALESCE(DATE_FORMAT(rolled_back_at, '%Y-%m-%d %H:%i:%s.%f'), '<NULL>'),
    DATE_FORMAT(started_at, '%Y-%m-%d %H:%i:%s.%f'), applied_steps_count
  )
  FROM \`_prisma_migrations\`
  ORDER BY migration_name;
" >"$MIGRATIONS_BEFORE"
chmod 600 "$MIGRATIONS_BEFORE"

printf 'Applying Vehicle 2D migration\n'
pnpm exec prisma migrate deploy --schema prisma/schema.prisma
pnpm exec prisma migrate status --schema prisma/schema.prisma
assert_equals "7" "$(successful_migration_count)" \
  "seven migrations applied after Vehicle 2D"
assert_equals "1" "$(mysql_query "SELECT COUNT(*) FROM \`_prisma_migrations\` WHERE \`migration_name\` = '$TARGET_MIGRATION' AND \`finished_at\` IS NOT NULL AND \`rolled_back_at\` IS NULL;")" \
  "Vehicle 2D migration applied exactly once"
assert_equals "0" "$(failed_migration_count)" \
  "migration history has no failures or rollbacks"

assert_equals "$expected_old_counts" "$(table_counts)" \
  "post-migration old-table row counts remain exact"
snapshot_old_tables "$OLD_DATA_AFTER"
if ! cmp -s "$OLD_DATA_BEFORE" "$OLD_DATA_AFTER"; then
  printf 'Validation failed: old-table rows changed across migration\n' >&2
  exit 1
fi
printf 'PASS: all old-table rows remain byte-for-byte identical\n'

mysql_query "
  SELECT CONCAT_WS(
    '|', id, checksum,
    COALESCE(DATE_FORMAT(finished_at, '%Y-%m-%d %H:%i:%s.%f'), '<NULL>'),
    migration_name, COALESCE(logs, '<NULL>'),
    COALESCE(DATE_FORMAT(rolled_back_at, '%Y-%m-%d %H:%i:%s.%f'), '<NULL>'),
    DATE_FORMAT(started_at, '%Y-%m-%d %H:%i:%s.%f'), applied_steps_count
  )
  FROM \`_prisma_migrations\`
  WHERE migration_name <> '$TARGET_MIGRATION'
  ORDER BY migration_name;
" >"$MIGRATIONS_AFTER"
chmod 600 "$MIGRATIONS_AFTER"
if ! cmp -s "$MIGRATIONS_BEFORE" "$MIGRATIONS_AFTER"; then
  printf 'Validation failed: historical migration records changed\n' >&2
  exit 1
fi
printf 'PASS: six historical migration records remain identical\n'

assert_equals "$old_trigger_before" "$(trigger_contract "$old_trigger_filter")" \
  "old immutable trigger definitions remain exact"
assert_equals "$energy_record_indexes_before" "$(index_contract "EnergyRecord")" \
  "EnergyRecord indexes remain exact"
assert_equals "$energy_version_indexes_before" "$(index_contract "EnergyRecordVersion")" \
  "EnergyRecordVersion indexes remain exact"
assert_equals "$service_record_indexes_before" "$(index_contract "ServiceRecord")" \
  "ServiceRecord indexes remain exact"
assert_equals "$service_version_indexes_before" "$(index_contract "ServiceRecordVersion")" \
  "ServiceRecordVersion indexes remain exact"
assert_equals "$energy_fks_before" "$(foreign_key_contract "'EnergyRecord','EnergyRecordVersion'")" \
  "old Energy foreign keys remain exact"
assert_equals "$service_fks_before" "$(foreign_key_contract "'ServiceRecord','ServiceRecordVersion'")" \
  "old ServiceRecord foreign keys remain exact"

assert_equals "1" "$(mysql_query "SELECT COUNT(*) FROM \`EnergyRecordVersion\` WHERE \`id\` = 'ci2d_fuel_v1' AND \`odometerKm\` IS NULL AND \`quantity\` IS NULL AND \`totalCost\` = 200.00 AND \`fuelGrade\` = '95#汽油' AND \`isFullTank\` IS NULL;")" \
  "nullable fuel data remains exact"
assert_equals "2" "$(mysql_query "SELECT COUNT(*) FROM \`EnergyRecord\`;")" \
  "two old Energy parents remain"
assert_equals "3" "$(mysql_query "SELECT COUNT(*) FROM \`EnergyRecordVersion\`;")" \
  "three old Energy versions remain"
assert_equals "2" "$(mysql_query "SELECT COUNT(*) FROM \`ServiceRecord\`;")" \
  "two old ServiceRecord parents remain"
assert_equals "3" "$(mysql_query "SELECT COUNT(*) FROM \`ServiceRecordVersion\`;")" \
  "three old ServiceRecord versions remain"
assert_equals "MAINTENANCE,REPAIR" "$(mysql_query "SELECT GROUP_CONCAT(\`type\` ORDER BY \`versionNumber\`) FROM \`ServiceRecordVersion\` WHERE \`serviceRecordId\` = 'ci2d_service_active';")" \
  "ServiceRecord type history remains exact"

audit_enum_after="$(column_shape "AuditLog" "action")"
audit_enum_type_after="${audit_enum_after%%|*}"
audit_enum_commas_after="$(printf '%s' "$audit_enum_type_after" | tr -cd ',' | wc -c | tr -d ' ')"
assert_equals "21" "$((audit_enum_commas_after + 1))" \
  "AuditAction contains 21 values"
for action in \
  LOGIN_SUCCESS LOGIN_FAILED LOGOUT PASSWORD_CHANGED SUPER_ADMIN_BOOTSTRAPPED \
  SESSION_REVOKED USER_CREATED USER_UPDATED USER_STATUS_CHANGED \
  USER_PASSWORD_RESET VEHICLE_CREATED VEHICLE_UPDATED VEHICLE_STATUS_CHANGED \
  VEHICLE_ACCESS_GRANTED VEHICLE_ACCESS_REVOKED ENERGY_RECORD_CREATED \
  ENERGY_RECORD_CORRECTED SERVICE_RECORD_CREATED SERVICE_RECORD_CORRECTED \
  SERVICE_ITEM_CREATED SERVICE_ITEM_CORRECTED; do
  assert_contains "$audit_enum_type_after" "'$action'" "AuditAction $action is present"
done

mysql_exec <<'SQL'
INSERT INTO `AuditLog` (
  `id`, `actorUserId`, `action`, `targetType`, `targetId`,
  `metadata`, `ipAddress`, `createdAt`
) VALUES
  ('ci2d_audit_item_create', 'ci2d_super_admin', 'SERVICE_ITEM_CREATED',
   'SERVICE_ITEM', 'ci2d_item_a', JSON_OBJECT('source', 'ci-synthetic'),
   NULL, '2026-08-07 00:00:00.000'),
  ('ci2d_audit_item_correct', 'ci2d_super_admin', 'SERVICE_ITEM_CORRECTED',
   'SERVICE_ITEM', 'ci2d_item_a', JSON_OBJECT('source', 'ci-synthetic'),
   NULL, '2026-08-07 00:01:00.000');
SQL
assert_equals "2" "$(mysql_query "SELECT COUNT(*) FROM \`AuditLog\` WHERE \`action\` IN ('SERVICE_ITEM_CREATED','SERVICE_ITEM_CORRECTED');")" \
  "both new AuditAction values accept real rows"
expect_mysql_failure "invalid AuditAction" \
  "INSERT INTO \`AuditLog\` (\`id\`,\`action\`,\`targetType\`,\`createdAt\`) VALUES ('ci2d_audit_invalid','SERVICE_ITEM_INVALID','SERVICE_ITEM','2026-08-07 00:02:00.000');"

printf 'ServiceItem DDL contract:\n'
mysql_query "SHOW CREATE TABLE \`ServiceItem\`;"
printf 'ServiceItemVersion DDL contract:\n'
mysql_query "SHOW CREATE TABLE \`ServiceItemVersion\`;"
printf 'ServiceItem full columns:\n'
mysql_query "SHOW FULL COLUMNS FROM \`ServiceItem\`;"
printf 'ServiceItemVersion full columns:\n'
mysql_query "SHOW FULL COLUMNS FROM \`ServiceItemVersion\`;"

parent_signature="$(column_signature "ServiceItem")"
version_signature="$(column_signature "ServiceItemVersion")"
assert_contains "$parent_signature" "1:id|varchar(30)|NO|utf8mb4|utf8mb4_unicode_ci" "ServiceItem.id contract"
assert_contains "$parent_signature" "2:serviceRecordId|varchar(30)|NO|utf8mb4|utf8mb4_unicode_ci" "ServiceItem.serviceRecordId contract"
assert_contains "$parent_signature" "3:createdByUserId|varchar(30)|NO|utf8mb4|utf8mb4_unicode_ci" "ServiceItem.createdByUserId contract"
assert_contains "$parent_signature" "4:createdAt|datetime(3)|NO|<NONE>|<NONE>" "ServiceItem.createdAt contract"
assert_contains "$version_signature" "1:id|varchar(30)|NO" "ServiceItemVersion.id contract"
assert_contains "$version_signature" "2:serviceItemId|varchar(30)|NO" "ServiceItemVersion parent contract"
assert_contains "$version_signature" "3:versionNumber|int|NO" "ServiceItemVersion number contract"
assert_contains "$version_signature" "4:category|enum('PART','CONSUMABLE')|NO" "ServiceItemVersion category contract"
assert_contains "$version_signature" "5:name|varchar(120)|NO" "ServiceItemVersion name contract"
assert_contains "$version_signature" "6:quantity|decimal(10,3)|NO" "ServiceItemVersion quantity contract"
assert_contains "$version_signature" "7:unit|varchar(20)|NO" "ServiceItemVersion unit contract"
assert_contains "$version_signature" "8:totalCost|decimal(12,2)|YES" "ServiceItemVersion totalCost contract"
assert_contains "$version_signature" "9:source|enum('SERVICE_PROVIDER','SELF_PURCHASED','UNKNOWN')|NO" "ServiceItemVersion source contract"
assert_contains "$version_signature" "10:brand|varchar(80)|YES" "ServiceItemVersion brand contract"
assert_contains "$version_signature" "11:modelNumber|varchar(80)|YES" "ServiceItemVersion model contract"
assert_contains "$version_signature" "12:partNumber|varchar(80)|YES" "ServiceItemVersion part-number contract"
assert_contains "$version_signature" "13:supplierName|varchar(120)|YES" "ServiceItemVersion supplier contract"
assert_contains "$version_signature" "14:purchaseUrl|varchar(2048)|YES" "ServiceItemVersion URL contract"
assert_contains "$version_signature" "15:notes|text|YES" "ServiceItemVersion notes contract"
assert_contains "$version_signature" "16:createdByUserId|varchar(30)|NO" "ServiceItemVersion creator contract"
assert_contains "$version_signature" "17:correctionReason|varchar(500)|YES" "ServiceItemVersion correction contract"
assert_contains "$version_signature" "18:createdAt|datetime(3)|NO" "ServiceItemVersion timestamp contract"
assert_equals "utf8mb4_unicode_ci" "$(mysql_query "SELECT TABLE_COLLATION FROM information_schema.TABLES WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'ServiceItem';")" \
  "ServiceItem collation"
assert_equals "utf8mb4_unicode_ci" "$(mysql_query "SELECT TABLE_COLLATION FROM information_schema.TABLES WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'ServiceItemVersion';")" \
  "ServiceItemVersion collation"

assert_equals "3" "$(mysql_query "SELECT COUNT(DISTINCT INDEX_NAME) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'ServiceItem';")" \
  "ServiceItem has exactly three indexes"
assert_equals "0:id" "$(index_columns "ServiceItem" "PRIMARY")" "ServiceItem primary key"
assert_equals "1:serviceRecordId,createdAt" "$(index_columns "ServiceItem" "ServiceItem_serviceRecordId_createdAt_idx")" "ServiceItem record index"
assert_equals "1:createdByUserId,createdAt" "$(index_columns "ServiceItem" "ServiceItem_createdByUserId_createdAt_idx")" "ServiceItem creator index"
assert_equals "5" "$(mysql_query "SELECT COUNT(DISTINCT INDEX_NAME) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'ServiceItemVersion';")" \
  "ServiceItemVersion has exactly five indexes"
assert_equals "0:id" "$(index_columns "ServiceItemVersion" "PRIMARY")" "ServiceItemVersion primary key"
assert_equals "0:serviceItemId,versionNumber" "$(index_columns "ServiceItemVersion" "ServiceItemVersion_serviceItemId_versionNumber_key")" "ServiceItemVersion unique version index"
assert_equals "1:serviceItemId,createdAt" "$(index_columns "ServiceItemVersion" "ServiceItemVersion_serviceItemId_createdAt_idx")" "ServiceItemVersion history index"
assert_equals "1:category,createdAt" "$(index_columns "ServiceItemVersion" "ServiceItemVersion_category_createdAt_idx")" "ServiceItemVersion category index"
assert_equals "1:createdByUserId,createdAt" "$(index_columns "ServiceItemVersion" "ServiceItemVersion_createdByUserId_createdAt_idx")" "ServiceItemVersion creator index"

new_fks="$(foreign_key_contract "'ServiceItem','ServiceItemVersion'")"
assert_equals "4" "$(mysql_query "SELECT COUNT(*) FROM information_schema.KEY_COLUMN_USAGE WHERE CONSTRAINT_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME IN ('ServiceItem','ServiceItemVersion') AND REFERENCED_TABLE_NAME IS NOT NULL;")" \
  "exactly four service-item foreign keys"
assert_contains "$new_fks" "ServiceItem.ServiceItem_serviceRecordId_fkey|serviceRecordId|ServiceRecord.id|RESTRICT|CASCADE" "ServiceItem record foreign key"
assert_contains "$new_fks" "ServiceItem.ServiceItem_createdByUserId_fkey|createdByUserId|User.id|RESTRICT|CASCADE" "ServiceItem creator foreign key"
assert_contains "$new_fks" "ServiceItemVersion.ServiceItemVersion_serviceItemId_fkey|serviceItemId|ServiceItem.id|RESTRICT|CASCADE" "ServiceItemVersion parent foreign key"
assert_contains "$new_fks" "ServiceItemVersion.ServiceItemVersion_createdByUserId_fkey|createdByUserId|User.id|RESTRICT|CASCADE" "ServiceItemVersion creator foreign key"
expect_mysql_failure "missing ServiceRecord foreign key" \
  "INSERT INTO \`ServiceItem\` (\`id\`,\`serviceRecordId\`,\`createdByUserId\`,\`createdAt\`) VALUES ('ci2d_bad_record','missing-record','ci2d_super_admin','2026-08-07 01:00:00.000');"
expect_mysql_failure "missing ServiceItem foreign key" \
  "INSERT INTO \`ServiceItemVersion\` (\`id\`,\`serviceItemId\`,\`versionNumber\`,\`category\`,\`name\`,\`quantity\`,\`unit\`,\`source\`,\`createdByUserId\`,\`createdAt\`) VALUES ('ci2d_bad_item','missing-item',1,'PART','CI',1.000,'个','UNKNOWN','ci2d_super_admin','2026-08-07 01:01:00.000');"
expect_mysql_failure "missing User foreign key" \
  "INSERT INTO \`ServiceItem\` (\`id\`,\`serviceRecordId\`,\`createdByUserId\`,\`createdAt\`) VALUES ('ci2d_bad_user','ci2d_service_active','missing-user','2026-08-07 01:02:00.000');"

new_trigger_filter="'ServiceItem_prevent_update','ServiceItem_prevent_delete','ServiceItemVersion_prevent_update','ServiceItemVersion_prevent_delete'"
new_triggers="$(trigger_contract "$new_trigger_filter")"
assert_equals "4" "$(mysql_query "SELECT COUNT(*) FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = '$CI_MYSQL_DATABASE' AND TRIGGER_NAME IN ($new_trigger_filter);")" \
  "exactly four new immutable triggers"
for trigger_name in ServiceItem_prevent_update ServiceItem_prevent_delete ServiceItemVersion_prevent_update ServiceItemVersion_prevent_delete; do
  assert_contains "$new_triggers" "$trigger_name|" "$trigger_name exists"
done
assert_contains "$new_triggers" "|BEFORE|UPDATE|" "new UPDATE triggers run BEFORE"
assert_contains "$new_triggers" "|BEFORE|DELETE|" "new DELETE triggers run BEFORE"
assert_contains "$new_triggers" "SIGNAL SQLSTATE '45000'" "new triggers signal SQLSTATE 45000"
assert_equals "14" "$(mysql_query "SELECT COUNT(*) FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = '$CI_MYSQL_DATABASE' AND TRIGGER_NAME IN ($old_trigger_filter,$new_trigger_filter);")" \
  "all fourteen immutable triggers exist"

printf 'Writing service-item parents and immutable versions\n'
mysql_exec <<'SQL'
INSERT INTO `User` (
  `id`, `username`, `displayName`, `passwordHash`, `role`, `status`,
  `mustChangePassword`, `failedLoginCount`, `createdAt`, `updatedAt`
) VALUES
  ('ci2d_parent_owner', 'ci_2d_parent_owner', 'CI 2D Parent Owner',
   'ci-placeholder-not-for-authentication', 'MEMBER', 'ACTIVE', false, 0,
   '2026-08-07 02:00:00.000', '2026-08-07 02:00:00.000'),
  ('ci2d_version_owner', 'ci_2d_version_owner', 'CI 2D Version Owner',
   'ci-placeholder-not-for-authentication', 'SUPER_ADMIN', 'ACTIVE', false, 0,
   '2026-08-07 02:01:00.000', '2026-08-07 02:01:00.000');

INSERT INTO `ServiceItem` (
  `id`, `serviceRecordId`, `createdByUserId`, `createdAt`
) VALUES
  ('ci2d_item_a', 'ci2d_service_active', 'ci2d_parent_owner', '2026-08-08 00:00:00.000'),
  ('ci2d_item_b', 'ci2d_service_active', 'ci2d_parent_owner', '2026-08-08 00:01:00.000'),
  ('ci2d_item_c', 'ci2d_service_active', 'ci2d_parent_owner', '2026-08-08 00:02:00.000'),
  ('ci2d_item_d', 'ci2d_service_active', 'ci2d_parent_owner', '2026-08-08 00:03:00.000'),
  ('ci2d_item_free', 'ci2d_service_active', 'ci2d_parent_owner', '2026-08-08 00:04:00.000'),
  ('ci2d_item_max', 'ci2d_service_active', 'ci2d_parent_owner', '2026-08-08 00:05:00.000'),
  ('ci2d_item_qzero', 'ci2d_service_active', 'ci2d_parent_owner', '2026-08-08 00:06:00.000'),
  ('ci2d_item_qnegative', 'ci2d_service_active', 'ci2d_parent_owner', '2026-08-08 00:07:00.000'),
  ('ci2d_item_qscale', 'ci2d_service_active', 'ci2d_parent_owner', '2026-08-08 00:08:00.000'),
  ('ci2d_item_cscale', 'ci2d_service_active', 'ci2d_parent_owner', '2026-08-08 00:09:00.000');

INSERT INTO `ServiceItemVersion` (
  `id`, `serviceItemId`, `versionNumber`, `category`, `name`, `quantity`,
  `unit`, `totalCost`, `source`, `brand`, `modelNumber`, `partNumber`,
  `supplierName`, `purchaseUrl`, `notes`, `createdByUserId`,
  `correctionReason`, `createdAt`
) VALUES
  ('ci2d_item_a_v1', 'ci2d_item_a', 1, 'PART', '机油滤芯', 1.000,
   '个', 50.00, 'SELF_PURCHASED', 'CI Brand', 'CI-MODEL-001',
   'CI-PART-001', 'CI 自行购买供应商', 'https://example.invalid/ci-part',
   '中文备注', 'ci2d_version_owner', NULL, '2026-08-08 01:00:00.000'),
  ('ci2d_item_a_v2', 'ci2d_item_a', 2, 'PART', '机油滤芯', 1.000,
   '个', 60.00, 'SERVICE_PROVIDER', 'CI Brand Updated', 'CI-MODEL-001',
   'CI-PART-001', 'CI Supplier', NULL, 'CI synthetic item corrected',
   'ci2d_version_owner', 'CI synthetic correction', '2026-08-08 01:01:00.000'),
  ('ci2d_item_b_v1', 'ci2d_item_b', 1, 'CONSUMABLE', '发动机油', 5.500,
   '升', NULL, 'SERVICE_PROVIDER', NULL, NULL, NULL, NULL, NULL, NULL,
   'ci2d_version_owner', NULL, '2026-08-08 01:02:00.000'),
  ('ci2d_item_c_v1', 'ci2d_item_c', 1, 'CONSUMABLE', '清洁剂', 1.000,
   '瓶', 100.00, 'UNKNOWN', NULL, NULL, NULL, NULL, NULL, NULL,
   'ci2d_version_owner', NULL, '2026-08-08 01:03:00.000'),
  ('ci2d_item_d_v1', 'ci2d_item_d', 1, 'PART', '雨刷', 2.000,
   '条', NULL, 'SELF_PURCHASED', NULL, NULL, NULL, NULL, NULL, NULL,
   'ci2d_version_owner', NULL, '2026-08-08 01:04:00.000'),
  ('ci2d_item_d_v2', 'ci2d_item_d', 2, 'CONSUMABLE', '清洁剂', 1.000,
   '瓶', NULL, 'SERVICE_PROVIDER', NULL, NULL, NULL, NULL, NULL, NULL,
   'ci2d_version_owner', 'CI category correction', '2026-08-08 01:05:00.000'),
  ('ci2d_item_free_v1', 'ci2d_item_free', 1, 'CONSUMABLE', '玻璃水', 1.500,
   '瓶', 0.00, 'SELF_PURCHASED', NULL, NULL, NULL, '中文供应商', NULL,
   '免费明细', 'ci2d_version_owner', NULL, '2026-08-08 01:06:00.000'),
  ('ci2d_item_max_v1', 'ci2d_item_max', 1, 'PART', 'CI Decimal Max', 9999999.999,
   '个', 9999999999.99, 'UNKNOWN', NULL, NULL, NULL, NULL, NULL, NULL,
   'ci2d_version_owner', NULL, '2026-08-08 01:07:00.000'),
  ('ci2d_item_qzero_v1', 'ci2d_item_qzero', 1, 'PART', 'CI DB Zero Probe', 0.000,
   '个', NULL, 'UNKNOWN', NULL, NULL, NULL, NULL, NULL, NULL,
   'ci2d_version_owner', NULL, '2026-08-08 01:08:00.000'),
  ('ci2d_item_qnegative_v1', 'ci2d_item_qnegative', 1, 'PART', 'CI DB Negative Probe', -1.000,
   '个', NULL, 'UNKNOWN', NULL, NULL, NULL, NULL, NULL, NULL,
   'ci2d_version_owner', NULL, '2026-08-08 01:09:00.000');
SQL

assert_equals "1" "$(mysql_query "SELECT COUNT(*) FROM \`ServiceItem\` WHERE \`id\` = 'ci2d_item_a' AND \`serviceRecordId\` = 'ci2d_service_active' AND \`createdByUserId\` = 'ci2d_parent_owner';")" \
  "ServiceItem A Parent insert succeeds"
assert_equals "2" "$(mysql_query "SELECT COUNT(*) FROM \`ServiceItemVersion\` WHERE \`serviceItemId\` = 'ci2d_item_a';")" \
  "ServiceItem A retains Version 1 and Version 2"
assert_equals "1" "$(mysql_query "SELECT COUNT(*) FROM \`ServiceItemVersion\` WHERE \`id\` = 'ci2d_item_a_v1' AND \`totalCost\` = 50.00;")" \
  "ServiceItem A Version 1 remains exact"
assert_equals "2|60.00|SERVICE_PROVIDER|NULL" "$(mysql_query "SELECT CONCAT(\`versionNumber\`,'|',CAST(\`totalCost\` AS CHAR),'|',\`source\`,'|',COALESCE(\`purchaseUrl\`,'NULL')) FROM \`ServiceItemVersion\` WHERE \`id\` = 'ci2d_item_a_v2';")" \
  "Version 2 changes cost, source, and URL to NULL"
assert_equals "PART,CONSUMABLE" "$(mysql_query "SELECT GROUP_CONCAT(\`category\` ORDER BY \`versionNumber\`) FROM \`ServiceItemVersion\` WHERE \`serviceItemId\` = 'ci2d_item_d';")" \
  "category changes across immutable versions"
assert_equals "机油滤芯|CI 自行购买供应商|中文备注" "$(mysql_query "SELECT CONCAT(\`name\`,'|',\`supplierName\`,'|',\`notes\`) FROM \`ServiceItemVersion\` WHERE \`id\` = 'ci2d_item_a_v1';")" \
  "Chinese text round-trips exactly"
assert_equals "发动机油" "$(mysql_query "SELECT \`name\` FROM \`ServiceItemVersion\` WHERE \`id\` = 'ci2d_item_b_v1';")" \
  "Chinese consumable name round-trips exactly"
assert_equals "9999999.999|9999999999.99" "$(mysql_query "SELECT CONCAT(CAST(\`quantity\` AS CHAR),'|',CAST(\`totalCost\` AS CHAR)) FROM \`ServiceItemVersion\` WHERE \`id\` = 'ci2d_item_max_v1';")" \
  "maximum Decimal values remain exact"
assert_equals "0.00" "$(mysql_query "SELECT CAST(\`totalCost\` AS CHAR) FROM \`ServiceItemVersion\` WHERE \`id\` = 'ci2d_item_free_v1';")" \
  "free item totalCost 0.00 remains exact"
assert_equals "1" "$(mysql_query "SELECT COUNT(*) FROM \`ServiceItemVersion\` WHERE \`id\` = 'ci2d_item_b_v1' AND \`totalCost\` IS NULL;")" \
  "NULL totalCost remains NULL"
assert_equals "0.000|-1.000" "$(mysql_query "SELECT GROUP_CONCAT(CAST(\`quantity\` AS CHAR) ORDER BY FIELD(\`id\`,'ci2d_item_qzero_v1','ci2d_item_qnegative_v1') SEPARATOR '|') FROM \`ServiceItemVersion\` WHERE \`id\` IN ('ci2d_item_qnegative_v1','ci2d_item_qzero_v1');")" \
  "database records zero and negative quantity behavior"

expect_mysql_failure "duplicate ServiceItem A version number 2" \
  "INSERT INTO \`ServiceItemVersion\` (\`id\`,\`serviceItemId\`,\`versionNumber\`,\`category\`,\`name\`,\`quantity\`,\`unit\`,\`source\`,\`createdByUserId\`,\`createdAt\`) VALUES ('ci2d_item_a_dup','ci2d_item_a',2,'PART','CI duplicate',1.000,'个','UNKNOWN','ci2d_version_owner','2026-08-08 02:00:00.000');"
mysql_query "
  INSERT INTO \`ServiceItemVersion\` (
    \`id\`, \`serviceItemId\`, \`versionNumber\`, \`category\`, \`name\`,
    \`quantity\`, \`unit\`, \`totalCost\`, \`source\`, \`createdByUserId\`,
    \`correctionReason\`, \`createdAt\`
  ) VALUES (
    'ci2d_item_a_v3', 'ci2d_item_a', 3, 'PART', '机油滤芯',
    1.000, '个', 60.00, 'SERVICE_PROVIDER', 'ci2d_version_owner',
    'CI sequence validation', '2026-08-08 02:01:00.000'
  );
"
assert_equals "3" "$(mysql_query "SELECT MAX(\`versionNumber\`) FROM \`ServiceItemVersion\` WHERE \`serviceItemId\` = 'ci2d_item_a';")" \
  "normal Version 3 insert succeeds"

expect_mysql_failure "ServiceItem UPDATE trigger" \
  "UPDATE \`ServiceItem\` SET \`serviceRecordId\` = 'ci2d_service_archive' WHERE \`id\` = 'ci2d_item_a';"
expect_mysql_failure "ServiceItem DELETE trigger" \
  "DELETE FROM \`ServiceItem\` WHERE \`id\` = 'ci2d_item_a';"
expect_mysql_failure "ServiceItemVersion UPDATE trigger" \
  "UPDATE \`ServiceItemVersion\` SET \`name\` = 'mutated' WHERE \`id\` = 'ci2d_item_a_v1';"
expect_mysql_failure "ServiceItemVersion DELETE trigger" \
  "DELETE FROM \`ServiceItemVersion\` WHERE \`id\` = 'ci2d_item_a_v1';"
expect_mysql_failure "old AuditLog UPDATE trigger" \
  "UPDATE \`AuditLog\` SET \`targetType\` = 'mutated' WHERE \`id\` = 'ci2d_audit_login';"
expect_mysql_failure "old AuditLog DELETE trigger" \
  "DELETE FROM \`AuditLog\` WHERE \`id\` = 'ci2d_audit_login';"
expect_mysql_failure "old EnergyRecord UPDATE trigger" \
  "UPDATE \`EnergyRecord\` SET \`type\` = 'CHARGING' WHERE \`id\` = 'ci2d_energy_fuel';"
expect_mysql_failure "old EnergyRecord DELETE trigger" \
  "DELETE FROM \`EnergyRecord\` WHERE \`id\` = 'ci2d_energy_fuel';"
expect_mysql_failure "old EnergyRecordVersion UPDATE trigger" \
  "UPDATE \`EnergyRecordVersion\` SET \`totalCost\` = 1.00 WHERE \`id\` = 'ci2d_fuel_v1';"
expect_mysql_failure "old EnergyRecordVersion DELETE trigger" \
  "DELETE FROM \`EnergyRecordVersion\` WHERE \`id\` = 'ci2d_fuel_v1';"
expect_mysql_failure "old ServiceRecord UPDATE trigger" \
  "UPDATE \`ServiceRecord\` SET \`vehicleId\` = 'ci2d_vehicle_bev' WHERE \`id\` = 'ci2d_service_active';"
expect_mysql_failure "old ServiceRecord DELETE trigger" \
  "DELETE FROM \`ServiceRecord\` WHERE \`id\` = 'ci2d_service_active';"
expect_mysql_failure "old ServiceRecordVersion UPDATE trigger" \
  "UPDATE \`ServiceRecordVersion\` SET \`title\` = 'mutated' WHERE \`id\` = 'ci2d_service_a_v1';"
expect_mysql_failure "old ServiceRecordVersion DELETE trigger" \
  "DELETE FROM \`ServiceRecordVersion\` WHERE \`id\` = 'ci2d_service_a_v1';"

expect_mysql_failure "ServiceItem creator User DELETE RESTRICT" \
  "DELETE FROM \`User\` WHERE \`id\` = 'ci2d_parent_owner';"
expect_mysql_failure "ServiceItemVersion creator User DELETE RESTRICT" \
  "DELETE FROM \`User\` WHERE \`id\` = 'ci2d_version_owner';"

expect_mysql_failure "out-of-range quantity Decimal" \
  "INSERT INTO \`ServiceItemVersion\` (\`id\`,\`serviceItemId\`,\`versionNumber\`,\`category\`,\`name\`,\`quantity\`,\`unit\`,\`source\`,\`createdByUserId\`,\`createdAt\`) VALUES ('ci2d_quantity_over','ci2d_item_qscale',1,'PART','CI quantity overflow',10000000.000,'个','UNKNOWN','ci2d_version_owner','2026-08-08 03:00:00.000');"
expect_mysql_failure "out-of-range totalCost Decimal" \
  "INSERT INTO \`ServiceItemVersion\` (\`id\`,\`serviceItemId\`,\`versionNumber\`,\`category\`,\`name\`,\`quantity\`,\`unit\`,\`totalCost\`,\`source\`,\`createdByUserId\`,\`createdAt\`) VALUES ('ci2d_cost_over','ci2d_item_cscale',1,'PART','CI cost overflow',1.000,'个',10000000000.00,'UNKNOWN','ci2d_version_owner','2026-08-08 03:01:00.000');"

set +e
mysql_query "
  INSERT INTO \`ServiceItemVersion\` (
    \`id\`, \`serviceItemId\`, \`versionNumber\`, \`category\`, \`name\`,
    \`quantity\`, \`unit\`, \`source\`, \`createdByUserId\`, \`createdAt\`
  ) VALUES (
    'ci2d_quantity_scale', 'ci2d_item_qscale', 1, 'PART', 'CI quantity scale',
    1.2345, '个', 'UNKNOWN', 'ci2d_version_owner', '2026-08-08 03:02:00.000'
  );
" >"$SCALE_OUTPUT" 2>&1
quantity_scale_exit=$?
set -e
if [[ "$quantity_scale_exit" -eq 0 ]]; then
  assert_equals "1.235" "$(mysql_query "SELECT CAST(\`quantity\` AS CHAR) FROM \`ServiceItemVersion\` WHERE \`id\` = 'ci2d_quantity_scale';")" \
    "MySQL direct SQL rounds quantity over-scale under current SQL mode"
  printf 'MySQL quantity over-scale behavior: accepted and rounded\n'
else
  printf 'MySQL quantity over-scale behavior: rejected under current SQL mode\n'
fi

set +e
mysql_query "
  INSERT INTO \`ServiceItemVersion\` (
    \`id\`, \`serviceItemId\`, \`versionNumber\`, \`category\`, \`name\`,
    \`quantity\`, \`unit\`, \`totalCost\`, \`source\`, \`createdByUserId\`,
    \`createdAt\`
  ) VALUES (
    'ci2d_cost_scale', 'ci2d_item_cscale', 1, 'PART', 'CI cost scale',
    1.000, '个', 1.239, 'UNKNOWN', 'ci2d_version_owner',
    '2026-08-08 03:03:00.000'
  );
" >>"$SCALE_OUTPUT" 2>&1
cost_scale_exit=$?
set -e
if [[ "$cost_scale_exit" -eq 0 ]]; then
  assert_equals "1.24" "$(mysql_query "SELECT CAST(\`totalCost\` AS CHAR) FROM \`ServiceItemVersion\` WHERE \`id\` = 'ci2d_cost_scale';")" \
    "MySQL direct SQL rounds totalCost over-scale under current SQL mode"
  printf 'MySQL totalCost over-scale behavior: accepted and rounded\n'
else
  printf 'MySQL totalCost over-scale behavior: rejected under current SQL mode\n'
fi

summary_rows="$(mysql_query "
  SELECT CONCAT(
    COUNT(*), '|',
    CAST(SUM(latest.totalCost) AS CHAR)
  )
  FROM \`ServiceItemVersion\` latest
  JOIN (
    SELECT \`serviceItemId\`, MAX(\`versionNumber\`) AS \`latestVersion\`
    FROM \`ServiceItemVersion\`
    WHERE \`serviceItemId\` IN ('ci2d_item_a','ci2d_item_b','ci2d_item_c')
    GROUP BY \`serviceItemId\`
  ) selected
    ON selected.\`serviceItemId\` = latest.\`serviceItemId\`
    AND selected.\`latestVersion\` = latest.\`versionNumber\`;
")"
assert_equals "3|160.00" "$summary_rows" \
  "latest-version summary is three items and 160.00"
assert_equals "650.00" "$(mysql_query "SELECT CAST(\`totalCost\` AS CHAR) FROM \`ServiceRecordVersion\` WHERE \`id\` = 'ci2d_service_a_v2';")" \
  "ServiceRecord totalCost remains independent"

printf 'Running hard-gate Vehicle 2D application tests\n'
pnpm prisma:generate
pnpm exec vitest run \
  src/test/service-item-policy.test.ts \
  src/test/service-item-transactions.test.ts \
  src/test/service-item-queries.test.ts \
  src/test/service-item-api.test.ts \
  src/test/service-item-validation.test.ts

printf 'Re-running migration deploy for idempotency\n'
pnpm exec prisma migrate deploy --schema prisma/schema.prisma
assert_equals "7" "$(successful_migration_count)" \
  "idempotent deploy keeps seven successful migrations"
assert_equals "1" "$(mysql_query "SELECT COUNT(*) FROM \`_prisma_migrations\` WHERE \`migration_name\` = '$TARGET_MIGRATION' AND \`finished_at\` IS NOT NULL AND \`rolled_back_at\` IS NULL;")" \
  "idempotent deploy keeps one Vehicle 2D migration record"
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
assert_equals "0" "$drift_exit_code" "Prisma migrate diff exits successfully"
if [[ -s "$DRIFT_OUTPUT" ]]; then
  drift_message="$(tr -d '\r\n' <"$DRIFT_OUTPUT")"
  if [[ "$drift_message" != "No difference detected." ]]; then
    printf 'Validation failed: drift output contains DDL\n' >&2
    exit 1
  fi
  printf 'PASS: drift output reports no difference\n'
else
  printf 'PASS: drift output is empty\n'
fi
assert_equals "14" "$(mysql_query "SELECT COUNT(*) FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = '$CI_MYSQL_DATABASE' AND TRIGGER_NAME IN ($old_trigger_filter,$new_trigger_filter);")" \
  "triggers pass independent SQL validation outside Prisma drift"

printf 'Running complete application validation\n'
pnpm prisma:validate
pnpm prisma:generate
pnpm lint
pnpm typecheck
NO_COLOR=1 FORCE_COLOR=0 pnpm test 2>&1 | tee "$TEST_OUTPUT"
pnpm format:check
pnpm build
git diff --check

test_file_count="$(sed -nE 's/.*Test Files[[:space:]]+([0-9]+) passed.*/\1/p' "$TEST_OUTPUT" | tail -1)"
test_count="$(sed -nE 's/.*Tests[[:space:]]+([0-9]+) passed.*/\1/p' "$TEST_OUTPUT" | tail -1)"
if [[ -z "$test_file_count" || "$test_file_count" -lt 57 ]]; then
  printf 'Validation failed: fewer than 57 passing test files\n' >&2
  exit 1
fi
printf 'PASS: full suite passes %s test files\n' "$test_file_count"
if [[ -z "$test_count" || "$test_count" -lt 458 ]]; then
  printf 'Validation failed: fewer than 458 passing tests\n' >&2
  exit 1
fi
printf 'PASS: full suite passes %s tests\n' "$test_count"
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
printf 'Vehicle 2D MySQL 8 validation completed successfully\n'
