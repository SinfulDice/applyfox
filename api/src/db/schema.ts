import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const userId = () => uuid("user_id").notNull();

export const APPLICATION_STATUSES = ["draft", "applied", "interview", "offer", "rejected", "withdrawn"] as const;
export const EVENT_TYPES = ["applied", "status_changed"] as const;
export const MAX_CV_BYTES = 5 * 1024 * 1024;
export const ENTRY_KINDS = ["experience", "education", "project", "skill", "language", "interest"] as const;
export const MAX_SUMMARY = 1500;
export type EntryKind = (typeof ENTRY_KINDS)[number];

const inList = (column: string, values: readonly string[]) =>
  sql.raw(`${column} IN (${values.map((v) => `'${v}'`).join(", ")})`);

export const users = pgTable(
  "users",
  {
    id: id(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    firstName: text("first_name"),
    lastName: text("last_name"),
    phone: text("phone"),
    city: text("city"),
    jobTitle: text("job_title"),
    linkedinUrl: text("linkedin_url"),
    websiteUrl: text("website_url"),
    availability: text("availability"),
    summary: text("summary"),
    aiEnabled: boolean("ai_enabled").notNull().default(false), // R43: the user must switch the AI on
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("users_email_lower_uq").on(sql`lower(${t.email})`),
    check("users_summary_len_ck", sql`length(${t.summary}) <= ${sql.raw(String(MAX_SUMMARY))}`),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    userId: userId(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({ name: "sessions_user_fk", columns: [t.userId], foreignColumns: [users.id] }).onDelete("cascade"),
    unique("sessions_token_hash_uq").on(t.tokenHash),
    index("sessions_user_idx").on(t.userId),
  ],
);

export const companies = pgTable(
  "companies",
  {
    id: id(),
    userId: userId(),
    name: text("name").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({ name: "companies_user_fk", columns: [t.userId], foreignColumns: [users.id] }).onDelete("cascade"),
    uniqueIndex("companies_user_name_lower_uq").on(t.userId, sql`lower(${t.name})`),
  ],
);

export const jobOffers = pgTable(
  "job_offers",
  {
    id: id(),
    userId: userId(),
    companyId: uuid("company_id").notNull(),
    title: text("title").notNull(),
    url: text("url").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({ name: "job_offers_user_fk", columns: [t.userId], foreignColumns: [users.id] }).onDelete("cascade"),
    foreignKey({ name: "job_offers_company_fk", columns: [t.companyId], foreignColumns: [companies.id] }).onDelete("restrict"),
    unique("job_offers_user_url_uq").on(t.userId, t.url),
    index("job_offers_company_idx").on(t.companyId),
  ],
);

export const applications = pgTable(
  "applications",
  {
    id: id(),
    userId: userId(),
    jobOfferId: uuid("job_offer_id").notNull(),
    status: text("status").notNull().default("draft"),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "applications_user_fk", columns: [t.userId], foreignColumns: [users.id] }).onDelete("cascade"),
    foreignKey({ name: "applications_job_offer_fk", columns: [t.jobOfferId], foreignColumns: [jobOffers.id] }).onDelete("cascade"),
    unique("applications_user_offer_uq").on(t.userId, t.jobOfferId),
    check("applications_status_ck", inList("status", APPLICATION_STATUSES)),
  ],
);

export const applicationAnswers = pgTable(
  "application_answers",
  {
    id: id(),
    applicationId: uuid("application_id").notNull(),
    fieldKey: text("field_key").notNull(),
    value: text("value").notNull(),
  },
  (t) => [
    foreignKey({ name: "application_answers_application_fk", columns: [t.applicationId], foreignColumns: [applications.id] }).onDelete("cascade"),
    unique("application_answers_application_key_uq").on(t.applicationId, t.fieldKey),
    check("application_answers_value_not_blank_ck", sql`length(btrim(${t.value})) > 0`),
  ],
);

export const applicationEvents = pgTable(
  "application_events",
  {
    id: id(),
    applicationId: uuid("application_id").notNull(),
    type: text("type").notNull(),
    status: text("status"),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({ name: "application_events_application_fk", columns: [t.applicationId], foreignColumns: [applications.id] }).onDelete("cascade"),
    check("application_events_type_ck", inList("type", EVENT_TYPES)),
    index("application_events_application_idx").on(t.applicationId),
  ],
);

export const fieldMappings = pgTable(
  "field_mappings",
  {
    id: id(),
    userId: userId(),
    domain: text("domain").notNull(),
    selector: text("selector").notNull(),
    profileKey: text("profile_key").notNull(),
  },
  (t) => [
    foreignKey({ name: "field_mappings_user_fk", columns: [t.userId], foreignColumns: [users.id] }).onDelete("cascade"),
    unique("field_mappings_user_domain_selector_uq").on(t.userId, t.domain, t.selector),
  ],
);

export const userAnswers = pgTable(
  "user_answers",
  {
    id: id(),
    userId: userId(),
    key: text("key").notNull(),
    text: text("text").notNull(),
  },
  (t) => [
    foreignKey({ name: "user_answers_user_fk", columns: [t.userId], foreignColumns: [users.id] }).onDelete("cascade"),
    unique("user_answers_user_key_uq").on(t.userId, t.key),
  ],
);

export const cvs = pgTable(
  "cvs",
  {
    id: id(),
    userId: userId(),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    data: bytea("data").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({ name: "cvs_user_fk", columns: [t.userId], foreignColumns: [users.id] }).onDelete("cascade"),
    unique("cvs_user_uq").on(t.userId),
    check("cvs_mime_type_ck", sql`${t.mimeType} = 'application/pdf'`),
    check("cvs_size_ck", sql`octet_length(${t.data}) <= ${sql.raw(String(MAX_CV_BYTES))}`),
  ],
);

// R16: ordered experiences and educations, one table with a closed `kind`.
export const cvEntries = pgTable(
  "cv_entries",
  {
    id: id(),
    userId: userId(),
    kind: text("kind").notNull(),
    position: integer("position").notNull(),
    title: text("title").notNull(),
    organization: text("organization"),
    startDate: text("start_date"),
    endDate: text("end_date"),
    description: text("description"),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({ name: "cv_entries_user_fk", columns: [t.userId], foreignColumns: [users.id] }).onDelete("cascade"),
    check("cv_entries_kind_ck", inList("kind", ENTRY_KINDS)),
    check("cv_entries_position_ck", sql`${t.position} >= 0`),
    check("cv_entries_title_not_blank_ck", sql`length(btrim(${t.title})) > 0`),
    index("cv_entries_user_kind_position_idx").on(t.userId, t.kind, t.position),
  ],
);

// R40: the CV that was sent with an application (one per application), kept as it was generated.
export const applicationCvs = pgTable(
  "application_cvs",
  {
    id: id(),
    applicationId: uuid("application_id").notNull(),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    data: bytea("data").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({ name: "application_cvs_application_fk", columns: [t.applicationId], foreignColumns: [applications.id] }).onDelete("cascade"),
    unique("application_cvs_application_uq").on(t.applicationId),
    check("application_cvs_mime_type_ck", sql`${t.mimeType} = 'application/pdf'`),
    check("application_cvs_size_ck", sql`octet_length(${t.data}) <= ${sql.raw(String(MAX_CV_BYTES))}`),
  ],
);

// R43: AI calls per user and per UTC day (the daily limit is enforced with this counter).
export const aiUsage = pgTable(
  "ai_usage",
  {
    id: id(),
    userId: userId(),
    day: date("day", { mode: "string" }).notNull(),
    calls: integer("calls").notNull().default(0),
  },
  (t) => [
    foreignKey({ name: "ai_usage_user_fk", columns: [t.userId], foreignColumns: [users.id] }).onDelete("cascade"),
    unique("ai_usage_user_day_uq").on(t.userId, t.day),
    check("ai_usage_calls_ck", sql`${t.calls} >= 0`),
  ],
);
