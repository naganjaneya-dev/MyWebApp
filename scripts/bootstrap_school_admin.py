"""Create the first school and admin after the reviewed migrations are applied."""
import argparse
import bcrypt
import getpass
import os
from uuid import UUID

from sqlalchemy import create_engine, text



def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--school-id", required=True, type=UUID)
    parser.add_argument("--school-name", required=True)
    parser.add_argument("--school-code", required=True)
    parser.add_argument("--name", required=True, help="First and last name for the initial administrator")
    parser.add_argument("--email", required=True)
    args = parser.parse_args()

    migration_url = os.environ.get("MIGRATION_DATABASE_URL", "").strip()
    if not migration_url:
        parser.error("MIGRATION_DATABASE_URL must point to the migration-owner connection.")
    password = getpass.getpass("Initial administrator password: ")
    confirmation = getpass.getpass("Confirm password: ")
    if password != confirmation:
        parser.error("Passwords do not match.")
    if len(password.encode("utf-8")) < 12 or len(password.encode("utf-8")) > 72:
        parser.error("Password must be 12 to 72 UTF-8 bytes.")

    first_name, *last_name = args.name.strip().split(maxsplit=1)
    if not first_name:
        parser.error("Administrator name is required.")
    normalized_email = args.email.strip().lower()
    engine = create_engine(migration_url, pool_pre_ping=True)
    try:
        with engine.begin() as connection:
            user_count = connection.execute(text("SELECT count(*) FROM users")).scalar_one()
            if user_count:
                raise RuntimeError("Bootstrap requires an empty users table; no changes were made.")

            connection.execute(text("SELECT set_config('app.school_id', :school_id, true)"),
                               {"school_id": str(args.school_id)})
            existing_school = connection.execute(text("""
                SELECT id FROM schools WHERE id=:school_id
            """), {"school_id": str(args.school_id)}).scalar_one_or_none()
            if existing_school is None:
                connection.execute(text("""
                    INSERT INTO schools (id,name,code,is_active)
                    VALUES (:id,:name,:code,TRUE)
                """), {
                    "id": str(args.school_id),
                    "name": args.school_name.strip(),
                    "code": args.school_code.strip().upper(),
                })
            else:
                raise RuntimeError("The requested school id already exists; no changes were made.")

            role_id = connection.execute(text("""
                SELECT id FROM roles WHERE upper(name)='ADMIN'
            """)).scalar_one_or_none()
            if role_id is None:
                raise RuntimeError("The ADMIN role is missing; apply the reviewed migration first.")
            user_id = connection.execute(text("""
                INSERT INTO users (first_name,last_name,email,password_hash,is_active,is_verified,
                                   must_change_password,created_at,updated_at)
                VALUES (:first_name,:last_name,:email,:password_hash,TRUE,TRUE,TRUE,now(),now())
                RETURNING id
            """), {
                "first_name": first_name,
                "last_name": last_name[0] if last_name else None,
                "email": normalized_email,
                "password_hash": bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8"),
            }).scalar_one()
            connection.execute(text("""
                INSERT INTO school_users (school_id,user_id,role_id,is_active)
                VALUES (:school_id,:user_id,:role_id,TRUE)
            """), {
                "school_id": str(args.school_id),
                "user_id": str(user_id),
                "role_id": role_id,
            })
    finally:
        engine.dispose()

    print(f"Created the initial school administrator for {args.school_code.strip().upper()}.")
    print(f"Set DEFAULT_SCHOOL_ID={args.school_id} in the backend and frontend deployment settings.")


if __name__ == "__main__":
    main()
