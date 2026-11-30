"""Add app-required columns, tenant tables, policies, and runtime grants.

Revision ID: 20261201_additive
Revises: 20261130_baseline
"""
from alembic import op
from sqlalchemy import text

revision = "20261201_additive"
down_revision = "20261130_baseline"
branch_labels = None
depends_on = None


TENANT_TABLES = (
    "front_office_permission_grants",
    "teacher_attendance",
    "teacher_leave_requests",
    "student_leave_requests",
    "attendance_timing_requests",
    "student_marks",
    "employee_salary_profiles",
    "employee_salary_payments",
    "employee_salary_slips",
)


def _execute(statement: str) -> None:
    op.execute(statement)


def upgrade() -> None:
    # Additive fields consumed by the current API; existing values are retained.
    _execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE")
    _execute("""
        ALTER TABLE students
            ADD COLUMN IF NOT EXISTS board_of_study VARCHAR(100),
            ADD COLUMN IF NOT EXISTS state_board VARCHAR(150),
            ADD COLUMN IF NOT EXISTS religion VARCHAR(100),
            ADD COLUMN IF NOT EXISTS caste VARCHAR(100),
            ADD COLUMN IF NOT EXISTS sub_caste VARCHAR(100),
            ADD COLUMN IF NOT EXISTS address TEXT,
            ADD COLUMN IF NOT EXISTS nationality VARCHAR(100),
            ADD COLUMN IF NOT EXISTS country VARCHAR(2),
            ADD COLUMN IF NOT EXISTS mother_tongue VARCHAR(100),
            ADD COLUMN IF NOT EXISTS student_identifier VARCHAR(100),
            ADD COLUMN IF NOT EXISTS pen_id VARCHAR(100),
            ADD COLUMN IF NOT EXISTS appar_id VARCHAR(100),
            ADD COLUMN IF NOT EXISTS student_aadhaar VARCHAR(12),
            ADD COLUMN IF NOT EXISTS father_aadhaar VARCHAR(12),
            ADD COLUMN IF NOT EXISTS mother_aadhaar VARCHAR(12),
            ADD COLUMN IF NOT EXISTS father_contact VARCHAR(30),
            ADD COLUMN IF NOT EXISTS mother_contact VARCHAR(30),
            ADD COLUMN IF NOT EXISTS previous_school_name VARCHAR(200),
            ADD COLUMN IF NOT EXISTS transfer_certificate_received BOOLEAN
    """)
    _execute("""
        ALTER TABLE teachers
            ADD COLUMN IF NOT EXISTS date_of_birth DATE,
            ADD COLUMN IF NOT EXISTS gender VARCHAR(30),
            ADD COLUMN IF NOT EXISTS address TEXT,
            ADD COLUMN IF NOT EXISTS nationality VARCHAR(100),
            ADD COLUMN IF NOT EXISTS state VARCHAR(100),
            ADD COLUMN IF NOT EXISTS mother_tongue VARCHAR(100),
            ADD COLUMN IF NOT EXISTS blood_group VARCHAR(10),
            ADD COLUMN IF NOT EXISTS aadhaar_id VARCHAR(12),
            ADD COLUMN IF NOT EXISTS years_of_experience NUMERIC(4,1)
    """)
    _execute("""
        ALTER TABLE attendance
            ADD COLUMN IF NOT EXISTS late_minutes SMALLINT
                CHECK (late_minutes IS NULL OR late_minutes IN (30, 60, 90, 120))
    """)

    # The six tables previously being created during API requests.
    _execute("""
        CREATE TABLE IF NOT EXISTS front_office_permission_grants (
            school_id UUID NOT NULL REFERENCES schools (id) ON DELETE CASCADE,
            resource VARCHAR(20) NOT NULL CHECK (resource IN ('students','teachers')),
            action VARCHAR(20) NOT NULL CHECK (action IN ('view','add','edit')),
            granted_by UUID REFERENCES users (id) ON DELETE SET NULL,
            granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            expires_at TIMESTAMPTZ NOT NULL,
            revoked_at TIMESTAMPTZ,
            PRIMARY KEY (school_id, resource, action),
            CONSTRAINT front_office_permission_max_two_hours
                CHECK (expires_at <= granted_at + INTERVAL '2 hours')
        )
    """)
    _execute("""
        CREATE TABLE IF NOT EXISTS teacher_attendance (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            school_id UUID NOT NULL,
            teacher_id UUID NOT NULL,
            attendance_date DATE NOT NULL,
            status VARCHAR(20) NOT NULL CHECK (status IN ('PRESENT','ABSENT','LATE','ON_LEAVE')),
            late_minutes SMALLINT CHECK (late_minutes IS NULL OR late_minutes IN (30,60,90,120)),
            remarks TEXT,
            marked_by UUID,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT teacher_attendance_school_teacher_fkey
                FOREIGN KEY (school_id, teacher_id) REFERENCES teachers (school_id,id) ON DELETE CASCADE,
            CONSTRAINT teacher_attendance_school_fkey
                FOREIGN KEY (school_id) REFERENCES schools (id) ON DELETE CASCADE,
            CONSTRAINT teacher_attendance_marked_by_fkey
                FOREIGN KEY (marked_by) REFERENCES users (id) ON DELETE SET NULL,
            CONSTRAINT teacher_attendance_one_per_day UNIQUE (school_id,teacher_id,attendance_date)
        )
    """)
    _execute("""
        CREATE TABLE IF NOT EXISTS teacher_leave_requests (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            school_id UUID NOT NULL REFERENCES schools (id) ON DELETE CASCADE,
            teacher_id UUID NOT NULL,
            from_date DATE NOT NULL,
            to_date DATE NOT NULL,
            reason TEXT NOT NULL,
            status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED')),
            review_note TEXT,
            requested_by UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
            reviewed_by UUID REFERENCES users (id) ON DELETE SET NULL,
            reviewed_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT teacher_leave_teacher_fkey
                FOREIGN KEY (school_id,teacher_id) REFERENCES teachers (school_id,id) ON DELETE CASCADE,
            CONSTRAINT teacher_leave_dates_valid CHECK (to_date >= from_date)
        )
    """)
    _execute("""
        CREATE TABLE IF NOT EXISTS student_leave_requests (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            school_id UUID NOT NULL REFERENCES schools (id) ON DELETE CASCADE,
            student_id UUID NOT NULL REFERENCES students (id) ON DELETE CASCADE,
            section_id UUID NOT NULL REFERENCES sections (id) ON DELETE CASCADE,
            academic_year_id UUID NOT NULL REFERENCES academic_years (id) ON DELETE CASCADE,
            from_date DATE NOT NULL,
            to_date DATE NOT NULL,
            reason TEXT NOT NULL,
            status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED')),
            review_note TEXT,
            requested_by UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
            reviewed_by UUID REFERENCES users (id) ON DELETE SET NULL,
            reviewed_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT student_leave_dates_valid CHECK (to_date >= from_date)
        )
    """)
    _execute("""
        CREATE TABLE IF NOT EXISTS attendance_timing_requests (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            school_id UUID NOT NULL REFERENCES schools (id) ON DELETE CASCADE,
            student_id UUID REFERENCES students (id) ON DELETE CASCADE,
            teacher_id UUID REFERENCES teachers (id) ON DELETE CASCADE,
            section_id UUID REFERENCES sections (id) ON DELETE CASCADE,
            academic_year_id UUID REFERENCES academic_years (id) ON DELETE CASCADE,
            request_type VARCHAR(20) NOT NULL CHECK (request_type IN ('LATE_ARRIVAL','EARLY_DEPARTURE')),
            request_date DATE NOT NULL,
            duration_minutes SMALLINT NOT NULL CHECK (duration_minutes IN (30,60)),
            reason TEXT NOT NULL,
            status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED')),
            review_note TEXT,
            requested_by UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
            reviewed_by UUID REFERENCES users (id) ON DELETE SET NULL,
            reviewed_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT attendance_timing_request_target_valid CHECK (
                (student_id IS NOT NULL AND teacher_id IS NULL AND section_id IS NOT NULL AND academic_year_id IS NOT NULL)
                OR (student_id IS NULL AND teacher_id IS NOT NULL AND section_id IS NULL AND academic_year_id IS NULL)
            )
        )
    """)
    _execute("""
        CREATE TABLE IF NOT EXISTS student_marks (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            school_id UUID NOT NULL REFERENCES schools (id) ON DELETE CASCADE,
            exam_subject_id UUID NOT NULL REFERENCES exam_subjects (id) ON DELETE CASCADE,
            student_id UUID NOT NULL REFERENCES students (id) ON DELETE CASCADE,
            marks NUMERIC(8,2) NOT NULL CHECK (marks >= 0),
            remarks TEXT,
            entered_by UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
            updated_by UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT student_marks_one_result_per_paper UNIQUE (school_id,exam_subject_id,student_id)
        )
    """)

    # Salary tables replace the remaining request-time schema bootstrap.
    _execute("""
        CREATE TABLE IF NOT EXISTS employee_salary_profiles (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            school_id UUID NOT NULL REFERENCES schools (id) ON DELETE CASCADE,
            teacher_id UUID NOT NULL,
            monthly_salary NUMERIC(12,2) NOT NULL CHECK (monthly_salary > 0),
            basic_salary NUMERIC(12,2), house_rent_allowance NUMERIC(12,2),
            conveyance_allowance NUMERIC(12,2), special_allowance NUMERIC(12,2),
            other_allowance NUMERIC(12,2), pf_enabled BOOLEAN NOT NULL DEFAULT TRUE,
            esi_enabled BOOLEAN NOT NULL DEFAULT TRUE, professional_tax NUMERIC(12,2) NOT NULL DEFAULT 0,
            income_tax_tds NUMERIC(12,2) NOT NULL DEFAULT 0, other_deductions NUMERIC(12,2) NOT NULL DEFAULT 0,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT employee_salary_profiles_teacher_fkey
                FOREIGN KEY (school_id,teacher_id) REFERENCES teachers (school_id,id) ON DELETE CASCADE,
            CONSTRAINT employee_salary_profiles_school_teacher_key UNIQUE (school_id,teacher_id)
        )
    """)
    _execute("""
        CREATE TABLE IF NOT EXISTS employee_salary_payments (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            school_id UUID NOT NULL REFERENCES schools (id) ON DELETE CASCADE,
            teacher_id UUID NOT NULL,
            salary_month DATE NOT NULL CHECK (salary_month=date_trunc('month',salary_month)::date),
            amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
            payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
            payment_method VARCHAR(30) NOT NULL CHECK (payment_method IN ('CASH','BANK_TRANSFER','UPI','CHEQUE','OTHER')),
            transaction_reference VARCHAR(100), notes VARCHAR(500),
            gross_earnings NUMERIC(12,2), basic_salary NUMERIC(12,2),
            house_rent_allowance NUMERIC(12,2), conveyance_allowance NUMERIC(12,2),
            special_allowance NUMERIC(12,2), other_allowance NUMERIC(12,2), net_pay NUMERIC(12,2),
            employee_pf NUMERIC(12,2), employee_esi NUMERIC(12,2), employer_pf NUMERIC(12,2),
            employer_esi NUMERIC(12,2), professional_tax NUMERIC(12,2), income_tax_tds NUMERIC(12,2),
            other_deductions NUMERIC(12,2), total_deductions NUMERIC(12,2),
            employer_contributions NUMERIC(12,2), total_employer_cost NUMERIC(12,2),
            created_by UUID REFERENCES users (id) ON DELETE SET NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT employee_salary_payments_teacher_fkey
                FOREIGN KEY (school_id,teacher_id) REFERENCES teachers (school_id,id) ON DELETE CASCADE,
            CONSTRAINT employee_salary_payments_one_per_month UNIQUE (school_id,teacher_id,salary_month)
        )
    """)
    _execute("""
        CREATE TABLE IF NOT EXISTS employee_salary_slips (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            school_id UUID NOT NULL REFERENCES schools (id) ON DELETE CASCADE,
            teacher_id UUID NOT NULL,
            salary_month DATE NOT NULL CHECK (salary_month=date_trunc('month',salary_month)::date),
            gross_earnings NUMERIC(12,2) NOT NULL, basic_salary NUMERIC(12,2) NOT NULL,
            house_rent_allowance NUMERIC(12,2) NOT NULL, conveyance_allowance NUMERIC(12,2) NOT NULL,
            special_allowance NUMERIC(12,2) NOT NULL, other_allowance NUMERIC(12,2) NOT NULL,
            employee_pf NUMERIC(12,2) NOT NULL, employee_esi NUMERIC(12,2) NOT NULL,
            professional_tax NUMERIC(12,2) NOT NULL, income_tax_tds NUMERIC(12,2) NOT NULL,
            other_deductions NUMERIC(12,2) NOT NULL, total_deductions NUMERIC(12,2) NOT NULL,
            net_pay NUMERIC(12,2) NOT NULL, employer_pf NUMERIC(12,2) NOT NULL,
            employer_esi NUMERIC(12,2) NOT NULL, employer_contributions NUMERIC(12,2) NOT NULL,
            total_employer_cost NUMERIC(12,2) NOT NULL, generated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT employee_salary_slips_teacher_fkey
                FOREIGN KEY (school_id,teacher_id) REFERENCES teachers (school_id,id) ON DELETE CASCADE,
            CONSTRAINT employee_salary_slips_one_per_month UNIQUE (school_id,teacher_id,salary_month)
        )
    """)

    for name, statement in (
        ("idx_teacher_attendance_school_date", "CREATE INDEX IF NOT EXISTS idx_teacher_attendance_school_date ON teacher_attendance (school_id,attendance_date)"),
        ("idx_teacher_leave_school_status_dates", "CREATE INDEX IF NOT EXISTS idx_teacher_leave_school_status_dates ON teacher_leave_requests (school_id,status,from_date,to_date)"),
        ("idx_teacher_leave_teacher_dates", "CREATE INDEX IF NOT EXISTS idx_teacher_leave_teacher_dates ON teacher_leave_requests (school_id,teacher_id,from_date,to_date)"),
        ("idx_student_leave_school_status_dates", "CREATE INDEX IF NOT EXISTS idx_student_leave_school_status_dates ON student_leave_requests (school_id,status,from_date,to_date)"),
        ("idx_student_leave_student_dates", "CREATE INDEX IF NOT EXISTS idx_student_leave_student_dates ON student_leave_requests (school_id,student_id,from_date,to_date)"),
        ("idx_attendance_timing_school_status_date", "CREATE INDEX IF NOT EXISTS idx_attendance_timing_school_status_date ON attendance_timing_requests (school_id,status,request_date)"),
        ("idx_attendance_timing_student_date", "CREATE INDEX IF NOT EXISTS idx_attendance_timing_student_date ON attendance_timing_requests (school_id,student_id,request_date)"),
        ("idx_attendance_timing_teacher_date", "CREATE INDEX IF NOT EXISTS idx_attendance_timing_teacher_date ON attendance_timing_requests (school_id,teacher_id,request_date)"),
        ("idx_student_marks_student", "CREATE INDEX IF NOT EXISTS idx_student_marks_student ON student_marks (school_id,student_id,exam_subject_id)"),
        ("idx_student_marks_exam_subject", "CREATE INDEX IF NOT EXISTS idx_student_marks_exam_subject ON student_marks (school_id,exam_subject_id,student_id)"),
        ("idx_employee_salary_payments_school_month", "CREATE INDEX IF NOT EXISTS idx_employee_salary_payments_school_month ON employee_salary_payments (school_id,salary_month)"),
        ("idx_employee_salary_slips_school_month", "CREATE INDEX IF NOT EXISTS idx_employee_salary_slips_school_month ON employee_salary_slips (school_id,salary_month)"),
    ):
        _execute(statement)

    # Preserve existing role ids and fill any missing standard roles, including
    # those required by the first-admin bootstrap on a schema-only restore.
    for name, description in (
        ("ADMIN", "School administrator"),
        ("TEACHER", "School teacher"),
        ("STUDENT", "Enrolled student"),
        ("PARENT", "Student parent or guardian"),
        ("BACK_OFFICE", "School back-office staff"),
        ("FRONT_OFFICE", "School front-office staff"),
    ):
        op.get_bind().execute(text("""
            INSERT INTO roles (id,name,description)
            SELECT COALESCE(MAX(id),0)+1,:name,:description FROM roles
            ON CONFLICT (name) DO NOTHING
        """), {"name": name, "description": description})

    for table in TENANT_TABLES:
        op.get_bind().execute(text(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY"))
        op.get_bind().execute(text(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY"))
        op.get_bind().execute(text(f"""
            DO $policy$
            BEGIN
                IF NOT EXISTS (
                    SELECT 1 FROM pg_policies
                    WHERE schemaname='public' AND tablename='{table}' AND policyname='tenant_isolation'
                ) THEN
                    EXECUTE 'CREATE POLICY tenant_isolation ON public.{table} '
                         || 'USING (school_id = app_current_school_id()) '
                         || 'WITH CHECK (school_id = app_current_school_id())';
                END IF;
            END
            $policy$
        """))

    # Confirm a narrow, non-owner runtime identity and grant only operational
    # data access. Tenant tables remain fenced by FORCE RLS.
    runtime_role = op.get_bind().execute(text("""
        SELECT rolsuper, rolbypassrls, rolcreatedb, rolcreaterole
        FROM pg_roles WHERE rolname='school_app'
    """)).one_or_none()
    if runtime_role is None or any(runtime_role):
        raise RuntimeError("school_app must exist with NOSUPERUSER, NOBYPASSRLS, NOCREATEDB, NOCREATEROLE")
    memberships = op.get_bind().execute(text("""
        SELECT count(*) FROM pg_auth_members m
        JOIN pg_roles r ON r.oid=m.member WHERE r.rolname='school_app'
    """)).scalar_one()
    if memberships:
        raise RuntimeError("school_app must not inherit another database role's privileges")
    _execute("GRANT USAGE ON SCHEMA public TO school_app")
    _execute("REVOKE CREATE ON SCHEMA public FROM school_app")
    _execute("REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM school_app")
    _execute("REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM school_app")
    _execute("REVOKE TEMPORARY ON DATABASE school_management FROM school_app")
    _execute("GRANT CONNECT ON DATABASE school_management TO school_app")
    _execute("GRANT SELECT,INSERT,UPDATE ON users TO school_app")
    _execute("REVOKE DELETE ON users FROM school_app")
    _execute("GRANT SELECT ON schools,roles,permissions,role_permissions TO school_app")
    _execute("GRANT EXECUTE ON FUNCTION app_current_school_id() TO school_app")
    op.get_bind().execute(text("""
        DO $grants$
        DECLARE t record;
        BEGIN
            FOR t IN
                SELECT c.relname AS table_name
                FROM pg_class c
                JOIN pg_namespace n ON n.oid=c.relnamespace
                JOIN pg_attribute a ON a.attrelid=c.oid AND a.attname='school_id'
                    AND a.attnum > 0 AND NOT a.attisdropped
                WHERE n.nspname='public' AND c.relkind IN ('r','p')
            LOOP
                EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE public.%I TO school_app', t.table_name);
            END LOOP;
        END
        $grants$
    """))


def downgrade() -> None:
    raise RuntimeError("Production readiness migration is additive and forward-only.")
