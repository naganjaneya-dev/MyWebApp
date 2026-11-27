"""Safely reset a local application's password without exposing it on the CLI."""

from argparse import ArgumentParser
from getpass import getpass
import os
from pathlib import Path
import subprocess
import sys


def _project_venv_python() -> tuple[Path, Path]:
    project_root = Path(__file__).resolve().parent
    executable = project_root / "venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    return project_root / "venv", executable


def main() -> int:
    parser = ArgumentParser(description="Reset a local user's password.")
    parser.add_argument("email", help="Email address of the account to reset")
    args = parser.parse_args()

    project_root = Path(__file__).resolve().parent
    os.chdir(project_root)

    # Use this project's .env database, matching start-local.ps1. A machine
    # DATABASE_URL must not silently redirect a local password reset elsewhere.
    os.environ.pop("DATABASE_URL", None)

    venv_root, venv_python = _project_venv_python()
    try:
        running_in_project_venv = Path(sys.prefix).resolve() == venv_root.resolve()
    except OSError:
        running_in_project_venv = False
    if venv_python.is_file() and not running_in_project_venv:
        try:
            result = subprocess.run(
                [str(venv_python), str(Path(__file__).resolve()), args.email],
                cwd=Path(__file__).resolve().parent,
                env=os.environ.copy(),
                check=False,
            )
        except OSError as error:
            print(
                f"Could not start the project's virtual environment: {error}\n"
                "Repair it with `venv\\Scripts\\python.exe -m pip install -r requirements.txt`, "
                "then run `venv\\Scripts\\python.exe reset_password.py <email>`.",
                file=sys.stderr,
            )
            return 1
        return result.returncode

    try:
        from app.core.database import SessionLocal
        from app.core.security import get_password_hash
        from app.repositories.user_repository import UserRepository
    except ModuleNotFoundError as error:
        if error.name == "psycopg2":
            print(
                "The PostgreSQL driver is missing from this Python environment. "
                "Install the project dependencies with `venv\\Scripts\\python.exe -m pip install -r requirements.txt`, "
                "then run `venv\\Scripts\\python.exe reset_password.py <email>`.",
                file=sys.stderr,
            )
            return 1
        raise

    password = getpass("New password: ")
    confirmation = getpass("Confirm new password: ")

    if not password:
        print("Password cannot be empty.", file=sys.stderr)
        return 1
    if password != confirmation:
        print("Passwords do not match.", file=sys.stderr)
        return 1

    db = SessionLocal()
    try:
        user = UserRepository.get_by_email(db, args.email)
        if user is None:
            print("No user was found for that email address.", file=sys.stderr)
            return 1

        user.password_hash = get_password_hash(password)
        db.commit()
        print("Password reset successfully. You can now sign in.")
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
