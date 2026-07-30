#!/usr/bin/env bash
set -Eeuo pipefail

BASELINE_COMMIT="decf2c8ee74474fe640b559fa6b582e0761fc756"
ENERGY_MIGRATION="20260730120000_vehicle_2b_energy_records"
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

old_table_counts() {
  mysql_query "
    SELECT CONCAT(
      (SELECT COUNT(*) FROM \`User\`), ',',
      (SELECT COUNT(*) FROM \`Session\`), ',',
      (SELECT COUNT(*) FROM \`LoginAttempt\`), ',',
      (SELECT COUNT(*) FROM \`AuditLog\`), ',',
      (SELECT COUNT(*) FROM \`SystemState\`), ',',
      (SELECT COUNT(*) FROM \`Vehicle\`), ',',
      (SELECT COUNT(*) FROM \`VehicleAccess\`)
    );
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

printf 'MySQL version: %s\n' "$(mysql_query 'SELECT VERSION();')"
printf 'Preparing Vehicle 2B baseline from commit %s\n' "$BASELINE_COMMIT"

mkdir -p "$BASELINE_DIR"
git archive "$BASELINE_COMMIT" | tar -x -C "$BASELINE_DIR"

test -f "$BASELINE_DIR/prisma/schema.prisma"
test -d "$BASELINE_DIR/prisma/migrations"
test ! -e "$BASELINE_DIR/prisma/migrations/$ENERGY_MIGRATION"
test ! -e "$BASELINE_DIR/.github/workflows/vehicle-2b-mysql8-validation.yml"
test ! -e "$BASELINE_DIR/scripts/ci/validate-vehicle-2b-mysql8.sh"
test ! -e "$BASELINE_DIR/.env"
test ! -e "$BASELINE_DIR/.env.local"
if grep -Eq 'model EnergyRecord|model EnergyRecordVersion' \
  "$BASELINE_DIR/prisma/schema.prisma"; then
  printf 'Validation failed: baseline unexpectedly contains energy models\n' >&2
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
assert_equals "3" "$baseline_migration_files" "baseline contains three historical migrations"

printf 'Applying the three historical migrations\n'
pnpm exec prisma migrate deploy \
  --schema "$BASELINE_DIR/prisma/schema.prisma"
pnpm exec prisma migrate status \
  --schema "$BASELINE_DIR/prisma/schema.prisma"

applied_before_energy="$(
  mysql_query "
    SELECT COUNT(*)
    FROM \`_prisma_migrations\`
    WHERE \`finished_at\` IS NOT NULL
      AND \`rolled_back_at\` IS NULL;
  "
)"
failed_before_energy="$(
  mysql_query "
    SELECT COUNT(*)
    FROM \`_prisma_migrations\`
    WHERE \`finished_at\` IS NULL
       OR \`rolled_back_at\` IS NOT NULL;
  "
)"
energy_before_count="$(
  mysql_query "
    SELECT COUNT(*)
    FROM \`_prisma_migrations\`
    WHERE \`migration_name\` = '$ENERGY_MIGRATION';
  "
)"
energy_tables_before="$(
  mysql_query "
    SELECT COUNT(*)
    FROM information_schema.TABLES
    WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE'
      AND TABLE_NAME IN ('EnergyRecord', 'EnergyRecordVersion');
  "
)"

assert_equals "3" "$applied_before_energy" "all historical migrations applied"
assert_equals "0" "$failed_before_energy" "historical migrations have no failures"
assert_equals "0" "$energy_before_count" "Vehicle 2B is absent from baseline history"
assert_equals "0" "$energy_tables_before" "energy tables are absent before Vehicle 2B"

printf 'Writing synthetic Vehicle 2A baseline rows\n'
mysql_exec <<'SQL'
INSERT INTO `User` (
  `id`, `username`, `displayName`, `passwordHash`, `role`, `status`,
  `mustChangePassword`, `failedLoginCount`, `createdAt`, `updatedAt`
) VALUES
  (
    'ci_super_admin', 'ci_super_admin', 'CI Super Admin',
    'ci-placeholder-hash-not-for-authentication',
    'SUPER_ADMIN', 'ACTIVE', false, 0,
    CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
  ),
  (
    'ci_family_admin', 'ci_family_admin', 'CI Family Admin',
    'ci-placeholder-hash-not-for-authentication',
    'FAMILY_ADMIN', 'ACTIVE', false, 0,
    CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
  ),
  (
    'ci_member', 'ci_member', 'CI Member',
    'ci-placeholder-hash-not-for-authentication',
    'MEMBER', 'ACTIVE', false, 0,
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
  CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3),
  '192.0.2.10', 'CI synthetic agent'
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

INSERT INTO `Vehicle` (
  `id`, `name`, `brand`, `model`, `licensePlate`, `powertrain`, `status`,
  `archivedAt`, `createdAt`, `updatedAt`
) VALUES
  (
    'ci_vehicle_gasoline', 'CI Gasoline Vehicle', 'CI Brand', 'CI Gas Model',
    'CI-TEST-PLATE-001', 'GASOLINE', 'ACTIVE', NULL,
    CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
  ),
  (
    'ci_vehicle_bev', 'CI Electric Vehicle', 'CI Brand', 'CI EV Model',
    'CI-TEST-PLATE-002', 'BATTERY_ELECTRIC', 'ACTIVE', NULL,
    CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
  ),
  (
    'ci_vehicle_archived_phev', 'CI Archived PHEV', 'CI Brand', 'CI PHEV',
    'CI-TEST-PLATE-003', 'PLUG_IN_HYBRID', 'ARCHIVED', CURRENT_TIMESTAMP(3),
    CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
  );

INSERT INTO `VehicleAccess` (`id`, `vehicleId`, `userId`, `createdAt`)
VALUES
  (
    'ci_access_family_gas', 'ci_vehicle_gasoline', 'ci_family_admin',
    CURRENT_TIMESTAMP(3)
  ),
  (
    'ci_access_member_bev', 'ci_vehicle_bev', 'ci_member',
    CURRENT_TIMESTAMP(3)
  );
SQL

counts_before_energy="$(old_table_counts)"
assert_equals "3,1,1,1,1,3,2" "$counts_before_energy" "synthetic baseline row counts"

baseline_audit_triggers="$(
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
assert_equals "2" "$baseline_audit_triggers" "baseline AuditLog triggers exist"

printf 'Applying Vehicle 2B migration\n'
pnpm exec prisma migrate deploy --schema prisma/schema.prisma
pnpm exec prisma migrate status --schema prisma/schema.prisma

applied_after_energy="$(
  mysql_query "
    SELECT COUNT(*)
    FROM \`_prisma_migrations\`
    WHERE \`finished_at\` IS NOT NULL
      AND \`rolled_back_at\` IS NULL;
  "
)"
failed_after_energy="$(
  mysql_query "
    SELECT COUNT(*)
    FROM \`_prisma_migrations\`
    WHERE \`finished_at\` IS NULL
       OR \`rolled_back_at\` IS NOT NULL;
  "
)"
energy_after_count="$(
  mysql_query "
    SELECT COUNT(*)
    FROM \`_prisma_migrations\`
    WHERE \`migration_name\` = '$ENERGY_MIGRATION'
      AND \`finished_at\` IS NOT NULL
      AND \`rolled_back_at\` IS NULL;
  "
)"

assert_equals "4" "$applied_after_energy" "Vehicle 2B adds exactly one migration"
assert_equals "0" "$failed_after_energy" "migration history has no failures"
assert_equals "1" "$energy_after_count" "Vehicle 2B has one successful history row"

counts_after_energy="$(old_table_counts)"
assert_equals "$counts_before_energy" "$counts_after_energy" "all old table row counts are preserved"

synthetic_rows_preserved="$(
  mysql_query "
    SELECT CONCAT(
      (SELECT COUNT(*) FROM \`Vehicle\`
        WHERE \`id\` IN (
          'ci_vehicle_gasoline',
          'ci_vehicle_bev',
          'ci_vehicle_archived_phev'
        )), ',',
      (SELECT COUNT(*) FROM \`VehicleAccess\`
        WHERE \`id\` IN ('ci_access_family_gas', 'ci_access_member_bev')), ',',
      (SELECT COUNT(*) FROM \`Session\` WHERE \`id\` = 'ci_session'), ',',
      (SELECT COUNT(*) FROM \`AuditLog\` WHERE \`id\` = 'ci_audit_baseline')
    );
  "
)"
assert_equals "3,2,1,1" "$synthetic_rows_preserved" "synthetic Vehicle 2A rows remain linked"

printf 'Validating AuditAction enum and original AuditLog triggers\n'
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
  VEHICLE_ACCESS_REVOKED \
  ENERGY_RECORD_CREATED \
  ENERGY_RECORD_CORRECTED; do
  assert_contains "$audit_action_type" "'$audit_action'" "AuditAction contains $audit_action"
done

mysql_exec <<'SQL'
INSERT INTO `AuditLog`
  (`id`, `actorUserId`, `action`, `targetType`, `targetId`, `createdAt`)
VALUES
  (
    'ci_audit_energy_created', 'ci_super_admin', 'ENERGY_RECORD_CREATED',
    'EnergyRecord', 'ci_energy_record_fuel', CURRENT_TIMESTAMP(3)
  ),
  (
    'ci_audit_energy_corrected', 'ci_super_admin', 'ENERGY_RECORD_CORRECTED',
    'EnergyRecord', 'ci_energy_record_fuel', CURRENT_TIMESTAMP(3)
  );
SQL

assert_equals \
  "2" \
  "$(mysql_query "SELECT COUNT(*) FROM \`AuditLog\` WHERE \`id\` IN ('ci_audit_energy_created', 'ci_audit_energy_corrected');")" \
  "both energy AuditAction values are writable"

expect_mysql_failure \
  "invalid AuditAction" \
  "INSERT INTO \`AuditLog\`
    (\`id\`, \`actorUserId\`, \`action\`, \`targetType\`, \`createdAt\`)
   VALUES
    ('ci_audit_invalid', 'ci_super_admin', 'ENERGY_RECORD_INVALID_CI_ACTION',
     'EnergyRecord', CURRENT_TIMESTAMP(3));"

audit_trigger_count="$(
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
assert_equals "2" "$audit_trigger_count" "both AuditLog triggers remain"

expect_mysql_failure \
  "AuditLog update trigger" \
  "UPDATE \`AuditLog\`
   SET \`targetType\` = 'Changed'
   WHERE \`id\` = 'ci_audit_baseline';"
expect_mysql_failure \
  "AuditLog delete trigger" \
  "DELETE FROM \`AuditLog\` WHERE \`id\` = 'ci_audit_baseline';"

printf 'Validating energy table columns and collations\n'
mysql_query "SHOW CREATE TABLE \`EnergyRecord\`;" >"$TEMP_ROOT/show-energy-record.txt"
mysql_query "SHOW CREATE TABLE \`EnergyRecordVersion\`;" >"$TEMP_ROOT/show-energy-version.txt"
mysql_query "SHOW FULL COLUMNS FROM \`EnergyRecord\`;" >"$TEMP_ROOT/columns-energy-record.txt"
mysql_query "SHOW FULL COLUMNS FROM \`EnergyRecordVersion\`;" >"$TEMP_ROOT/columns-energy-version.txt"

assert_equals \
  "varchar(30)|NO|utf8mb4|utf8mb4_unicode_ci" \
  "$(mysql_query "SELECT CONCAT(COLUMN_TYPE, '|', IS_NULLABLE, '|', CHARACTER_SET_NAME, '|', COLLATION_NAME) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'EnergyRecord' AND COLUMN_NAME = 'id';")" \
  "EnergyRecord.id definition"
assert_equals \
  "varchar(30)|NO" \
  "$(mysql_query "SELECT CONCAT(COLUMN_TYPE, '|', IS_NULLABLE) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'EnergyRecord' AND COLUMN_NAME = 'vehicleId';")" \
  "EnergyRecord.vehicleId definition"
assert_equals \
  "enum('FUEL','CHARGING')|NO" \
  "$(mysql_query "SELECT CONCAT(COLUMN_TYPE, '|', IS_NULLABLE) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'EnergyRecord' AND COLUMN_NAME = 'type';")" \
  "EnergyRecord.type definition"
assert_equals \
  "varchar(30)|NO" \
  "$(mysql_query "SELECT CONCAT(COLUMN_TYPE, '|', IS_NULLABLE) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'EnergyRecord' AND COLUMN_NAME = 'createdByUserId';")" \
  "EnergyRecord.createdByUserId definition"
assert_equals \
  "datetime(3)|NO|CURRENT_TIMESTAMP(3)" \
  "$(mysql_query "SELECT CONCAT(COLUMN_TYPE, '|', IS_NULLABLE, '|', COLUMN_DEFAULT) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'EnergyRecord' AND COLUMN_NAME = 'createdAt';")" \
  "EnergyRecord.createdAt definition"

for field_definition in \
  "id|varchar(30)|NO" \
  "energyRecordId|varchar(30)|NO" \
  "versionNumber|int|NO" \
  "occurredAt|datetime(3)|NO" \
  "odometerKm|decimal(10,1)|NO" \
  "quantity|decimal(10,3)|NO" \
  "totalCost|decimal(12,2)|NO" \
  "stationName|varchar(120)|YES" \
  "locationName|varchar(160)|YES" \
  "notes|text|YES" \
  "fuelGrade|varchar(30)|YES" \
  "isFullTank|tinyint(1)|YES" \
  "chargingMode|enum('AC','DC')|YES" \
  "startSoc|int|YES" \
  "endSoc|int|YES" \
  "durationMinutes|int|YES" \
  "createdByUserId|varchar(30)|NO" \
  "correctionReason|varchar(500)|YES" \
  "createdAt|datetime(3)|NO"; do
  field_name="${field_definition%%|*}"
  expected_definition="${field_definition#*|}"
  actual_definition="$(
    mysql_query "
      SELECT CONCAT(COLUMN_TYPE, '|', IS_NULLABLE)
      FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE'
        AND TABLE_NAME = 'EnergyRecordVersion'
        AND COLUMN_NAME = '$field_name';
    "
  )"
  assert_equals "$expected_definition" "$actual_definition" "EnergyRecordVersion.$field_name definition"
done

assert_equals \
  "CURRENT_TIMESTAMP(3)" \
  "$(mysql_query "SELECT COLUMN_DEFAULT FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'EnergyRecordVersion' AND COLUMN_NAME = 'createdAt';")" \
  "EnergyRecordVersion.createdAt default"

table_collations="$(
  mysql_query "
    SELECT GROUP_CONCAT(CONCAT(TABLE_NAME, '=', TABLE_COLLATION)
      ORDER BY TABLE_NAME SEPARATOR ',')
    FROM information_schema.TABLES
    WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE'
      AND TABLE_NAME IN (
        'User',
        'Vehicle',
        'EnergyRecord',
        'EnergyRecordVersion'
      );
  "
)"
assert_equals \
  "EnergyRecord=utf8mb4_unicode_ci,EnergyRecordVersion=utf8mb4_unicode_ci,User=utf8mb4_unicode_ci,Vehicle=utf8mb4_unicode_ci" \
  "$table_collations" \
  "energy and referenced table collations are compatible"

printf 'Validating energy indexes and foreign keys\n'
assert_equals "id" "$(index_columns EnergyRecord PRIMARY)" "EnergyRecord primary index"
assert_equals \
  "vehicleId,type,createdAt" \
  "$(index_columns EnergyRecord EnergyRecord_vehicleId_type_createdAt_idx)" \
  "EnergyRecord vehicle/type/time index"
assert_equals \
  "createdByUserId,createdAt" \
  "$(index_columns EnergyRecord EnergyRecord_createdByUserId_createdAt_idx)" \
  "EnergyRecord creator/time index"
assert_equals "id" "$(index_columns EnergyRecordVersion PRIMARY)" "EnergyRecordVersion primary index"
assert_equals \
  "energyRecordId,versionNumber" \
  "$(index_columns EnergyRecordVersion EnergyRecordVersion_energyRecordId_versionNumber_key)" \
  "EnergyRecordVersion unique version index"
assert_equals \
  "0" \
  "$(mysql_query "SELECT NON_UNIQUE FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = '$CI_MYSQL_DATABASE' AND TABLE_NAME = 'EnergyRecordVersion' AND INDEX_NAME = 'EnergyRecordVersion_energyRecordId_versionNumber_key' LIMIT 1;")" \
  "EnergyRecordVersion version index is unique"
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

foreign_key_contract="$(
  mysql_query "
    SELECT GROUP_CONCAT(
      CONCAT(
        TABLE_NAME, '.', CONSTRAINT_NAME, '=',
        REFERENCED_TABLE_NAME, '|', DELETE_RULE, '|', UPDATE_RULE
      )
      ORDER BY TABLE_NAME, CONSTRAINT_NAME SEPARATOR ','
    )
    FROM information_schema.REFERENTIAL_CONSTRAINTS
    WHERE CONSTRAINT_SCHEMA = '$CI_MYSQL_DATABASE'
      AND CONSTRAINT_NAME IN (
        'EnergyRecord_vehicleId_fkey',
        'EnergyRecord_createdByUserId_fkey',
        'EnergyRecordVersion_energyRecordId_fkey',
        'EnergyRecordVersion_createdByUserId_fkey'
      );
  "
)"
assert_equals \
  "EnergyRecord.EnergyRecord_createdByUserId_fkey=User|RESTRICT|CASCADE,EnergyRecord.EnergyRecord_vehicleId_fkey=Vehicle|RESTRICT|CASCADE,EnergyRecordVersion.EnergyRecordVersion_createdByUserId_fkey=User|RESTRICT|CASCADE,EnergyRecordVersion.EnergyRecordVersion_energyRecordId_fkey=EnergyRecord|RESTRICT|CASCADE" \
  "$foreign_key_contract" \
  "all four energy foreign keys use RESTRICT"

printf 'Validating energy immutability triggers\n'
for trigger_contract in \
  "EnergyRecord_prevent_update|EnergyRecord|UPDATE" \
  "EnergyRecord_prevent_delete|EnergyRecord|DELETE" \
  "EnergyRecordVersion_prevent_update|EnergyRecordVersion|UPDATE" \
  "EnergyRecordVersion_prevent_delete|EnergyRecordVersion|DELETE"; do
  trigger_name="${trigger_contract%%|*}"
  remaining_contract="${trigger_contract#*|}"
  table_name="${remaining_contract%%|*}"
  event_name="${remaining_contract#*|}"
  actual_trigger="$(
    mysql_query "
      SELECT CONCAT(EVENT_OBJECT_TABLE, '|', ACTION_TIMING, '|', EVENT_MANIPULATION)
      FROM information_schema.TRIGGERS
      WHERE TRIGGER_SCHEMA = '$CI_MYSQL_DATABASE'
        AND TRIGGER_NAME = '$trigger_name';
    "
  )"
  assert_equals "$table_name|BEFORE|$event_name" "$actual_trigger" "$trigger_name binding"
  trigger_statement="$(
    mysql_query "
      SELECT ACTION_STATEMENT
      FROM information_schema.TRIGGERS
      WHERE TRIGGER_SCHEMA = '$CI_MYSQL_DATABASE'
        AND TRIGGER_NAME = '$trigger_name';
    "
  )"
  assert_contains "$trigger_statement" "SIGNAL SQLSTATE '45000'" "$trigger_name signals SQLSTATE 45000"
done

printf 'Writing synthetic immutable energy records and versions\n'
mysql_exec <<'SQL'
INSERT INTO `User` (
  `id`, `username`, `displayName`, `passwordHash`, `role`, `status`,
  `mustChangePassword`, `failedLoginCount`, `createdAt`, `updatedAt`
) VALUES
  (
    'ci_energy_parent_creator', 'ci_energy_parent_creator',
    'CI Energy Parent Creator', 'ci-placeholder-hash-not-for-authentication',
    'MEMBER', 'ACTIVE', false, 0,
    CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
  ),
  (
    'ci_energy_version_creator', 'ci_energy_version_creator',
    'CI Energy Version Creator', 'ci-placeholder-hash-not-for-authentication',
    'MEMBER', 'ACTIVE', false, 0,
    CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
  );

INSERT INTO `EnergyRecord` (
  `id`, `vehicleId`, `type`, `createdByUserId`, `createdAt`
) VALUES
  (
    'ci_energy_record_fuel', 'ci_vehicle_gasoline', 'FUEL',
    'ci_energy_parent_creator', CURRENT_TIMESTAMP(3)
  ),
  (
    'ci_energy_record_charge', 'ci_vehicle_bev', 'CHARGING',
    'ci_energy_parent_creator', CURRENT_TIMESTAMP(3)
  ),
  (
    'ci_energy_record_maximum', 'ci_vehicle_gasoline', 'FUEL',
    'ci_energy_parent_creator', CURRENT_TIMESTAMP(3)
  );

INSERT INTO `EnergyRecordVersion` (
  `id`, `energyRecordId`, `versionNumber`, `occurredAt`, `odometerKm`,
  `quantity`, `totalCost`, `stationName`, `locationName`, `notes`,
  `fuelGrade`, `isFullTank`, `chargingMode`, `startSoc`, `endSoc`,
  `durationMinutes`, `createdByUserId`, `correctionReason`, `createdAt`
) VALUES
  (
    'ci_energy_fuel_v1', 'ci_energy_record_fuel', 1,
    '2026-01-01 01:02:03.456', 12345.6, 45.320, 360.00,
    'CI Fuel Station', 'CI Synthetic Location', 'CI synthetic original',
    'CI-95', true, NULL, NULL, NULL, NULL,
    'ci_energy_version_creator', NULL, CURRENT_TIMESTAMP(3)
  ),
  (
    'ci_energy_fuel_v2', 'ci_energy_record_fuel', 2,
    '2026-01-02 02:03:04.567', 12346.0, 45.321, 361.00,
    'CI Fuel Station', 'CI Synthetic Location', 'CI synthetic correction',
    'CI-95', false, NULL, NULL, NULL, NULL,
    'ci_energy_version_creator', 'CI correction reason', CURRENT_TIMESTAMP(3)
  ),
  (
    'ci_energy_charge_v1', 'ci_energy_record_charge', 1,
    '2026-01-03 03:04:05.678', 0.0, 0.001, 0.00,
    'CI Charging Operator', 'CI Synthetic Location', NULL,
    NULL, NULL, 'DC', 0, 100, 1,
    'ci_energy_version_creator', NULL, CURRENT_TIMESTAMP(3)
  ),
  (
    'ci_energy_max_v1', 'ci_energy_record_maximum', 1,
    '2026-01-04 04:05:06.789', 999999999.9, 9999999.999, 9999999999.99,
    NULL, NULL, NULL, 'CI-MAX', true, NULL, NULL, NULL, NULL,
    'ci_energy_version_creator', NULL, CURRENT_TIMESTAMP(3)
  );
SQL

assert_equals "3" "$(mysql_query 'SELECT COUNT(*) FROM `EnergyRecord`;')" "all parent inserts succeed"
assert_equals "4" "$(mysql_query 'SELECT COUNT(*) FROM `EnergyRecordVersion`;')" "all version inserts succeed"
assert_equals \
  "FUEL|1|12345.6|45.320|360.00|NULL" \
  "$(mysql_query "SELECT CONCAT_WS('|', er.type, erv.versionNumber, erv.odometerKm, erv.quantity, erv.totalCost, IFNULL(erv.correctionReason, 'NULL')) FROM EnergyRecord er JOIN EnergyRecordVersion erv ON erv.energyRecordId = er.id WHERE erv.id = 'ci_energy_fuel_v1';")" \
  "Version 1 remains an exact complete original snapshot"
assert_equals \
  "FUEL|2|12346.0|45.321|361.00|CI correction reason" \
  "$(mysql_query "SELECT CONCAT_WS('|', er.type, erv.versionNumber, erv.odometerKm, erv.quantity, erv.totalCost, erv.correctionReason) FROM EnergyRecord er JOIN EnergyRecordVersion erv ON erv.energyRecordId = er.id WHERE erv.id = 'ci_energy_fuel_v2';")" \
  "Version 2 coexists as a complete correction snapshot"
assert_equals \
  "CHARGING|1|0.0|0.001|0.00|DC|0|100|1" \
  "$(mysql_query "SELECT CONCAT_WS('|', er.type, erv.versionNumber, erv.odometerKm, erv.quantity, erv.totalCost, erv.chargingMode, erv.startSoc, erv.endSoc, erv.durationMinutes) FROM EnergyRecord er JOIN EnergyRecordVersion erv ON erv.energyRecordId = er.id WHERE erv.id = 'ci_energy_charge_v1';")" \
  "charging parent and Version 1 are stored precisely"

expect_mysql_failure \
  "duplicate energy version number" \
  "INSERT INTO \`EnergyRecordVersion\`
    (\`id\`, \`energyRecordId\`, \`versionNumber\`, \`occurredAt\`,
     \`odometerKm\`, \`quantity\`, \`totalCost\`, \`createdByUserId\`,
     \`createdAt\`)
   VALUES
    ('ci_energy_fuel_v2_duplicate', 'ci_energy_record_fuel', 2,
     CURRENT_TIMESTAMP(3), 1.0, 1.000, 1.00,
     'ci_energy_version_creator', CURRENT_TIMESTAMP(3));"

expect_mysql_failure \
  "EnergyRecord update trigger" \
  "UPDATE \`EnergyRecord\`
   SET \`type\` = 'CHARGING'
   WHERE \`id\` = 'ci_energy_record_fuel';"
expect_mysql_failure \
  "EnergyRecord delete trigger" \
  "DELETE FROM \`EnergyRecord\` WHERE \`id\` = 'ci_energy_record_fuel';"
expect_mysql_failure \
  "EnergyRecordVersion update trigger" \
  "UPDATE \`EnergyRecordVersion\`
   SET \`quantity\` = 1.000
   WHERE \`id\` = 'ci_energy_fuel_v1';"
expect_mysql_failure \
  "EnergyRecordVersion delete trigger" \
  "DELETE FROM \`EnergyRecordVersion\` WHERE \`id\` = 'ci_energy_fuel_v1';"

printf 'Validating Decimal precision, sums, ranges, and direct over-scale behavior\n'
assert_equals \
  "12345.6|45.320|360.00" \
  "$(mysql_query "SELECT CONCAT_WS('|', odometerKm, quantity, totalCost) FROM \`EnergyRecordVersion\` WHERE \`id\` = 'ci_energy_fuel_v1';")" \
  "ordinary Decimal values remain exact"
assert_equals \
  "0.0|0.001|0.00" \
  "$(mysql_query "SELECT CONCAT_WS('|', odometerKm, quantity, totalCost) FROM \`EnergyRecordVersion\` WHERE \`id\` = 'ci_energy_charge_v1';")" \
  "zero and minimum positive Decimal values remain exact"
assert_equals \
  "999999999.9|9999999.999|9999999999.99" \
  "$(mysql_query "SELECT CONCAT_WS('|', odometerKm, quantity, totalCost) FROM \`EnergyRecordVersion\` WHERE \`id\` = 'ci_energy_max_v1';")" \
  "maximum Decimal values remain exact"
assert_equals \
  "90.641|721.00" \
  "$(mysql_query "SELECT CONCAT_WS('|', SUM(quantity), SUM(totalCost)) FROM \`EnergyRecordVersion\` WHERE \`energyRecordId\` = 'ci_energy_record_fuel';")" \
  "Decimal SUM remains exact"

expect_mysql_failure \
  "odometer Decimal integer overflow" \
  "INSERT INTO \`EnergyRecordVersion\`
    (\`id\`, \`energyRecordId\`, \`versionNumber\`, \`occurredAt\`,
     \`odometerKm\`, \`quantity\`, \`totalCost\`, \`createdByUserId\`,
     \`createdAt\`)
   VALUES
    ('ci_energy_bad_odometer', 'ci_energy_record_charge', 2,
     CURRENT_TIMESTAMP(3), 1000000000.0, 1.000, 1.00,
     'ci_energy_version_creator', CURRENT_TIMESTAMP(3));"
expect_mysql_failure \
  "quantity Decimal integer overflow" \
  "INSERT INTO \`EnergyRecordVersion\`
    (\`id\`, \`energyRecordId\`, \`versionNumber\`, \`occurredAt\`,
     \`odometerKm\`, \`quantity\`, \`totalCost\`, \`createdByUserId\`,
     \`createdAt\`)
   VALUES
    ('ci_energy_bad_quantity', 'ci_energy_record_charge', 2,
     CURRENT_TIMESTAMP(3), 1.0, 10000000.000, 1.00,
     'ci_energy_version_creator', CURRENT_TIMESTAMP(3));"
expect_mysql_failure \
  "total cost Decimal integer overflow" \
  "INSERT INTO \`EnergyRecordVersion\`
    (\`id\`, \`energyRecordId\`, \`versionNumber\`, \`occurredAt\`,
     \`odometerKm\`, \`quantity\`, \`totalCost\`, \`createdByUserId\`,
     \`createdAt\`)
   VALUES
    ('ci_energy_bad_cost', 'ci_energy_record_charge', 2,
     CURRENT_TIMESTAMP(3), 1.0, 1.000, 10000000000.00,
     'ci_energy_version_creator', CURRENT_TIMESTAMP(3));"

set +e
mysql_query "
  INSERT INTO \`EnergyRecordVersion\`
    (\`id\`, \`energyRecordId\`, \`versionNumber\`, \`occurredAt\`,
     \`odometerKm\`, \`quantity\`, \`totalCost\`, \`createdByUserId\`,
     \`createdAt\`)
  VALUES
    ('ci_energy_scale_behavior', 'ci_energy_record_charge', 2,
     CURRENT_TIMESTAMP(3), 1.25, 1.0009, 1.999,
     'ci_energy_version_creator', CURRENT_TIMESTAMP(3));
" >"$SCALE_OUTPUT" 2>&1
scale_exit_code=$?
set -e

if [[ "$scale_exit_code" -eq 0 ]]; then
  stored_scale_values="$(
    mysql_query "
      SELECT CONCAT_WS('|', odometerKm, quantity, totalCost)
      FROM \`EnergyRecordVersion\`
      WHERE \`id\` = 'ci_energy_scale_behavior';
    "
  )"
  printf 'INFO: MySQL accepted direct over-scale SQL and stored rounded values %s\n' \
    "$stored_scale_values"
else
  printf 'INFO: MySQL rejected direct over-scale SQL under its active SQL mode\n'
fi

printf 'Validating runtime RESTRICT behavior\n'
expect_mysql_failure \
  "Vehicle delete with energy records" \
  "DELETE FROM \`Vehicle\` WHERE \`id\` = 'ci_vehicle_gasoline';"
expect_mysql_failure \
  "EnergyRecord creator User delete" \
  "DELETE FROM \`User\` WHERE \`id\` = 'ci_energy_parent_creator';"
expect_mysql_failure \
  "EnergyRecordVersion creator User delete" \
  "DELETE FROM \`User\` WHERE \`id\` = 'ci_energy_version_creator';"

printf 'Validating migration idempotency\n'
old_counts_before_second_deploy="$(old_table_counts)"
energy_counts_before_second_deploy="$(
  mysql_query "
    SELECT CONCAT(
      (SELECT COUNT(*) FROM \`EnergyRecord\`), ',',
      (SELECT COUNT(*) FROM \`EnergyRecordVersion\`)
    );
  "
)"
energy_triggers_before_second_deploy="$(
  mysql_query "
    SELECT COUNT(*)
    FROM information_schema.TRIGGERS
    WHERE TRIGGER_SCHEMA = '$CI_MYSQL_DATABASE'
      AND TRIGGER_NAME IN (
        'EnergyRecord_prevent_update',
        'EnergyRecord_prevent_delete',
        'EnergyRecordVersion_prevent_update',
        'EnergyRecordVersion_prevent_delete'
      );
  "
)"

pnpm exec prisma migrate deploy --schema prisma/schema.prisma

assert_equals \
  "$old_counts_before_second_deploy" \
  "$(old_table_counts)" \
  "second deploy preserves old table counts"
assert_equals \
  "$energy_counts_before_second_deploy" \
  "$(mysql_query "SELECT CONCAT((SELECT COUNT(*) FROM \`EnergyRecord\`), ',', (SELECT COUNT(*) FROM \`EnergyRecordVersion\`));")" \
  "second deploy preserves energy rows"
assert_equals \
  "$energy_triggers_before_second_deploy" \
  "$(mysql_query "SELECT COUNT(*) FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = '$CI_MYSQL_DATABASE' AND TRIGGER_NAME IN ('EnergyRecord_prevent_update', 'EnergyRecord_prevent_delete', 'EnergyRecordVersion_prevent_update', 'EnergyRecordVersion_prevent_delete');")" \
  "second deploy does not duplicate energy triggers"
assert_equals \
  "1" \
  "$(mysql_query "SELECT COUNT(*) FROM \`_prisma_migrations\` WHERE \`migration_name\` = '$ENERGY_MIGRATION' AND \`finished_at\` IS NOT NULL AND \`rolled_back_at\` IS NULL;")" \
  "Vehicle 2B still has one successful migration row"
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

if [[ -s "$DRIFT_OUTPUT" ]]; then
  drift_message="$(tr -d '\r\n' <"$DRIFT_OUTPUT")"

  if [[ "$drift_message" != "No difference detected." ]]; then
    printf 'Validation failed: drift output contains structural changes\n' >&2
    sed -n '1,160p' "$DRIFT_OUTPUT" >&2
    exit 1
  fi
fi

printf 'PASS: schema drift check returned exit code 0 with no structural changes\n'
printf 'INFO: six immutability triggers were independently verified as non-Prisma objects\n'

printf 'Running complete application validation\n'
pnpm prisma:validate
pnpm prisma:generate
pnpm lint
pnpm typecheck
NO_COLOR=1 FORCE_COLOR=0 pnpm test | tee "$TEST_OUTPUT"
grep -Eq 'Test Files[[:space:]]+40 passed' "$TEST_OUTPUT"
grep -Eq 'Tests[[:space:]]+280 passed' "$TEST_OUTPUT"
pnpm format:check
pnpm build
git diff --check

if grep -Eqi \
  'mysql://[^[:space:]]+:[^[:space:]@]+@|DATABASE_URL=|BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY|fcg_session=' \
  "$TEST_OUTPUT" "$DRIFT_OUTPUT"; then
  printf 'Validation failed: sensitive output pattern detected\n' >&2
  exit 1
fi
printf 'PASS: captured validation output contains no sensitive patterns\n'

final_status="$(git status --short --untracked-files=all)"
if [[ -n "$final_status" ]]; then
  printf 'Validation changed the repository worktree\n' >&2
  printf '%s\n' "$final_status" >&2
  exit 1
fi

printf 'Vehicle 2B MySQL 8 validation completed successfully\n'
