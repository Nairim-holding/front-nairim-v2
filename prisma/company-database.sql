-- Estrutura inicial do banco próprio de cada empresa. NÃO EDITE nem regenere.
-- Tabelas do schema.prisma, com os detalhes que só o histórico de migrations tem
-- (gatilhos, funções, regras CHECK, valores padrão e índices parciais).
--
-- O banco de uma empresa nasce com este arquivo e recebe, em ordem, toda
-- migration de prisma/migrations que não esteja na lista abaixo — o mesmo
-- caminho que os bancos já criados percorrem. Para mudar a estrutura, crie uma
-- migration normal. Ver docs/plataforma/bancos-por-empresa/_index.md.
--
-- Migrations já contidas aqui:
-- migration: 00000000000000_init
-- migration: 20260707230551_add_user_dashboard_layout
-- migration: 20260715004801_lease_documents
-- migration: 20260715010520_transaction_cancellation_charge
-- migration: 20260716000439_add_iptu_refund_category
-- migration: 20260804120000_add_category_dfc_group
-- migration: 20260818000000_add_property_roi
-- migration: 20260818000100_drop_property_acquisition_columns
-- migration: 20260818010000_drop_roi_settings
-- migration: 20260823000000_add_company_branding_identity
-- migration: 20260825000000_add_lease_report_fields
-- migration: 20260827000000_add_investments
-- migration: 20260829000000_etapas_3_4_7_8
-- migration: 20260906000000_property_location_confirmation
-- migration: 20260906010000_fix_lease_report_withholding
-- migration: 20260908000000_restore_audit_trail
-- migration: 20260911000000_move_logs_to_mongodb
-- migration: 20260914120000_holiday_state_scope
-- migration: 20260914150000_contact_whatsapp_notification_phone
-- migration: 20260926000000_property_sale_company_access_lease_expiry
-- migration: 20260926044030_add_manager_role
-- migration: 20260928000000_property_sale_notes
-- migration: 20261004000000_property_repairs
-- migration: 20261004010000_repair_supplier_relation
-- migration: 20261006000000_repair_items_and_professionals
-- migration: 20261006010000_reporting_indexes
-- migration: 20261007000000_complete_audit_coverage
-- migration: 20261013000000_transaction_canceled_at
-- migration: 20261013010000_property_roi
-- migration: 20261025000000_transaction_statement_order
-- migration: 20261130000000_open_finance_connection
-- migration: 20261211000000_ai_chat_assistant
-- migration: 20261218000000_open_finance_reconciliation
-- migration: 20261218010000_ai_model_profiles
-- migration: 20261218020000_ai_model_providers
-- migration: 20261219000000_open_finance_ignored_movements
-- migration: 20261222000000_whatsapp_agent
-- migration: 20261222010000_open_finance_settings

-- ═════════════════════════════════════════════════════════════════════════════
-- Tabelas (prisma migrate diff --from-empty --to-schema prisma/schema.prisma)
-- ═════════════════════════════════════════════════════════════════════════════


-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE', 'OTHER');

-- CreateEnum
CREATE TYPE "AuditAction" AS ENUM ('LOGIN', 'LOGIN_FAILED', 'CREATE', 'UPDATE', 'DELETE', 'EXPORT', 'IMPORT');

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('DEFAULT', 'ADMIN', 'SUPER_ADMIN', 'MANAGER');

-- CreateEnum
CREATE TYPE "PropertyStatus" AS ENUM ('OCCUPIED', 'AVAILABLE', 'SOLD');

-- CreateEnum
CREATE TYPE "DocumentType" AS ENUM ('TITLE_DEED', 'REGISTRATION', 'OTHER', 'PROPERTY_RECORD', 'IMAGE', 'LEASE_CONTRACT', 'PROPERTY_SALE');

-- CreateEnum
CREATE TYPE "LeaseStatus" AS ENUM ('EXPIRED', 'EXPIRING', 'ACTIVE', 'CANCELED');

-- CreateEnum
CREATE TYPE "PaymentCondition" AS ENUM ('IN_FULL_15_DISCOUNT', 'SECOND_INSTALLMENT_10_DISCOUNT', 'INSTALLMENTS');

-- CreateEnum
CREATE TYPE "TransactionType" AS ENUM ('INCOME', 'EXPENSE');

-- CreateEnum
CREATE TYPE "DfcGroup" AS ENUM ('TAXES', 'VARIABLE_EXPENSE', 'FIXED_EXPENSE', 'PAYROLL');

-- CreateEnum
CREATE TYPE "TransactionStatus" AS ENUM ('PENDING', 'COMPLETED');

-- CreateEnum
CREATE TYPE "PaymentMode" AS ENUM ('PARCELADO', 'RECORRENTE');

-- CreateEnum
CREATE TYPE "RecurringFrequency" AS ENUM ('WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY', 'BIWEEKLY', 'BIMONTHLY', 'SEMIANNUAL');

-- CreateEnum
CREATE TYPE "PlanningType" AS ENUM ('FIXED', 'VARIABLE');

-- CreateEnum
CREATE TYPE "InvestmentProductType" AS ENUM ('CDB', 'RDB', 'LCI', 'LCA', 'LC', 'LF', 'TESOURO_DIRETO', 'POUPANCA', 'DEBENTURE', 'CRI', 'CRA', 'COE', 'FUNDO', 'PREVIDENCIA', 'ACAO', 'FII', 'ETF', 'BDR', 'CRIPTO', 'OUTRO');

-- CreateEnum
CREATE TYPE "InvestmentTransactionType" AS ENUM ('CONTRIBUTION', 'REDEMPTION');

-- CreateEnum
CREATE TYPE "ContactChannelKind" AS ENUM ('CELLPHONE', 'PHONE', 'EMAIL');

-- CreateEnum
CREATE TYPE "HolidayScope" AS ENUM ('NATIONAL', 'MUNICIPAL', 'STATE');

-- CreateEnum
CREATE TYPE "LeaseNotificationChannel" AS ENUM ('EMAIL', 'WHATSAPP');

-- CreateEnum
CREATE TYPE "LeaseOverdueStatus" AS ENUM ('NOTIFIED', 'NEGOTIATING');

-- CreateEnum
CREATE TYPE "AiMessageRole" AS ENUM ('SYSTEM', 'USER', 'ASSISTANT', 'TOOL');

-- CreateEnum
CREATE TYPE "AiAnswerKind" AS ENUM ('ANSWER', 'NOT_FOUND', 'FORBIDDEN', 'REFUSAL', 'ERROR', 'ABORTED');

-- CreateEnum
CREATE TYPE "AiGrounding" AS ENUM ('VERIFIED', 'UNVERIFIED', 'NOT_APPLICABLE');

-- CreateTable
CREATE TABLE "Company" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    "db_quota_mb" INTEGER,

    CONSTRAINT "Company_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompanyBranding" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "logo_url" TEXT,
    "favicon_url" TEXT,
    "primary_color" TEXT,
    "secondary_color" TEXT,
    "company_name" TEXT,
    "company_info" JSONB,
    "trade_name" TEXT,
    "app_title" TEXT,
    "app_description" TEXT,
    "logo_sidebar_url" TEXT,
    "logo_dark_url" TEXT,
    "og_image_url" TEXT,
    "legal_name" TEXT,
    "cnpj" VARCHAR(18),
    "phone" VARCHAR(20),
    "email" TEXT,
    "zip_code" VARCHAR(10),
    "street" TEXT,
    "number" TEXT,
    "complement" TEXT,
    "district" TEXT,
    "city" TEXT,
    "state" VARCHAR(2),
    "accent_color" TEXT,
    "success_color" TEXT,
    "warning_color" TEXT,
    "error_color" TEXT,
    "info_color" TEXT,
    "bg_color" TEXT,
    "card_color" TEXT,
    "border_color" TEXT,
    "text_color" TEXT,
    "primary_color_dark" TEXT,
    "secondary_color_dark" TEXT,
    "accent_color_dark" TEXT,
    "success_color_dark" TEXT,
    "warning_color_dark" TEXT,
    "error_color_dark" TEXT,
    "info_color_dark" TEXT,
    "bg_color_dark" TEXT,
    "card_color_dark" TEXT,
    "border_color_dark" TEXT,
    "text_color_dark" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompanyBranding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Agency" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "trade_name" TEXT NOT NULL,
    "legal_name" TEXT NOT NULL,
    "cnpj" VARCHAR(18) NOT NULL,
    "state_registration" TEXT,
    "municipal_registration" TEXT,
    "license_number" VARCHAR(20),
    "commission_category_id" TEXT,
    "commission_subcategory_id" TEXT,
    "commission_percentage" DECIMAL(5,2),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "Agency_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Property" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,
    "agency_id" TEXT,
    "type_id" TEXT NOT NULL,
    "center_id" TEXT,
    "debit_center_id" TEXT,
    "category_id" TEXT,
    "subcategory_id" TEXT,
    "iptu_refund_category_id" TEXT,
    "iptu_refund_subcategory_id" TEXT,
    "title" TEXT NOT NULL,
    "registration_number" VARCHAR(50),
    "bedrooms" INTEGER NOT NULL,
    "bathrooms" INTEGER NOT NULL,
    "half_bathrooms" INTEGER NOT NULL,
    "garage_spaces" INTEGER NOT NULL,
    "area_total" DOUBLE PRECISION NOT NULL,
    "area_built" DOUBLE PRECISION NOT NULL,
    "frontage" DOUBLE PRECISION NOT NULL,
    "furnished" BOOLEAN NOT NULL,
    "floor_number" INTEGER,
    "tax_registration" VARCHAR(20) NOT NULL,
    "income_tax_withholding" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "Property_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Repair" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "property_id" TEXT NOT NULL,
    "event_date" DATE NOT NULL,
    "event_type" VARCHAR(20) NOT NULL,
    "problem_type" VARCHAR(40) NOT NULL,
    "problem_types" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "description" TEXT NOT NULL,
    "professional" TEXT NOT NULL,
    "supplier_id" TEXT,
    "service_amount" DECIMAL(20,2) NOT NULL,
    "materials_amount" DECIMAL(20,2) NOT NULL,
    "payment_method" TEXT NOT NULL,
    "payment_conditions" TEXT NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'PLANNED',
    "start_date" DATE,
    "completion_date" DATE,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "Repair_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RepairProfessional" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "repair_id" TEXT NOT NULL,
    "supplier_id" TEXT NOT NULL,

    CONSTRAINT "RepairProfessional_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RepairItem" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "repair_id" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "supplier_id" TEXT NOT NULL,
    "professional" TEXT NOT NULL,
    "amount" DECIMAL(20,2) NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "RepairItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RepairMedia" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "repair_id" TEXT NOT NULL,
    "stage" VARCHAR(10) NOT NULL,
    "filename" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RepairMedia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PropertyIptu" (
    "id" TEXT NOT NULL,
    "property_id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "property_tax" DECIMAL(20,2),
    "property_tax_cash" DECIMAL(20,2),
    "property_tax_cash_due_date" DATE,
    "property_tax_first_installment" DECIMAL(20,2),
    "property_tax_first_installment_due_date" DATE,
    "property_tax_second_installment" DECIMAL(20,2),
    "property_tax_second_installment_due_date" DATE,
    "iptu_installments_count" INTEGER,
    "iptu_installments" JSONB,
    "payment_condition" "PaymentCondition",
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "PropertyIptu_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "password" TEXT NOT NULL,
    "birth_date" DATE NOT NULL,
    "gender" "Gender" NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'DEFAULT',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    "all_companies_access" BOOLEAN NOT NULL DEFAULT false,
    "allowed_company_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "user_group_id" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "photo_url" TEXT,
    "phone_country_code" VARCHAR(5),
    "phone_area_code" VARCHAR(5),
    "phone" VARCHAR(20),
    "phone_extension" VARCHAR(10),
    "has_time_restriction" BOOLEAN NOT NULL DEFAULT false,
    "created_by" TEXT,
    "updated_by" TEXT,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserAccessSchedule" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "day_of_week" SMALLINT NOT NULL,
    "start_time" TIME NOT NULL,
    "end_time" TIME NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserAccessSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserGroup" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "UserGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserGroupPermission" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "user_group_id" TEXT NOT NULL,
    "resource" VARCHAR(60) NOT NULL,
    "can_view" BOOLEAN NOT NULL DEFAULT false,
    "can_create" BOOLEAN NOT NULL DEFAULT false,
    "can_edit" BOOLEAN NOT NULL DEFAULT false,
    "can_delete" BOOLEAN NOT NULL DEFAULT false,
    "can_export" BOOLEAN NOT NULL DEFAULT false,
    "can_custom_field" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserGroupPermission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLogOutbox" (
    "id" TEXT NOT NULL,
    "company_id" TEXT,
    "user_id" TEXT,
    "user_name" TEXT,
    "user_email" TEXT,
    "action" "AuditAction" NOT NULL,
    "table_name" VARCHAR(60) NOT NULL,
    "record_id" TEXT,
    "old_values" JSONB,
    "new_values" JSONB,
    "ip" VARCHAR(45),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLogOutbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserColumnPreference" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "resource" VARCHAR(100) NOT NULL,
    "column_order" JSONB NOT NULL DEFAULT '[]',
    "column_widths" JSONB NOT NULL DEFAULT '{}',
    "visible_columns" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserColumnPreference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserDashboardLayout" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "resource" VARCHAR(100) NOT NULL,
    "layout" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserDashboardLayout_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Document" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "property_id" TEXT,
    "lease_id" TEXT,
    "transaction_id" TEXT,
    "created_by" TEXT,
    "file_path" TEXT NOT NULL,
    "file_type" TEXT NOT NULL,
    "description" TEXT,
    "type" "DocumentType" NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    "is_featured" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "Document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Owner" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "internal_code" TEXT NOT NULL,
    "occupation" TEXT,
    "marital_status" TEXT,
    "cpf" VARCHAR(14),
    "cnpj" VARCHAR(20),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    "municipal_registration" TEXT,
    "state_registration" TEXT,

    CONSTRAINT "Owner_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Tenant" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "internal_code" TEXT NOT NULL,
    "nationality" VARCHAR(100),
    "occupation" TEXT,
    "marital_status" TEXT,
    "cpf" VARCHAR(14),
    "rg" VARCHAR(20),
    "rg_issuing_body" VARCHAR(50),
    "rg_issuing_state" VARCHAR(2),
    "cnpj" VARCHAR(20),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    "municipal_registration" TEXT,
    "state_registration" TEXT,

    CONSTRAINT "Tenant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Lease" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "property_id" TEXT NOT NULL,
    "type_id" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "agency_id" TEXT,
    "financial_institution_id" TEXT,
    "contract_number" TEXT NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "rent_amount" DECIMAL(20,2) NOT NULL,
    "condo_fee" DECIMAL(20,2),
    "property_tax" DECIMAL(20,2),
    "extra_charges" DECIMAL(20,2),
    "discount_amount" DECIMAL(20,2),
    "commission_amount" DECIMAL(20,2),
    "agency_commission" DECIMAL(5,2),
    "rent_due_day" INTEGER NOT NULL,
    "tax_due_day" INTEGER,
    "condo_due_day" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    "canceled_at" TIMESTAMP(3),
    "cancellation_justification" TEXT,
    "cancellation_penalty" DECIMAL(20,2),
    "other_cancellation_amounts" DECIMAL(20,2),
    "status" "LeaseStatus" NOT NULL DEFAULT 'ACTIVE',
    "payment_condition" "PaymentCondition",
    "property_tax_cash" DECIMAL(20,2),
    "property_tax_cash_due_date" DATE,
    "property_tax_first_installment" DECIMAL(20,2),
    "property_tax_first_installment_due_date" DATE,
    "property_tax_second_installment" DECIMAL(20,2),
    "property_tax_second_installment_due_date" DATE,
    "iptu_year" INTEGER,
    "iptu_installments" JSONB,
    "iptu_installments_due_dates" JSONB,
    "iptu_installments_count" INTEGER,
    "insurance_company" TEXT,
    "insurance_type" TEXT,
    "insurance_policy" TEXT,
    "guarantors" JSONB,
    "adjustment_index_id" TEXT,
    "overdue_status" "LeaseOverdueStatus",

    CONSTRAINT "Lease_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PropertyValue" (
    "id" TEXT NOT NULL,
    "property_id" TEXT NOT NULL,
    "purchase_value" DECIMAL(20,2),
    "market_value" DECIMAL(20,2),
    "rental_value" DECIMAL(20,2),
    "condo_fee" DECIMAL(20,2) NOT NULL,
    "property_tax" DECIMAL(20,2) NOT NULL,
    "status" "PropertyStatus" NOT NULL,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    "extra_charges" DECIMAL(20,2),
    "sale_value" DECIMAL(20,2),
    "sale_buyer" TEXT,
    "sale_notes" TEXT,
    "sale_date" DATE,
    "purchase_date" DATE,
    "vacancy_months_per_year" DECIMAL(4,2),

    CONSTRAINT "PropertyValue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PropertyType" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "PropertyType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Address" (
    "id" TEXT NOT NULL,
    "zip_code" VARCHAR(10) NOT NULL,
    "street" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "district" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    "block" TEXT,
    "complement" TEXT,
    "lot" TEXT,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "location_confirmation" TEXT,

    CONSTRAINT "Address_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Contact" (
    "id" TEXT NOT NULL,
    "contact" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    "cellphone" TEXT,
    "whatsapp_notification_phone" TEXT,
    "agency_id" TEXT,
    "owner_id" TEXT,
    "tenant_id" TEXT,
    "supplier_id" TEXT,

    CONSTRAINT "Contact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Favorite" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "property_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "Favorite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgencyAddress" (
    "id" TEXT NOT NULL,
    "agency_id" TEXT NOT NULL,
    "address_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "AgencyAddress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PropertyAddress" (
    "id" TEXT NOT NULL,
    "property_id" TEXT NOT NULL,
    "address_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "PropertyAddress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OwnerAddress" (
    "id" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,
    "address_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "OwnerAddress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TenantAddress" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "address_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "TenantAddress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinancialInstitution" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "account_number" VARCHAR(50),
    "agency_number" VARCHAR(20),
    "bank_number" VARCHAR(20),

    CONSTRAINT "FinancialInstitution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OpenFinanceConnection" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "profile" TEXT NOT NULL,
    "item_id" TEXT,
    "account_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OpenFinanceConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OpenFinanceSettings" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "source" VARCHAR(20) NOT NULL DEFAULT 'bank',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OpenFinanceSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OpenFinanceIgnoredMovement" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "movement_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OpenFinanceIgnoredMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Category" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "TransactionType" NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "dfc_group" "DfcGroup",
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "Category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Subcategory" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "category_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "Subcategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IptuAuditSettings" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "income_category_id" TEXT,
    "income_subcategory_id" TEXT,
    "expense_category_id" TEXT,
    "expense_subcategory_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IptuAuditSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoiSettings" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "lines" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RoiSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Card" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "limit" DECIMAL(20,2) NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    "closing_day" INTEGER,
    "due_day" INTEGER,
    "brand" TEXT NOT NULL DEFAULT 'Outro',
    "current_balance" DECIMAL(20,2) NOT NULL DEFAULT 0,

    CONSTRAINT "Card_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Center" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "TransactionType" NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "Center_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Supplier" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "sequential_id" SERIAL NOT NULL,
    "legal_name" TEXT NOT NULL,
    "trade_name" TEXT,
    "cnpj" VARCHAR(20),
    "state_registration" TEXT,
    "municipal_registration" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    "cpf" VARCHAR(14),
    "internal_code" TEXT,
    "created_via" TEXT DEFAULT 'full_form',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "marital_status" TEXT,
    "occupation" TEXT,
    "agency_id" TEXT,

    CONSTRAINT "Supplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierAddress" (
    "id" TEXT NOT NULL,
    "supplier_id" TEXT NOT NULL,
    "address_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "SupplierAddress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Transaction" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "event_date" DATE NOT NULL,
    "effective_date" DATE NOT NULL,
    "purchase_date" DATE,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(20,2) NOT NULL,
    "status" "TransactionStatus" NOT NULL DEFAULT 'PENDING',
    "category_id" TEXT NOT NULL,
    "subcategory_id" TEXT,
    "financial_institution_id" TEXT NOT NULL,
    "card_id" TEXT,
    "center_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    "supplier_id" TEXT,
    "installment_number" INTEGER,
    "is_recurring" BOOLEAN NOT NULL DEFAULT false,
    "occurrence_number" INTEGER,
    "parent_transaction_id" TEXT,
    "payment_mode" "PaymentMode",
    "recurring_frequency" "RecurringFrequency",
    "recurring_group_id" TEXT,
    "installment_group_id" TEXT,
    "total_installments" INTEGER,
    "invoice_id" TEXT,
    "lease_id" TEXT,
    "transfer_group_id" TEXT,
    "is_transfer" BOOLEAN NOT NULL DEFAULT false,
    "is_cancellation_charge" BOOLEAN NOT NULL DEFAULT false,
    "canceled_at" TIMESTAMP(3),
    "statement_order" INTEGER,
    "open_finance_movement_id" UUID,

    CONSTRAINT "Transaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoices" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "card_id" TEXT NOT NULL,
    "month" INTEGER NOT NULL,
    "year" INTEGER NOT NULL,
    "total_amount" DECIMAL(20,2) NOT NULL DEFAULT 0,
    "status" "TransactionStatus" NOT NULL DEFAULT 'PENDING',
    "closing_date" DATE,
    "due_date" DATE,
    "paid_date" DATE,
    "paid_amount" DECIMAL(20,2) NOT NULL DEFAULT 0,
    "institution_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecurringConfig" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(20,2) NOT NULL,
    "frequency" "RecurringFrequency" NOT NULL,
    "category_id" TEXT NOT NULL,
    "subcategory_id" TEXT,
    "financial_institution_id" TEXT NOT NULL,
    "card_id" TEXT,
    "center_id" TEXT,
    "supplier_id" TEXT,
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "next_generation_date" DATE,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "total_occurrences" INTEGER,
    "generated_occurrences" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "RecurringConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Planning" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "category_id" TEXT NOT NULL,
    "subcategory_id" TEXT,
    "type" "PlanningType" NOT NULL,
    "default_amount" DECIMAL(20,2),
    "min_recommended" DECIMAL(20,2),
    "max_recommended" DECIMAL(20,2),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "Planning_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanningMonth" (
    "id" TEXT NOT NULL,
    "planning_id" TEXT NOT NULL,
    "month" INTEGER NOT NULL,
    "amount" DECIMAL(20,2) NOT NULL,

    CONSTRAINT "PlanningMonth_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Investment" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "financial_institution_id" TEXT NOT NULL,
    "partition" TEXT NOT NULL DEFAULT 'Principal',
    "issuer" TEXT NOT NULL,
    "product_type" "InvestmentProductType" NOT NULL,
    "product" TEXT NOT NULL,
    "application_date" DATE NOT NULL,
    "maturity_date" DATE,
    "liquidity_days" INTEGER,
    "liquidity_at_maturity" BOOLEAN NOT NULL DEFAULT false,
    "invested_amount" DECIMAL(20,2) NOT NULL,
    "notes" TEXT,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "liquidated_at" DATE,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "Investment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvestmentTransaction" (
    "id" TEXT NOT NULL,
    "investment_id" TEXT NOT NULL,
    "type" "InvestmentTransactionType" NOT NULL DEFAULT 'CONTRIBUTION',
    "date" DATE NOT NULL,
    "amount" DECIMAL(20,2) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InvestmentTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvestmentMonthBalance" (
    "id" TEXT NOT NULL,
    "investment_id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "balance" DECIMAL(20,2) NOT NULL,

    CONSTRAINT "InvestmentMonthBalance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvestmentSettings" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "independence_reference_amount" DECIMAL(20,2),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InvestmentSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContactChannel" (
    "id" TEXT NOT NULL,
    "contact_id" TEXT NOT NULL,
    "kind" "ContactChannelKind" NOT NULL,
    "value" TEXT NOT NULL,
    "label" TEXT,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "ContactChannel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdjustmentIndex" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "sgs_code" INTEGER,
    "sgs_code_12m" INTEGER,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "AdjustmentIndex_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdjustmentIndexValue" (
    "id" TEXT NOT NULL,
    "adjustment_index_id" TEXT NOT NULL,
    "reference_month" INTEGER NOT NULL,
    "reference_year" INTEGER NOT NULL,
    "monthly_rate" DECIMAL(10,4) NOT NULL,
    "accumulated_12m" DECIMAL(10,4),
    "synced_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "from_api" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "AdjustmentIndexValue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Holiday" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "description" TEXT NOT NULL,
    "scope" "HolidayScope" NOT NULL DEFAULT 'NATIONAL',
    "state" VARCHAR(2),
    "city" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "Holiday_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaseNotification" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "lease_id" TEXT NOT NULL,
    "channel" "LeaseNotificationChannel" NOT NULL,
    "recipient" TEXT,
    "message" TEXT,
    "reference_month" INTEGER NOT NULL,
    "reference_year" INTEGER NOT NULL,
    "days_overdue" INTEGER,
    "sent_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "LeaseNotification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaseExpiryReminder" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "lease_id" TEXT NOT NULL,
    "end_date" DATE NOT NULL,
    "shown_days" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "acknowledged_on" TEXT,
    "dismissed" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "LeaseExpiryReminder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiSettings" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "terms_version" VARCHAR(20),
    "terms_accepted_at" TIMESTAMP(3),
    "terms_accepted_by" TEXT,
    "daily_messages_per_user" INTEGER NOT NULL DEFAULT 40,
    "daily_tokens_per_user" INTEGER NOT NULL DEFAULT 150000,
    "monthly_cost_cap_micros" INTEGER NOT NULL DEFAULT 5000000,
    "retention_days" INTEGER NOT NULL DEFAULT 90,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiModelProfile" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "label" VARCHAR(60) NOT NULL,
    "model" VARCHAR(80) NOT NULL,
    "provider" VARCHAR(20) NOT NULL DEFAULT 'deepseek',
    "base_url" VARCHAR(200),
    "input_price_micros" INTEGER,
    "output_price_micros" INTEGER,
    "encrypted_api_key" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiModelProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiModelPreference" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "profile_id" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiModelPreference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsappConnection" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "instance_name" VARCHAR(60) NOT NULL,
    "connected" BOOLEAN NOT NULL DEFAULT false,
    "phone" VARCHAR(20),
    "conversation_id" TEXT,
    "terms_accepted_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsappConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiConversation" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "prompt_version" VARCHAR(20) NOT NULL,
    "history_start_seq" INTEGER NOT NULL DEFAULT 0,
    "last_message_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiConversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiMessage" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "conversation_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "role" "AiMessageRole" NOT NULL,
    "llm_payload" JSONB NOT NULL,
    "display_text" TEXT,
    "display_blocks" JSONB,
    "sources" JSONB,
    "client_message_id" VARCHAR(64),
    "tool_name" VARCHAR(60),
    "tool_row_count" INTEGER,
    "answer_kind" "AiAnswerKind",
    "grounding" "AiGrounding",
    "grounding_issues" JSONB,
    "model" VARCHAR(60),
    "cache_hit_tokens" INTEGER NOT NULL DEFAULT 0,
    "cache_miss_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "cost_micros" INTEGER NOT NULL DEFAULT 0,
    "latency_ms" INTEGER,
    "error_code" VARCHAR(40),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiEntityRef" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "conversation_id" TEXT NOT NULL,
    "ref" VARCHAR(16) NOT NULL,
    "entity_type" VARCHAR(20) NOT NULL,
    "entity_id" TEXT NOT NULL,
    "label" VARCHAR(200) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiEntityRef_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiUsageDaily" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "messages" INTEGER NOT NULL DEFAULT 0,
    "llm_calls" INTEGER NOT NULL DEFAULT 0,
    "tool_calls" INTEGER NOT NULL DEFAULT 0,
    "cache_hit_tokens" INTEGER NOT NULL DEFAULT 0,
    "cache_miss_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "cost_micros" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "AiUsageDaily_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Company_slug_key" ON "Company"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "CompanyBranding_company_id_key" ON "CompanyBranding"("company_id");

-- CreateIndex
CREATE INDEX "Agency_cnpj_idx" ON "Agency"("cnpj");

-- CreateIndex
CREATE INDEX "Agency_commission_category_id_idx" ON "Agency"("commission_category_id");

-- CreateIndex
CREATE INDEX "Agency_commission_subcategory_id_idx" ON "Agency"("commission_subcategory_id");

-- CreateIndex
CREATE INDEX "Agency_company_id_idx" ON "Agency"("company_id");

-- CreateIndex
CREATE INDEX "Property_owner_id_idx" ON "Property"("owner_id");

-- CreateIndex
CREATE INDEX "Property_agency_id_idx" ON "Property"("agency_id");

-- CreateIndex
CREATE INDEX "Property_center_id_idx" ON "Property"("center_id");

-- CreateIndex
CREATE INDEX "Property_debit_center_id_idx" ON "Property"("debit_center_id");

-- CreateIndex
CREATE INDEX "Property_category_id_idx" ON "Property"("category_id");

-- CreateIndex
CREATE INDEX "Property_subcategory_id_idx" ON "Property"("subcategory_id");

-- CreateIndex
CREATE INDEX "Property_iptu_refund_category_id_idx" ON "Property"("iptu_refund_category_id");

-- CreateIndex
CREATE INDEX "Property_iptu_refund_subcategory_id_idx" ON "Property"("iptu_refund_subcategory_id");

-- CreateIndex
CREATE INDEX "Property_company_id_idx" ON "Property"("company_id");

-- CreateIndex
CREATE INDEX "Repair_company_id_event_date_idx" ON "Repair"("company_id", "event_date");

-- CreateIndex
CREATE INDEX "Repair_property_id_idx" ON "Repair"("property_id");

-- CreateIndex
CREATE INDEX "Repair_supplier_id_idx" ON "Repair"("supplier_id");

-- CreateIndex
CREATE INDEX "RepairProfessional_company_id_repair_id_idx" ON "RepairProfessional"("company_id", "repair_id");

-- CreateIndex
CREATE UNIQUE INDEX "RepairProfessional_repair_id_supplier_id_key" ON "RepairProfessional"("repair_id", "supplier_id");

-- CreateIndex
CREATE INDEX "RepairItem_company_id_repair_id_idx" ON "RepairItem"("company_id", "repair_id");

-- CreateIndex
CREATE INDEX "RepairItem_supplier_id_idx" ON "RepairItem"("supplier_id");

-- CreateIndex
CREATE INDEX "RepairMedia_company_id_repair_id_idx" ON "RepairMedia"("company_id", "repair_id");

-- CreateIndex
CREATE INDEX "PropertyIptu_property_id_idx" ON "PropertyIptu"("property_id");

-- CreateIndex
CREATE INDEX "PropertyIptu_year_idx" ON "PropertyIptu"("year");

-- CreateIndex
CREATE INDEX "User_company_id_idx" ON "User"("company_id");

-- CreateIndex
CREATE INDEX "User_is_active_idx" ON "User"("is_active");

-- CreateIndex
CREATE INDEX "User_user_group_id_idx" ON "User"("user_group_id");

-- CreateIndex
CREATE UNIQUE INDEX "User_company_id_email_key" ON "User"("company_id", "email");

-- CreateIndex
CREATE INDEX "UserAccessSchedule_user_id_day_of_week_idx" ON "UserAccessSchedule"("user_id", "day_of_week");

-- CreateIndex
CREATE INDEX "UserAccessSchedule_company_id_idx" ON "UserAccessSchedule"("company_id");

-- CreateIndex
CREATE INDEX "UserGroup_company_id_idx" ON "UserGroup"("company_id");

-- CreateIndex
CREATE INDEX "UserGroup_created_by_idx" ON "UserGroup"("created_by");

-- CreateIndex
CREATE INDEX "UserGroup_updated_by_idx" ON "UserGroup"("updated_by");

-- CreateIndex
CREATE INDEX "UserGroupPermission_company_id_idx" ON "UserGroupPermission"("company_id");

-- CreateIndex
CREATE INDEX "UserGroupPermission_user_group_id_idx" ON "UserGroupPermission"("user_group_id");

-- CreateIndex
CREATE UNIQUE INDEX "UserGroupPermission_user_group_id_resource_key" ON "UserGroupPermission"("user_group_id", "resource");

-- CreateIndex
CREATE INDEX "AuditLogOutbox_company_id_idx" ON "AuditLogOutbox"("company_id");

-- CreateIndex
CREATE INDEX "AuditLogOutbox_user_id_idx" ON "AuditLogOutbox"("user_id");

-- CreateIndex
CREATE INDEX "AuditLogOutbox_action_idx" ON "AuditLogOutbox"("action");

-- CreateIndex
CREATE INDEX "AuditLogOutbox_table_name_idx" ON "AuditLogOutbox"("table_name");

-- CreateIndex
CREATE INDEX "AuditLogOutbox_created_at_idx" ON "AuditLogOutbox"("created_at");

-- CreateIndex
CREATE INDEX "AuditLogOutbox_company_id_created_at_id_idx" ON "AuditLogOutbox"("company_id", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "UserColumnPreference_user_id_idx" ON "UserColumnPreference"("user_id");

-- CreateIndex
CREATE INDEX "UserColumnPreference_resource_idx" ON "UserColumnPreference"("resource");

-- CreateIndex
CREATE INDEX "UserColumnPreference_company_id_idx" ON "UserColumnPreference"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "UserColumnPreference_company_id_user_id_resource_key" ON "UserColumnPreference"("company_id", "user_id", "resource");

-- CreateIndex
CREATE INDEX "UserDashboardLayout_user_id_idx" ON "UserDashboardLayout"("user_id");

-- CreateIndex
CREATE INDEX "UserDashboardLayout_resource_idx" ON "UserDashboardLayout"("resource");

-- CreateIndex
CREATE INDEX "UserDashboardLayout_company_id_idx" ON "UserDashboardLayout"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "UserDashboardLayout_company_id_user_id_resource_key" ON "UserDashboardLayout"("company_id", "user_id", "resource");

-- CreateIndex
CREATE INDEX "Document_property_id_idx" ON "Document"("property_id");

-- CreateIndex
CREATE INDEX "Document_lease_id_idx" ON "Document"("lease_id");

-- CreateIndex
CREATE INDEX "Document_transaction_id_idx" ON "Document"("transaction_id");

-- CreateIndex
CREATE INDEX "Document_company_id_idx" ON "Document"("company_id");

-- CreateIndex
CREATE INDEX "Owner_cpf_idx" ON "Owner"("cpf");

-- CreateIndex
CREATE INDEX "Owner_cnpj_idx" ON "Owner"("cnpj");

-- CreateIndex
CREATE INDEX "Owner_company_id_idx" ON "Owner"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "Owner_company_id_internal_code_key" ON "Owner"("company_id", "internal_code");

-- CreateIndex
CREATE INDEX "Tenant_cpf_idx" ON "Tenant"("cpf");

-- CreateIndex
CREATE INDEX "Tenant_cnpj_idx" ON "Tenant"("cnpj");

-- CreateIndex
CREATE INDEX "Tenant_company_id_idx" ON "Tenant"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "Tenant_company_id_internal_code_key" ON "Tenant"("company_id", "internal_code");

-- CreateIndex
CREATE INDEX "Lease_property_id_idx" ON "Lease"("property_id");

-- CreateIndex
CREATE INDEX "Lease_adjustment_index_id_idx" ON "Lease"("adjustment_index_id");

-- CreateIndex
CREATE INDEX "Lease_tenant_id_idx" ON "Lease"("tenant_id");

-- CreateIndex
CREATE INDEX "Lease_agency_id_idx" ON "Lease"("agency_id");

-- CreateIndex
CREATE INDEX "Lease_financial_institution_id_idx" ON "Lease"("financial_institution_id");

-- CreateIndex
CREATE INDEX "Lease_company_id_idx" ON "Lease"("company_id");

-- CreateIndex
CREATE INDEX "PropertyValue_property_id_idx" ON "PropertyValue"("property_id");

-- CreateIndex
CREATE INDEX "PropertyType_company_id_idx" ON "PropertyType"("company_id");

-- CreateIndex
CREATE INDEX "Contact_agency_id_idx" ON "Contact"("agency_id");

-- CreateIndex
CREATE INDEX "Contact_owner_id_idx" ON "Contact"("owner_id");

-- CreateIndex
CREATE INDEX "Contact_tenant_id_idx" ON "Contact"("tenant_id");

-- CreateIndex
CREATE INDEX "Contact_supplier_id_idx" ON "Contact"("supplier_id");

-- CreateIndex
CREATE INDEX "Favorite_company_id_idx" ON "Favorite"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "Favorite_user_id_property_id_key" ON "Favorite"("user_id", "property_id");

-- CreateIndex
CREATE INDEX "FinancialInstitution_company_id_idx" ON "FinancialInstitution"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "OpenFinanceConnection_company_id_key" ON "OpenFinanceConnection"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "OpenFinanceConnection_item_id_key" ON "OpenFinanceConnection"("item_id");

-- CreateIndex
CREATE UNIQUE INDEX "OpenFinanceSettings_company_id_key" ON "OpenFinanceSettings"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "OpenFinanceIgnoredMovement_company_id_movement_id_key" ON "OpenFinanceIgnoredMovement"("company_id", "movement_id");

-- CreateIndex
CREATE INDEX "Category_company_id_idx" ON "Category"("company_id");

-- CreateIndex
CREATE INDEX "Subcategory_category_id_idx" ON "Subcategory"("category_id");

-- CreateIndex
CREATE INDEX "Subcategory_company_id_idx" ON "Subcategory"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "IptuAuditSettings_company_id_key" ON "IptuAuditSettings"("company_id");

-- CreateIndex
CREATE INDEX "IptuAuditSettings_company_id_idx" ON "IptuAuditSettings"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "RoiSettings_company_id_key" ON "RoiSettings"("company_id");

-- CreateIndex
CREATE INDEX "RoiSettings_company_id_idx" ON "RoiSettings"("company_id");

-- CreateIndex
CREATE INDEX "Card_company_id_idx" ON "Card"("company_id");

-- CreateIndex
CREATE INDEX "Center_company_id_idx" ON "Center"("company_id");

-- CreateIndex
CREATE INDEX "Supplier_cnpj_idx" ON "Supplier"("cnpj");

-- CreateIndex
CREATE INDEX "Supplier_cpf_idx" ON "Supplier"("cpf");

-- CreateIndex
CREATE INDEX "Supplier_agency_id_idx" ON "Supplier"("agency_id");

-- CreateIndex
CREATE INDEX "Supplier_company_id_idx" ON "Supplier"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "Supplier_company_id_internal_code_key" ON "Supplier"("company_id", "internal_code");

-- CreateIndex
CREATE INDEX "SupplierAddress_supplier_id_idx" ON "SupplierAddress"("supplier_id");

-- CreateIndex
CREATE INDEX "SupplierAddress_address_id_idx" ON "SupplierAddress"("address_id");

-- CreateIndex
CREATE INDEX "Transaction_category_id_idx" ON "Transaction"("category_id");

-- CreateIndex
CREATE INDEX "Transaction_subcategory_id_idx" ON "Transaction"("subcategory_id");

-- CreateIndex
CREATE INDEX "Transaction_financial_institution_id_idx" ON "Transaction"("financial_institution_id");

-- CreateIndex
CREATE INDEX "Transaction_card_id_idx" ON "Transaction"("card_id");

-- CreateIndex
CREATE INDEX "Transaction_center_id_idx" ON "Transaction"("center_id");

-- CreateIndex
CREATE INDEX "Transaction_supplier_id_idx" ON "Transaction"("supplier_id");

-- CreateIndex
CREATE INDEX "Transaction_parent_transaction_id_idx" ON "Transaction"("parent_transaction_id");

-- CreateIndex
CREATE INDEX "Transaction_recurring_group_id_idx" ON "Transaction"("recurring_group_id");

-- CreateIndex
CREATE INDEX "Transaction_installment_group_id_idx" ON "Transaction"("installment_group_id");

-- CreateIndex
CREATE INDEX "Transaction_payment_mode_idx" ON "Transaction"("payment_mode");

-- CreateIndex
CREATE INDEX "Transaction_invoice_id_idx" ON "Transaction"("invoice_id");

-- CreateIndex
CREATE INDEX "Transaction_lease_id_idx" ON "Transaction"("lease_id");

-- CreateIndex
CREATE INDEX "Transaction_transfer_group_id_idx" ON "Transaction"("transfer_group_id");

-- CreateIndex
CREATE INDEX "Transaction_company_id_idx" ON "Transaction"("company_id");

-- CreateIndex
CREATE INDEX "Transaction_statement_order_idx" ON "Transaction"("financial_institution_id", "effective_date", "statement_order");

-- CreateIndex
CREATE UNIQUE INDEX "Transaction_recurring_group_id_occurrence_number_key" ON "Transaction"("recurring_group_id", "occurrence_number");

-- CreateIndex
CREATE UNIQUE INDEX "Transaction_company_id_open_finance_movement_id_key" ON "Transaction"("company_id", "open_finance_movement_id");

-- CreateIndex
CREATE INDEX "invoices_card_id_idx" ON "invoices"("card_id");

-- CreateIndex
CREATE INDEX "invoices_status_idx" ON "invoices"("status");

-- CreateIndex
CREATE INDEX "invoices_company_id_idx" ON "invoices"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_card_id_month_year_key" ON "invoices"("card_id", "month", "year");

-- CreateIndex
CREATE INDEX "RecurringConfig_category_id_idx" ON "RecurringConfig"("category_id");

-- CreateIndex
CREATE INDEX "RecurringConfig_subcategory_id_idx" ON "RecurringConfig"("subcategory_id");

-- CreateIndex
CREATE INDEX "RecurringConfig_financial_institution_id_idx" ON "RecurringConfig"("financial_institution_id");

-- CreateIndex
CREATE INDEX "RecurringConfig_card_id_idx" ON "RecurringConfig"("card_id");

-- CreateIndex
CREATE INDEX "RecurringConfig_center_id_idx" ON "RecurringConfig"("center_id");

-- CreateIndex
CREATE INDEX "RecurringConfig_supplier_id_idx" ON "RecurringConfig"("supplier_id");

-- CreateIndex
CREATE INDEX "RecurringConfig_is_active_idx" ON "RecurringConfig"("is_active");

-- CreateIndex
CREATE INDEX "RecurringConfig_company_id_idx" ON "RecurringConfig"("company_id");

-- CreateIndex
CREATE INDEX "Planning_category_id_idx" ON "Planning"("category_id");

-- CreateIndex
CREATE INDEX "Planning_subcategory_id_idx" ON "Planning"("subcategory_id");

-- CreateIndex
CREATE INDEX "Planning_company_id_idx" ON "Planning"("company_id");

-- CreateIndex
CREATE INDEX "PlanningMonth_planning_id_idx" ON "PlanningMonth"("planning_id");

-- CreateIndex
CREATE UNIQUE INDEX "PlanningMonth_planning_id_month_key" ON "PlanningMonth"("planning_id", "month");

-- CreateIndex
CREATE INDEX "Investment_company_id_idx" ON "Investment"("company_id");

-- CreateIndex
CREATE INDEX "Investment_financial_institution_id_idx" ON "Investment"("financial_institution_id");

-- CreateIndex
CREATE INDEX "Investment_display_order_idx" ON "Investment"("display_order");

-- CreateIndex
CREATE INDEX "InvestmentTransaction_investment_id_idx" ON "InvestmentTransaction"("investment_id");

-- CreateIndex
CREATE INDEX "InvestmentTransaction_date_idx" ON "InvestmentTransaction"("date");

-- CreateIndex
CREATE INDEX "InvestmentMonthBalance_investment_id_idx" ON "InvestmentMonthBalance"("investment_id");

-- CreateIndex
CREATE UNIQUE INDEX "InvestmentMonthBalance_investment_id_year_month_key" ON "InvestmentMonthBalance"("investment_id", "year", "month");

-- CreateIndex
CREATE UNIQUE INDEX "InvestmentSettings_company_id_key" ON "InvestmentSettings"("company_id");

-- CreateIndex
CREATE INDEX "ContactChannel_contact_id_idx" ON "ContactChannel"("contact_id");

-- CreateIndex
CREATE INDEX "ContactChannel_contact_id_kind_idx" ON "ContactChannel"("contact_id", "kind");

-- CreateIndex
CREATE INDEX "AdjustmentIndex_company_id_idx" ON "AdjustmentIndex"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "AdjustmentIndex_company_id_code_key" ON "AdjustmentIndex"("company_id", "code");

-- CreateIndex
CREATE INDEX "AdjustmentIndexValue_adjustment_index_id_idx" ON "AdjustmentIndexValue"("adjustment_index_id");

-- CreateIndex
CREATE UNIQUE INDEX "AdjustmentIndexValue_adjustment_index_id_reference_year_ref_key" ON "AdjustmentIndexValue"("adjustment_index_id", "reference_year", "reference_month");

-- CreateIndex
CREATE INDEX "Holiday_company_id_idx" ON "Holiday"("company_id");

-- CreateIndex
CREATE INDEX "Holiday_company_id_date_idx" ON "Holiday"("company_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "Holiday_company_id_date_description_key" ON "Holiday"("company_id", "date", "description");

-- CreateIndex
CREATE INDEX "LeaseNotification_company_id_idx" ON "LeaseNotification"("company_id");

-- CreateIndex
CREATE INDEX "LeaseNotification_lease_id_idx" ON "LeaseNotification"("lease_id");

-- CreateIndex
CREATE INDEX "LeaseExpiryReminder_company_id_user_id_idx" ON "LeaseExpiryReminder"("company_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "LeaseExpiryReminder_user_id_lease_id_end_date_key" ON "LeaseExpiryReminder"("user_id", "lease_id", "end_date");

-- CreateIndex
CREATE UNIQUE INDEX "AiSettings_company_id_key" ON "AiSettings"("company_id");

-- CreateIndex
ALTER TABLE "AiModelProfile" ADD CONSTRAINT "AiModelProfile_company_id_label_key" UNIQUE ("company_id", "label");

-- CreateIndex
ALTER TABLE "AiModelProfile" ADD CONSTRAINT "AiModelProfile_company_id_id_key" UNIQUE ("company_id", "id");

-- CreateIndex
CREATE INDEX "AiModelPreference_company_id_profile_id_idx" ON "AiModelPreference"("company_id", "profile_id");

-- CreateIndex
ALTER TABLE "AiModelPreference" ADD CONSTRAINT "AiModelPreference_company_id_user_id_key" UNIQUE ("company_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsappConnection_instance_name_key" ON "WhatsappConnection"("instance_name");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsappConnection_company_id_user_id_key" ON "WhatsappConnection"("company_id", "user_id");

-- CreateIndex
CREATE INDEX "AiConversation_company_id_user_id_last_message_at_idx" ON "AiConversation"("company_id", "user_id", "last_message_at");

-- CreateIndex
CREATE INDEX "AiMessage_company_id_created_at_idx" ON "AiMessage"("company_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "AiMessage_conversation_id_seq_key" ON "AiMessage"("conversation_id", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "AiMessage_conversation_id_client_message_id_key" ON "AiMessage"("conversation_id", "client_message_id");

-- CreateIndex
CREATE INDEX "AiEntityRef_company_id_idx" ON "AiEntityRef"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "AiEntityRef_conversation_id_ref_key" ON "AiEntityRef"("conversation_id", "ref");

-- CreateIndex
CREATE UNIQUE INDEX "AiEntityRef_conversation_id_entity_type_entity_id_key" ON "AiEntityRef"("conversation_id", "entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "AiUsageDaily_company_id_day_idx" ON "AiUsageDaily"("company_id", "day");

-- CreateIndex
CREATE UNIQUE INDEX "AiUsageDaily_company_id_user_id_day_key" ON "AiUsageDaily"("company_id", "user_id", "day");

-- AddForeignKey
ALTER TABLE "CompanyBranding" ADD CONSTRAINT "CompanyBranding_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Agency" ADD CONSTRAINT "Agency_commission_category_id_fkey" FOREIGN KEY ("commission_category_id") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Agency" ADD CONSTRAINT "Agency_commission_subcategory_id_fkey" FOREIGN KEY ("commission_subcategory_id") REFERENCES "Subcategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Agency" ADD CONSTRAINT "Agency_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Property" ADD CONSTRAINT "Property_agency_id_fkey" FOREIGN KEY ("agency_id") REFERENCES "Agency"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Property" ADD CONSTRAINT "Property_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "Owner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Property" ADD CONSTRAINT "Property_type_id_fkey" FOREIGN KEY ("type_id") REFERENCES "PropertyType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Property" ADD CONSTRAINT "Property_center_id_fkey" FOREIGN KEY ("center_id") REFERENCES "Center"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Property" ADD CONSTRAINT "Property_debit_center_id_fkey" FOREIGN KEY ("debit_center_id") REFERENCES "Center"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Property" ADD CONSTRAINT "Property_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Property" ADD CONSTRAINT "Property_subcategory_id_fkey" FOREIGN KEY ("subcategory_id") REFERENCES "Subcategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Property" ADD CONSTRAINT "Property_iptu_refund_category_id_fkey" FOREIGN KEY ("iptu_refund_category_id") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Property" ADD CONSTRAINT "Property_iptu_refund_subcategory_id_fkey" FOREIGN KEY ("iptu_refund_subcategory_id") REFERENCES "Subcategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Property" ADD CONSTRAINT "Property_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Repair" ADD CONSTRAINT "Repair_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Repair" ADD CONSTRAINT "Repair_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Repair" ADD CONSTRAINT "Repair_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepairProfessional" ADD CONSTRAINT "RepairProfessional_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepairProfessional" ADD CONSTRAINT "RepairProfessional_repair_id_fkey" FOREIGN KEY ("repair_id") REFERENCES "Repair"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepairProfessional" ADD CONSTRAINT "RepairProfessional_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepairItem" ADD CONSTRAINT "RepairItem_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepairItem" ADD CONSTRAINT "RepairItem_repair_id_fkey" FOREIGN KEY ("repair_id") REFERENCES "Repair"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepairItem" ADD CONSTRAINT "RepairItem_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepairMedia" ADD CONSTRAINT "RepairMedia_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepairMedia" ADD CONSTRAINT "RepairMedia_repair_id_fkey" FOREIGN KEY ("repair_id") REFERENCES "Repair"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropertyIptu" ADD CONSTRAINT "PropertyIptu_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_user_group_id_fkey" FOREIGN KEY ("user_group_id") REFERENCES "UserGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserAccessSchedule" ADD CONSTRAINT "UserAccessSchedule_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserAccessSchedule" ADD CONSTRAINT "UserAccessSchedule_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserGroup" ADD CONSTRAINT "UserGroup_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserGroup" ADD CONSTRAINT "UserGroup_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserGroup" ADD CONSTRAINT "UserGroup_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserGroupPermission" ADD CONSTRAINT "UserGroupPermission_user_group_id_fkey" FOREIGN KEY ("user_group_id") REFERENCES "UserGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserGroupPermission" ADD CONSTRAINT "UserGroupPermission_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserColumnPreference" ADD CONSTRAINT "UserColumnPreference_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserColumnPreference" ADD CONSTRAINT "UserColumnPreference_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserDashboardLayout" ADD CONSTRAINT "UserDashboardLayout_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserDashboardLayout" ADD CONSTRAINT "UserDashboardLayout_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "Property"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_lease_id_fkey" FOREIGN KEY ("lease_id") REFERENCES "Lease"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "Transaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Owner" ADD CONSTRAINT "Owner_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tenant" ADD CONSTRAINT "Tenant_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lease" ADD CONSTRAINT "Lease_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "Owner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lease" ADD CONSTRAINT "Lease_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lease" ADD CONSTRAINT "Lease_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lease" ADD CONSTRAINT "Lease_type_id_fkey" FOREIGN KEY ("type_id") REFERENCES "PropertyType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lease" ADD CONSTRAINT "Lease_agency_id_fkey" FOREIGN KEY ("agency_id") REFERENCES "Agency"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lease" ADD CONSTRAINT "Lease_financial_institution_id_fkey" FOREIGN KEY ("financial_institution_id") REFERENCES "FinancialInstitution"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lease" ADD CONSTRAINT "Lease_adjustment_index_id_fkey" FOREIGN KEY ("adjustment_index_id") REFERENCES "AdjustmentIndex"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lease" ADD CONSTRAINT "Lease_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropertyValue" ADD CONSTRAINT "PropertyValue_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropertyType" ADD CONSTRAINT "PropertyType_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_agency_id_fkey" FOREIGN KEY ("agency_id") REFERENCES "Agency"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "Owner"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Favorite" ADD CONSTRAINT "Favorite_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Favorite" ADD CONSTRAINT "Favorite_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Favorite" ADD CONSTRAINT "Favorite_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgencyAddress" ADD CONSTRAINT "AgencyAddress_address_id_fkey" FOREIGN KEY ("address_id") REFERENCES "Address"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgencyAddress" ADD CONSTRAINT "AgencyAddress_agency_id_fkey" FOREIGN KEY ("agency_id") REFERENCES "Agency"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropertyAddress" ADD CONSTRAINT "PropertyAddress_address_id_fkey" FOREIGN KEY ("address_id") REFERENCES "Address"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropertyAddress" ADD CONSTRAINT "PropertyAddress_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OwnerAddress" ADD CONSTRAINT "OwnerAddress_address_id_fkey" FOREIGN KEY ("address_id") REFERENCES "Address"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OwnerAddress" ADD CONSTRAINT "OwnerAddress_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "Owner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TenantAddress" ADD CONSTRAINT "TenantAddress_address_id_fkey" FOREIGN KEY ("address_id") REFERENCES "Address"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TenantAddress" ADD CONSTRAINT "TenantAddress_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialInstitution" ADD CONSTRAINT "FinancialInstitution_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpenFinanceConnection" ADD CONSTRAINT "OpenFinanceConnection_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpenFinanceSettings" ADD CONSTRAINT "OpenFinanceSettings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpenFinanceIgnoredMovement" ADD CONSTRAINT "OpenFinanceIgnoredMovement_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Category" ADD CONSTRAINT "Category_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Subcategory" ADD CONSTRAINT "Subcategory_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Subcategory" ADD CONSTRAINT "Subcategory_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IptuAuditSettings" ADD CONSTRAINT "IptuAuditSettings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IptuAuditSettings" ADD CONSTRAINT "IptuAuditSettings_income_category_id_fkey" FOREIGN KEY ("income_category_id") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IptuAuditSettings" ADD CONSTRAINT "IptuAuditSettings_income_subcategory_id_fkey" FOREIGN KEY ("income_subcategory_id") REFERENCES "Subcategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IptuAuditSettings" ADD CONSTRAINT "IptuAuditSettings_expense_category_id_fkey" FOREIGN KEY ("expense_category_id") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IptuAuditSettings" ADD CONSTRAINT "IptuAuditSettings_expense_subcategory_id_fkey" FOREIGN KEY ("expense_subcategory_id") REFERENCES "Subcategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoiSettings" ADD CONSTRAINT "RoiSettings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Card" ADD CONSTRAINT "Card_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Center" ADD CONSTRAINT "Center_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Supplier" ADD CONSTRAINT "Supplier_agency_id_fkey" FOREIGN KEY ("agency_id") REFERENCES "Agency"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Supplier" ADD CONSTRAINT "Supplier_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierAddress" ADD CONSTRAINT "SupplierAddress_address_id_fkey" FOREIGN KEY ("address_id") REFERENCES "Address"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierAddress" ADD CONSTRAINT "SupplierAddress_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_card_id_fkey" FOREIGN KEY ("card_id") REFERENCES "Card"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_center_id_fkey" FOREIGN KEY ("center_id") REFERENCES "Center"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_financial_institution_id_fkey" FOREIGN KEY ("financial_institution_id") REFERENCES "FinancialInstitution"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_lease_id_fkey" FOREIGN KEY ("lease_id") REFERENCES "Lease"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_parent_transaction_id_fkey" FOREIGN KEY ("parent_transaction_id") REFERENCES "Transaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_recurring_group_id_fkey" FOREIGN KEY ("recurring_group_id") REFERENCES "RecurringConfig"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_subcategory_id_fkey" FOREIGN KEY ("subcategory_id") REFERENCES "Subcategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_card_id_fkey" FOREIGN KEY ("card_id") REFERENCES "Card"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringConfig" ADD CONSTRAINT "RecurringConfig_card_id_fkey" FOREIGN KEY ("card_id") REFERENCES "Card"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringConfig" ADD CONSTRAINT "RecurringConfig_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringConfig" ADD CONSTRAINT "RecurringConfig_center_id_fkey" FOREIGN KEY ("center_id") REFERENCES "Center"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringConfig" ADD CONSTRAINT "RecurringConfig_financial_institution_id_fkey" FOREIGN KEY ("financial_institution_id") REFERENCES "FinancialInstitution"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringConfig" ADD CONSTRAINT "RecurringConfig_subcategory_id_fkey" FOREIGN KEY ("subcategory_id") REFERENCES "Subcategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringConfig" ADD CONSTRAINT "RecurringConfig_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringConfig" ADD CONSTRAINT "RecurringConfig_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Planning" ADD CONSTRAINT "Planning_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Planning" ADD CONSTRAINT "Planning_subcategory_id_fkey" FOREIGN KEY ("subcategory_id") REFERENCES "Subcategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Planning" ADD CONSTRAINT "Planning_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanningMonth" ADD CONSTRAINT "PlanningMonth_planning_id_fkey" FOREIGN KEY ("planning_id") REFERENCES "Planning"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Investment" ADD CONSTRAINT "Investment_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Investment" ADD CONSTRAINT "Investment_financial_institution_id_fkey" FOREIGN KEY ("financial_institution_id") REFERENCES "FinancialInstitution"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvestmentTransaction" ADD CONSTRAINT "InvestmentTransaction_investment_id_fkey" FOREIGN KEY ("investment_id") REFERENCES "Investment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvestmentMonthBalance" ADD CONSTRAINT "InvestmentMonthBalance_investment_id_fkey" FOREIGN KEY ("investment_id") REFERENCES "Investment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvestmentSettings" ADD CONSTRAINT "InvestmentSettings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactChannel" ADD CONSTRAINT "ContactChannel_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdjustmentIndex" ADD CONSTRAINT "AdjustmentIndex_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdjustmentIndexValue" ADD CONSTRAINT "AdjustmentIndexValue_adjustment_index_id_fkey" FOREIGN KEY ("adjustment_index_id") REFERENCES "AdjustmentIndex"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Holiday" ADD CONSTRAINT "Holiday_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaseNotification" ADD CONSTRAINT "LeaseNotification_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaseNotification" ADD CONSTRAINT "LeaseNotification_lease_id_fkey" FOREIGN KEY ("lease_id") REFERENCES "Lease"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaseNotification" ADD CONSTRAINT "LeaseNotification_sent_by_id_fkey" FOREIGN KEY ("sent_by_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaseExpiryReminder" ADD CONSTRAINT "LeaseExpiryReminder_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaseExpiryReminder" ADD CONSTRAINT "LeaseExpiryReminder_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaseExpiryReminder" ADD CONSTRAINT "LeaseExpiryReminder_lease_id_fkey" FOREIGN KEY ("lease_id") REFERENCES "Lease"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiSettings" ADD CONSTRAINT "AiSettings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiModelProfile" ADD CONSTRAINT "AiModelProfile_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiModelPreference" ADD CONSTRAINT "AiModelPreference_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiModelPreference" ADD CONSTRAINT "AiModelPreference_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiModelPreference" ADD CONSTRAINT "AiModelPreference_company_id_profile_id_fkey" FOREIGN KEY ("company_id", "profile_id") REFERENCES "AiModelProfile"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsappConnection" ADD CONSTRAINT "WhatsappConnection_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsappConnection" ADD CONSTRAINT "WhatsappConnection_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiConversation" ADD CONSTRAINT "AiConversation_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiConversation" ADD CONSTRAINT "AiConversation_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiMessage" ADD CONSTRAINT "AiMessage_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "AiConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiMessage" ADD CONSTRAINT "AiMessage_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiEntityRef" ADD CONSTRAINT "AiEntityRef_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "AiConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiUsageDaily" ADD CONSTRAINT "AiUsageDaily_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ═════════════════════════════════════════════════════════════════════════════
-- Objetos que o schema.prisma não descreve (estado final das migrations acima)
-- ═════════════════════════════════════════════════════════════════════════════

-- ─── Regras de valor ─────────────────────────────────────────────────────────
ALTER TABLE "Repair"
  ADD CONSTRAINT "Repair_amounts_check" CHECK ("service_amount" >= 0 AND "materials_amount" >= 0),
  ADD CONSTRAINT "Repair_event_type_check" CHECK ("event_type" IN ('REPAIR','RENOVATION')),
  ADD CONSTRAINT "Repair_status_check" CHECK ("status" IN ('PLANNED','IN_PROGRESS','COMPLETED','CANCELLED')),
  ADD CONSTRAINT "Repair_problem_type_check" CHECK ("problem_type" IN ('STRUCTURAL','ELECTRICAL','HYDRAULIC','FINISHING')),
  ADD CONSTRAINT "Repair_problem_types_check" CHECK ("problem_types" <@ ARRAY['STRUCTURAL', 'ELECTRICAL', 'HYDRAULIC', 'FINISHING']::TEXT[]);
ALTER TABLE "RepairMedia"
  ADD CONSTRAINT "RepairMedia_stage_check" CHECK ("stage" IN ('BEFORE','AFTER'));
ALTER TABLE "RepairItem"
  ADD CONSTRAINT "RepairItem_kind_check" CHECK ("kind" IN ('LABOR', 'MATERIAL')),
  ADD CONSTRAINT "RepairItem_amount_check" CHECK ("amount" >= 0);
ALTER TABLE "OpenFinanceConnection"
  ADD CONSTRAINT "OpenFinanceConnection_profile_check" CHECK ("profile" IN ('PF', 'PJ')),
  ADD CONSTRAINT "OpenFinanceConnection_account_check" CHECK ("account_id" IS NULL OR "item_id" IS NOT NULL);

-- ─── Índices parciais dos relatórios ─────────────────────────────────────────
CREATE INDEX "Transaction_reporting_effective_idx"
  ON "Transaction" (company_id, effective_date) WHERE deleted_at IS NULL AND is_transfer = false;
CREATE INDEX "Transaction_reporting_event_idx"
  ON "Transaction" (company_id, event_date) WHERE deleted_at IS NULL AND is_transfer = false;
CREATE INDEX "Property_reporting_created_idx"
  ON "Property" (company_id, created_at) WHERE deleted_at IS NULL;
CREATE INDEX "Lease_reporting_start_idx"
  ON "Lease" (company_id, start_date) WHERE deleted_at IS NULL;

-- ─── Ordem do extrato (20261025000000_transaction_statement_order) ───────────
CREATE SEQUENCE "transaction_statement_order_seq" AS INTEGER;

-- Confirmações futuras têm ordem estável mesmo quando feitas em lote ou
-- diretamente pela conciliação/fatura. Não inventa a ordem bancária do legado.
CREATE FUNCTION "assign_transaction_statement_order"() RETURNS trigger AS $$
BEGIN
  IF NEW.status = 'COMPLETED' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.statement_order := nextval('transaction_statement_order_seq');
    ELSIF OLD.status IS DISTINCT FROM NEW.status THEN
      NEW.statement_order := nextval('transaction_statement_order_seq');
    ELSE
      NEW.statement_order := OLD.statement_order;
    END IF;
  ELSE
    NEW.statement_order := NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "transaction_statement_order"
BEFORE INSERT OR UPDATE ON "Transaction"
FOR EACH ROW EXECUTE FUNCTION "assign_transaction_statement_order"();

-- ─── Auditoria (20260908000000 + 20261007000000) ─────────────────────────────
CREATE OR REPLACE FUNCTION nairim_audit_snapshot(value jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(jsonb_object_agg(key, val), '{}'::jsonb)
  FROM jsonb_each(value) AS fields(key, val)
  WHERE key !~* '(password|secret|token|credential|api_key|private_key)'
    AND key NOT IN ('created_at', 'updated_at');
$$;

CREATE OR REPLACE FUNCTION nairim_write_audit_log() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  previous jsonb;
  current_row jsonb;
  row_data jsonb;
  actor jsonb := coalesce(nullif(current_setting('nairim.audit_actor', true), ''), '{}')::jsonb;
  tenant_id text;
  actor_id text;
  parent_table text;
  parent_key text;
  operation "AuditAction";
BEGIN
  IF TG_OP <> 'INSERT' THEN previous := nairim_audit_snapshot(to_jsonb(OLD)); END IF;
  IF TG_OP <> 'DELETE' THEN current_row := nairim_audit_snapshot(to_jsonb(NEW)); END IF;
  IF TG_OP = 'UPDATE' AND previous IS NOT DISTINCT FROM current_row THEN RETURN NEW; END IF;
  row_data := coalesce(current_row, previous);
  tenant_id := row_data->>'company_id';
  IF TG_TABLE_NAME = 'Company' THEN tenant_id := row_data->>'id'; END IF;

  -- Child rows inherit their company's scope from their parent, including
  -- changes made by scripts that have no signed-in actor.
  IF tenant_id IS NULL THEN
    FOREACH parent_table IN ARRAY ARRAY['Property','Agency','Owner','Tenant','Supplier','Planning','Investment','UserGroup','User','AdjustmentIndex'] LOOP
      parent_key := CASE parent_table WHEN 'UserGroup' THEN 'user_group_id' WHEN 'AdjustmentIndex' THEN 'adjustment_index_id' ELSE lower(parent_table) || '_id' END;
      IF nullif(row_data->>parent_key, '') IS NOT NULL THEN
        EXECUTE format('SELECT company_id FROM %I WHERE id = $1', parent_table)
          INTO tenant_id USING row_data->>parent_key;
        EXIT WHEN tenant_id IS NOT NULL;
      END IF;
    END LOOP;
  END IF;
  IF tenant_id IS NULL AND TG_TABLE_NAME = 'ContactChannel' THEN
    SELECT coalesce(a.company_id, o.company_id, t.company_id, s.company_id)
      INTO tenant_id FROM "Contact" c
      LEFT JOIN "Agency" a ON a.id = c.agency_id
      LEFT JOIN "Owner" o ON o.id = c.owner_id
      LEFT JOIN "Tenant" t ON t.id = c.tenant_id
      LEFT JOIN "Supplier" s ON s.id = c.supplier_id
      WHERE c.id = row_data->>'contact_id';
  END IF;
  tenant_id := coalesce(tenant_id, actor->>'company_id');
  IF tenant_id IS NULL THEN
    -- Unowned addresses created outside a request cannot be assigned to a tenant.
    RETURN coalesce(NEW, OLD);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "Company" WHERE id = tenant_id) THEN RETURN coalesce(NEW, OLD); END IF;

  SELECT id INTO actor_id FROM "User"
    WHERE id = actor->>'id' AND company_id = tenant_id;
  operation := CASE
    WHEN TG_OP = 'DELETE' THEN 'DELETE'::"AuditAction"
    WHEN TG_OP = 'INSERT' THEN 'CREATE'::"AuditAction"
    WHEN previous->>'deleted_at' IS NULL AND current_row->>'deleted_at' IS NOT NULL THEN 'DELETE'::"AuditAction"
    ELSE 'UPDATE'::"AuditAction" END;

  INSERT INTO "AuditLogOutbox" (id, company_id, user_id, user_name, user_email, action,
    table_name, record_id, old_values, new_values, ip, created_at)
  VALUES (gen_random_uuid()::text, tenant_id, actor_id,
    CASE WHEN actor_id IS NOT NULL THEN actor->>'name' ELSE 'Sistema' END,
    CASE WHEN actor_id IS NOT NULL THEN actor->>'email' END,
    operation, TG_ARGV[0], row_data->>'id', previous, current_row,
    left(actor->>'ip', 45), clock_timestamp() AT TIME ZONE 'UTC');
  RETURN coalesce(NEW, OLD);
END;
$$;

DO $$
DECLARE model text;
BEGIN
  FOREACH model IN ARRAY ARRAY[
    'Agency','Property','PropertyType','PropertyValue','PropertyIptu','Address','Contact','ContactChannel',
    'AgencyAddress','PropertyAddress','OwnerAddress','TenantAddress','SupplierAddress',
    'User','Document','Owner','Tenant','Lease','FinancialInstitution','Category','Subcategory',
    'Card','Center','Supplier','Transaction','Invoice','RecurringConfig','Planning','PlanningMonth',
    'UserGroup','UserGroupPermission','UserAccessSchedule','Company','CompanyBranding','IptuAuditSettings',
    'Investment','InvestmentTransaction','InvestmentMonthBalance','InvestmentSettings','AdjustmentIndex','Holiday',
    'AdjustmentIndexValue','LeaseNotification','LeaseExpiryReminder','Favorite','UserColumnPreference','UserDashboardLayout',
    'RoiSettings','AiSettings','AiModelProfile','AiModelPreference',
    'OpenFinanceConnection','OpenFinanceSettings','OpenFinanceIgnoredMovement','WhatsappConnection'
  ] LOOP
    EXECUTE format('CREATE TRIGGER nairim_audit_changes AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION nairim_write_audit_log(%L)',
      CASE WHEN model = 'Invoice' THEN 'invoices' ELSE model END, model);
  END LOOP;
  -- Os reparos nasceram com outro nome de gatilho; mantido para migrations futuras valerem nos dois bancos.
  FOREACH model IN ARRAY ARRAY['Repair','RepairProfessional','RepairItem','RepairMedia'] LOOP
    EXECUTE format('CREATE TRIGGER nairim_audit AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION nairim_write_audit_log(%L)', model, model);
  END LOOP;
END;
$$;
